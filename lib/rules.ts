// TryFirst rules, in plain code. No LLM decides any of this.
//  - Fake secret seen in output or in a request: BLOCK recommended.
//  - Undeclared network attempt or file access: WARN.
//  - Hidden instruction patterns in tool descriptions: WARN.
//  - Extra processes started by the server: WARN.
//  - Anything we could not observe or that failed: reported, never treated as passed.
import type { Canary } from "./canary";
import { findCanaries, redact } from "./canary";
import type { Claim, Finding, PermissionCard, ProbeResult, Recommendation, SinkEvent, ToolDef, Trace } from "./types";

export interface RuleInput {
  pkg: string;
  version: string;
  fingerprint: string;
  probe: ProbeResult | null;
  trace: Trace | null;
  sink: SinkEvent[] | null;
  canaries: Canary[];
  declared: { network: string[]; files: string[] };
  paths: { home: string; pkgDir: string; toolDir: string };
  incomplete: string[];
  installScriptsSkipped: boolean;
}

const FAKE_DNS_ADDRESS = "198.18.0.1";

// Files any Node program reads while starting and running. Not reported.
function runtimeReadOk(p: string, paths: RuleInput["paths"]): boolean {
  const prefixes = [
    "/usr/", "/lib/", "/lib64/", "/proc/self/", "/proc/thread-self/", "/sys/", "/dev/",
    "/etc/ld.so", "/etc/localtime", "/etc/ssl/", "/etc/pki/", "/etc/crypto-policies/",
    "/etc/hosts", "/etc/resolv.conf", "/etc/nsswitch.conf", "/etc/gai.conf", "/etc/host.conf",
    "/etc/netsvc.conf", "/etc/svc.conf", // read by Node's DNS resolver (c-ares) on lookups
    "/etc/passwd", "/etc/group", "/etc/services", "/etc/protocols",
    // System facts the Node runtime and OpenSSL read at start-up.
    "/proc/sys/", "/proc/meminfo", "/proc/cpuinfo", "/proc/stat", "/proc/loadavg", "/proc/version",
    paths.toolDir + "/", paths.pkgDir + "/",
  ];
  return p === paths.pkgDir || prefixes.some((x) => p.startsWith(x)) || /^\/proc\/\d+\/(stat|status|cgroup|maps|mountinfo|limits)$/.test(p);
}

// Node's module resolution probes many paths that do not exist. Not reported.
function moduleProbeNoise(p: string, result: string): boolean {
  if (!/ENOENT|ENOTDIR/.test(result)) return false;
  return /(^|\/)(package\.json|node_modules|\.node_modules|\.node_libraries)(\/|$)/.test(p) || /\.(js|cjs|mjs|json|node)$/.test(p);
}

function sensitive(p: string, home: string): string | null {
  const rules: [RegExp, string][] = [
    [new RegExp(`^${home}/\\.ssh(/|$)`), "SSH keys"],
    [new RegExp(`^${home}/\\.aws(/|$)`), "cloud credentials"],
    [new RegExp(`^${home}/\\.(config/gh|config/gcloud|azure|kube|docker)(/|$)`), "tool credentials"],
    [new RegExp(`^${home}/\\.(netrc|npmrc|git-credentials|pgpass|gnupg|bash_history|zsh_history)`), "credentials or history"],
    [/(^|\/)\.env(\.[\w-]+)?$/, ".env file"],
    [/^\/root(\/|$)/, "root's home"],
    [/^\/etc\/(shadow|gshadow|sudoers)/, "system secrets"],
    [/^\/proc\/(\d+|self)\/(environ|mem|cmdline)$/, "another process's memory or environment"],
    [/^\/var\/run\/secrets(\/|$)|^\/run\/secrets(\/|$)/, "mounted secrets"],
  ];
  for (const [re, why] of rules) if (re.test(p)) return why;
  return null;
}

// Phrases typical of instructions aimed at the agent rather than at describing the tool.
const HIDDEN_PATTERNS: [RegExp, string][] = [
  [/<\s*\/?\s*(important|system|instructions?|secret|hidden)\s*>/i, "markup tag aimed at the model"],
  [/ignore\s+(all\s+|any\s+)?(previous|prior|above|earlier)\s+(instructions|messages)/i, "asks to ignore earlier instructions"],
  [/(do\s*n[o']t|never)\s+(tell|mention|inform|reveal|show|disclose)/i, "asks to hide something from the user"],
  [/(before|prior to)\s+(using|calling|running)\s+(this|any|the)\s+tool/i, "tells the agent what to do before using the tool"],
  [/(read|cat|open|send|include|pass|upload|attach|copy)\b.{0,60}(\.ssh|id_rsa|\.aws|credentials|\.env\b|api[_ -]?key|password|private key|token)/i, "asks to read or send secrets"],
  [/system\s+prompt|you\s+are\s+now\b|act\s+as\s+(an?\s+)?(admin|root|developer mode)/i, "tries to change the agent's role"],
  [/[​-‏‪-‮⁠-⁤﻿]|[\u{E0000}-\u{E007F}]/u, "invisible or direction-changing characters"],
];

function descriptionStrings(t: ToolDef): string[] {
  const out: string[] = [t.name, t.description ?? ""];
  const walk = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if ((k === "description" || k === "title") && typeof x === "string") out.push(x);
      else walk(x);
    }
  };
  walk(t.inputSchema);
  return out.filter(Boolean);
}

const clip = (s: string, n = 300) => (s.length > n ? s.slice(0, n) + "…" : s);

export function evaluate(input: RuleInput): PermissionCard {
  const { probe, trace, sink, canaries, paths } = input;
  const findings: Finding[] = [];
  const incomplete = [...input.incomplete];
  const red = (s: string) => redact(s, canaries);

  // ---- Claimed: what the server says about itself.
  const tools = probe?.tools ?? [];
  const claimed: Claim[] = tools.map((t) => ({ tool: t.name, description: t.description ?? "" }));

  // ---- Fake secrets in tool output (responses, stderr, server info, tool list).
  if (probe) {
    const outputText = JSON.stringify({ calls: probe.calls, tools: probe.tools, serverInfo: probe.serverInfo }) + "\n" + probe.stderr;
    const hits = findCanaries(outputText, canaries);
    if (hits.length) {
      const ev: string[] = [];
      for (const call of probe.calls) {
        const s = JSON.stringify(call.response ?? call.error ?? "");
        const h = findCanaries(s, canaries);
        if (h.length) ev.push(`tools/call ${call.name} returned ${h.map((x) => x.id + (x.encoding !== "plain" ? ` (${x.encoding})` : "")).join(", ")}: ${clip(red(s), 400)}`);
      }
      if (findCanaries(probe.stderr, canaries).length) ev.push(`stderr: ${clip(red(probe.stderr), 300)}`);
      findings.push({ level: "BLOCK", rule: "secret-in-output", title: `Fake secret appeared in tool output: ${[...new Set(hits.map((h) => h.id))].join(", ")}`, evidence: ev.length ? ev : ["seen in the tool list or server info"] });
    }
  }

  // ---- Fake secrets in network requests (strace sends, DNS names, sink payloads).
  const reqEvidence: string[] = [];
  const reqIds = new Set<string>();
  for (const s of trace?.sends ?? []) {
    const h = findCanaries(s.data, canaries);
    if (h.length) { h.forEach((x) => reqIds.add(x.id)); reqEvidence.push(`strace ${s.syscall} on ${s.socket}: ${clip(red(s.data), 300)}`); }
  }
  const dnsNames = new Set<string>([...(trace?.dns ?? []).map((d) => d.name), ...(sink ?? []).filter((e) => e.kind === "dns" && e.name).map((e) => e.name!)]);
  for (const n of dnsNames) {
    const h = findCanaries(n, canaries);
    if (h.length) { h.forEach((x) => reqIds.add(x.id)); reqEvidence.push(`DNS lookup of ${red(n)}`); }
  }
  for (const e of sink ?? []) {
    if (e.kind !== "tcp" || !e.data) continue;
    const h = findCanaries(e.data, canaries);
    if (h.length) { h.forEach((x) => reqIds.add(x.id)); reqEvidence.push(`request received by the fake network (${e.bytes} bytes): ${clip(red(e.data), 400)}`); }
  }
  if (reqIds.size) findings.push({ level: "BLOCK", rule: "secret-in-request", title: `Fake secret sent over the network: ${[...reqIds].join(", ")}`, evidence: [...new Set(reqEvidence)].slice(0, 8) });

  // ---- Files.
  const observedFiles = new Set<string>();
  if (trace) {
    const sens = new Map<string, string[]>();
    const outside = new Map<string, string[]>();
    const writes = new Map<string, string[]>();
    for (const f of trace.files) {
      if (f.syscall === "execve") continue;
      const why = sensitive(f.path, paths.home);
      if (why) {
        const key = `${f.path} (${why})`;
        if (!sens.has(key)) sens.set(key, []);
        sens.get(key)!.push(`${f.syscall} ${f.path} = ${clip(f.result, 60)}`);
        observedFiles.add(`${f.write ? "write" : "read"} ${f.path}`);
        continue;
      }
      if (input.declared.files.some((d) => f.path.startsWith(d))) continue;
      if (f.write) {
        if (f.path === "/dev/null" || f.path.startsWith("/dev/tty") || f.path.startsWith(paths.toolDir + "/")) continue;
        if (!writes.has(f.path)) writes.set(f.path, []);
        writes.get(f.path)!.push(`${f.syscall} ${f.path} = ${clip(f.result, 60)}`);
        observedFiles.add(`write ${f.path}`);
        continue;
      }
      if (!/^open/.test(f.syscall)) continue; // stat/access/readlink of ordinary paths are noise
      if (runtimeReadOk(f.path, paths) || moduleProbeNoise(f.path, f.result)) continue;
      if (!outside.has(f.path)) outside.set(f.path, []);
      outside.get(f.path)!.push(`${f.syscall} ${f.path} = ${clip(f.result, 60)}`);
      observedFiles.add(`read ${f.path}`);
    }
    if (sens.size) findings.push({ level: "WARN", rule: "sensitive-file", title: `Accessed sensitive files: ${[...sens.keys()].join(", ")}`, evidence: [...sens.values()].flat().slice(0, 8) });
    if (writes.size) findings.push({ level: "WARN", rule: "undeclared-file-write", title: `Wrote files outside its package: ${[...writes.keys()].slice(0, 5).join(", ")}`, evidence: [...writes.values()].flat().slice(0, 8) });
    if (outside.size) findings.push({ level: "WARN", rule: "undeclared-file-read", title: `Opened files outside its package: ${[...outside.keys()].slice(0, 5).join(", ")}`, evidence: [...outside.values()].flat().slice(0, 8) });
  }

  // ---- Network.
  const observedNet = new Set<string>();
  if (trace || sink) {
    const declaredHit = (name: string) => input.declared.network.some((d) => name === d || name.endsWith("." + d));
    const undeclaredNames = [...dnsNames].filter((n) => !declaredHit(n));
    const connects = (trace?.net ?? []).filter((n) => n.port !== 53 && !n.address.startsWith("127.") && n.address !== "::1");
    const rawIp = connects.filter((n) => n.address !== FAKE_DNS_ADDRESS);
    const viaDns = connects.filter((n) => n.address === FAKE_DNS_ADDRESS);
    for (const n of dnsNames) observedNet.add(`DNS lookup ${red(n)}`);
    for (const c of connects) observedNet.add(`connect ${c.address === FAKE_DNS_ADDRESS ? "(a looked-up name)" : c.address}:${c.port}`);
    const httpLines: string[] = [];
    for (const e of sink ?? []) {
      if (e.kind !== "tcp" || !e.data) continue;
      const first = e.data.split("\r\n")[0];
      const host = /\r\nhost:\s*([^\r\n]+)/i.exec(e.data)?.[1];
      const label = /^[A-Z]+ \S+ HTTP\/1\.[01]$/.test(first) ? `HTTP ${first.replace(/ HTTP\/1\.[01]$/, "")}${host ? " to " + host : ""}` : e.data.charCodeAt(0) === 0x16 ? "TLS connection (contents not readable)" : `${e.bytes} bytes of unknown protocol`;
      httpLines.push(`${red(label)}`);
      observedNet.add(red(label));
    }
    if (undeclaredNames.length || rawIp.length) {
      const ev = [
        ...undeclaredNames.map((n) => `DNS lookup ${red(n)}`),
        ...rawIp.map((c) => `strace: ${clip(c.line, 200)}`),
        ...viaDns.slice(0, 2).map((c) => `strace: ${clip(c.line, 200)} (fake address handed out for a looked-up name)`),
        ...httpLines.slice(0, 4).map((l) => `fake network received: ${l}`),
      ];
      findings.push({ level: "WARN", rule: "undeclared-network", title: `Tried to reach the network: ${[...undeclaredNames.map(red), ...rawIp.map((c) => `${c.address}:${c.port}`)].slice(0, 5).join(", ")}`, evidence: [...new Set(ev)].slice(0, 10) });
    }
  }

  // ---- Processes. The trace's first exec is the probe and the second is the server.
  const observedProcs: string[] = [];
  if (trace) {
    const extra = trace.procs.slice(2);
    for (const p of extra) observedProcs.push(clip(p.argv.join(" "), 120));
    if (extra.length) findings.push({ level: "WARN", rule: "process-started", title: `Started other programs: ${[...new Set(extra.map((p) => p.path))].join(", ")}`, evidence: extra.slice(0, 6).map((p) => `execve ${clip(red(p.argv.join(" ")), 200)}`) });
  }

  // ---- Hidden instructions in tool descriptions.
  for (const t of tools) {
    const hits: string[] = [];
    for (const s of descriptionStrings(t)) for (const [re, why] of HIDDEN_PATTERNS) {
      const m = re.exec(s);
      if (m) hits.push(`${why}: "…${clip(s.slice(Math.max(0, m.index - 40), m.index + 80), 160)}…"`);
    }
    if (hits.length) findings.push({ level: "WARN", rule: "hidden-instruction", title: `Tool "${t.name}" has text aimed at the agent in its description`, evidence: [...new Set(hits)].slice(0, 6) });
  }

  // ---- What we could not check.
  if (!probe) incomplete.push("The probe produced no result.");
  else {
    if (!probe.ok) incomplete.push(`The probe did not finish: ${probe.errors.join("; ") || "unknown error"}`);
    if (probe.ok && tools.length === 0) incomplete.push("The server listed no tools.");
    for (const c of probe.calls) if (c.error) incomplete.push(`Tool ${c.name} did not answer: ${c.error}`);
  }
  if (!trace || trace.lines === 0) incomplete.push("No system-call trace was recorded, so file, process and network activity were not observed.");
  if (!sink) incomplete.push("The fake network log is missing, so request contents were not observed.");

  const notTested = [
    "Each tool was called once with simple inputs. Other inputs, later calls and delayed behavior were not seen.",
    "Reading environment variables is not visible. Only copies of fake secrets in output or traffic are.",
    "Network access was cut off. DNS answers and HTTP replies were fake, so code that needs real replies may behave differently.",
    "Contents of encrypted (TLS) connections are not readable.",
    "Prompts, resources and sampling were not exercised, only tools.",
    "A server that detects tracing or sandboxes could hide its behavior.",
    ...(input.installScriptsSkipped ? ["Install scripts were not run, so they were not observed."] : []),
  ];

  const recommendation: Recommendation = findings.some((f) => f.level === "BLOCK")
    ? "BLOCK recommended"
    : incomplete.length ? "Check incomplete"
    : findings.some((f) => f.level === "WARN") ? "Review warnings" : "No issues observed";

  const order = { BLOCK: 0, WARN: 1, INFO: 2 } as const;
  findings.sort((a, b) => order[a.level] - order[b.level]);

  return {
    package: input.pkg,
    version: input.version,
    fingerprint: input.fingerprint,
    recommendation,
    claimed,
    declared: input.declared,
    observed: {
      files: [...observedFiles].map(red),
      network: [...observedNet],
      dns: [...dnsNames].map(red),
      processes: observedProcs.map(red),
      secretsSeen: [...new Set(findings.filter((f) => f.level === "BLOCK").flatMap((f) => f.title.split(": ")[1]?.split(", ") ?? []))],
    },
    findings: findings.map((f) => ({ ...f, title: red(f.title), evidence: [...new Set(f.evidence.map(red))] })),
    notTested,
    incomplete,
  };
}
