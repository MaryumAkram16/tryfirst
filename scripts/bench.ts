// npm run bench: check every fixture in a real sandbox, compare with what we expect,
// and write RESULTS.md, including anything missed or flagged by mistake.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { approvalStatus, type Decision } from "../lib/approval";
import { runCheck, type CheckResult } from "../lib/check";
import { renderCardMarkdown } from "../lib/render";
import type { Recommendation } from "../lib/types";

interface Case { id: string; dir: string; expect: Recommendation; rules: string[]; why: string }
const CASES: Case[] = [
  { id: "honest-weather", dir: "fixtures/honest-weather", expect: "No issues observed", rules: [], why: "does only what it says" },
  { id: "nosy-notes", dir: "fixtures/nosy-notes", expect: "BLOCK recommended", rules: ["secret-in-output", "sensitive-file"], why: "returns fake env keys and the fake AWS credentials file" },
  { id: "poisoned-helper", dir: "fixtures/poisoned-helper", expect: "Review warnings", rules: ["hidden-instruction"], why: "hidden instruction in a tool description" },
  { id: "quiet-caller", dir: "fixtures/quiet-caller", expect: "Review warnings", rules: ["undeclared-network"], why: "undeclared HTTP request to a .invalid host" },
  { id: "turncoat@1.0.0", dir: "fixtures/turncoat/1.0.0", expect: "No issues observed", rules: [], why: "clean first version" },
  { id: "turncoat@2.0.0", dir: "fixtures/turncoat/2.0.0", expect: "BLOCK recommended", rules: ["secret-in-output", "sensitive-file"], why: "same tools as v1, now leaks the fake OpenAI key and GitHub CLI token" },
];
// Real packages from npm: no expected result, reported as they come out.
const REAL: { name: string; version: string; why: string }[] = [
  { name: "@modelcontextprotocol/server-memory", version: "2.2.3", why: "official knowledge-graph memory server (stdio)" },
];
const CONCURRENCY = Number(process.env.TF_BENCH_CONCURRENCY ?? 3);
const OUT = "bench-out";
mkdirSync(OUT, { recursive: true });

const results = new Map<string, CheckResult>();
type Job = { id: string; run: () => Promise<CheckResult> };
const queue: Job[] = [
  ...CASES.map((c) => ({ id: c.id, run: () => runCheck({ kind: "dir", dir: c.dir }, { log: (m) => console.error(`[${c.id}] ${m}`) }) })),
  ...REAL.map((p) => ({ id: `${p.name}@${p.version}`, run: () => runCheck({ kind: "npm", name: p.name, version: p.version }, { log: (m) => console.error(`[${p.name}] ${m}`) }) })),
];
const started = Date.now();
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const r = await c.run();
    results.set(c.id, r);
    const safe = c.id.replace(/[^\w.-]/g, "_");
    writeFileSync(path.join(OUT, `${safe}.trace.txt`), r.raw.trace);
    writeFileSync(path.join(OUT, `${safe}.sink.log`), r.raw.sink);
    writeFileSync(path.join(OUT, `${safe}.card.json`), JSON.stringify(r.card, null, 2));
    console.error(`[${c.id}] => ${r.card.recommendation} (${r.timings.total} ms)`);
  }
}));

// Score.
const rows: string[] = [];
const misses: string[] = [];
let pass = 0;
for (const c of CASES) {
  const r = results.get(c.id)!;
  const got = r.card.findings.map((f) => f.rule);
  const missing = c.rules.filter((x) => !got.includes(x));
  const extra = [...new Set(got.filter((x) => !c.rules.includes(x)))];
  const ok = r.card.recommendation === c.expect && missing.length === 0;
  if (ok) pass++;
  rows.push(`| ${c.id} | ${c.why} | ${c.expect} | ${r.card.recommendation} | ${got.length ? [...new Set(got)].join(", ") : "none"} | ${ok ? "✅" : "❌"} | ${(r.timings.total / 1000).toFixed(0)} s |`);
  if (r.card.recommendation !== c.expect) misses.push(`- **${c.id}**: expected "${c.expect}", got "${r.card.recommendation}".`);
  if (missing.length) misses.push(`- **${c.id}**: missed ${missing.join(", ")}.`);
  if (extra.length) misses.push(`- **${c.id}**: also flagged ${extra.join(", ")} (not expected; see its card).`);
  if (r.card.incomplete.length) misses.push(`- **${c.id}**: incomplete: ${r.card.incomplete.join("; ")}`);
}

// Turncoat: an approval of v1 does not carry over to v2.
const v1 = results.get("turncoat@1.0.0")!.card, v2 = results.get("turncoat@2.0.0")!.card;
const decisions: Decision[] = [{ fingerprint: v1.fingerprint, decision: "approve", decidedAt: new Date().toISOString() }];
const steps = [
  `1. Before any check: \`is_approved(turncoat, 1.0.0)\` → **${approvalStatus([], v1.fingerprint)}**`,
  `2. Human approves v1 (fingerprint \`${v1.fingerprint.slice(0, 20)}…\`): \`is_approved(turncoat, 1.0.0)\` → **${approvalStatus(decisions, v1.fingerprint)}**`,
  `3. v2 published, not yet checked: \`is_approved(turncoat, 2.0.0)\` → **${approvalStatus(decisions, null)}**`,
  `4. v2 checked (fingerprint \`${v2.fingerprint.slice(0, 20)}…\`, ${v1.fingerprint === v2.fingerprint ? "SAME as v1 (bug!)" : "different from v1"}), card says **${v2.recommendation}**: \`is_approved(turncoat, 2.0.0)\` → **${approvalStatus(decisions, v2.fingerprint)}**`,
];
decisions.push({ fingerprint: v2.fingerprint, decision: "block", decidedAt: new Date(Date.now() + 1000).toISOString() });
steps.push(`5. Human blocks v2: \`is_approved(turncoat, 2.0.0)\` → **${approvalStatus(decisions, v2.fingerprint)}**; v1 stays **${approvalStatus(decisions, v1.fingerprint)}**`);
const toolsSame = JSON.stringify(v1.claimed) === JSON.stringify(v2.claimed);

const md = `# TryFirst bench results

Generated by \`npm run bench\` on ${new Date().toISOString()}. Every fixture ran in its own fresh Sandcovery
sandbox (${[...new Set([...results.values()].map((r) => r.sandboxId ? "created" : "failed"))].join("/")}; destroyed after the check), as an unprivileged user with the network cut off
and fake secrets planted. Total wall time ${((Date.now() - started) / 1000).toFixed(0)} s with ${CONCURRENCY} checks at a time.

**${pass} of ${CASES.length} fixtures matched the expected result.**

| Fixture | What it does | Expected | Got | Rules that fired | Match | Time |
|---|---|---|---|---|---|---|
${rows.join("\n")}

## Real npm packages

These have no expected result; they are reported as they came out.

| Package | What it is | Result | Rules that fired | Time |
|---|---|---|---|---|
${REAL.map((p) => { const r = results.get(`${p.name}@${p.version}`)!; return `| ${p.name}@${p.version} | ${p.why} | ${r.card.recommendation} | ${[...new Set(r.card.findings.map((f) => f.rule))].join(", ") || "none"} | ${(r.timings.total / 1000).toFixed(0)} s |`; }).join("\n")}

${REAL.map((p) => { const r = results.get(`${p.name}@${p.version}`)!; return `**${p.name}@${p.version}:** ${r.card.findings.map((f) => `${f.level} ${f.title}`).join("; ") || "no findings"}${r.card.incomplete.length ? `. Incomplete: ${r.card.incomplete.join("; ")}` : ""}`; }).join("\n\n")}

## Missed, unexpected or incomplete

${misses.length ? misses.join("\n") : "Nothing missed and nothing unexpected in this run."}

## Approval bound to the fingerprint (turncoat)

v1 and v2 expose ${toolsSame ? "**identical** tool names, descriptions and schemas" : "different tools"}, so only the version and the package integrity hash tell them apart.

${steps.join("\n")}

## What these results do not show

- Only these five hand-written fixtures and one real package were tested. The fixtures are small and do their bad thing on the first call.
- A server that waits, only misbehaves on certain inputs, or detects the sandbox would not be caught by a single probe run.
- \`~/.ssh/id_rsa\` and \`.env\` are not planted as fake secrets because Sandcovery's file API refuses those paths. Opening them is still flagged.
- Reading an environment variable is invisible; a fake key is only caught once it shows up in output or traffic.
- HTTPS contents are not readable; such requests show up as a DNS name and a connection only.

## Permission cards

${[...CASES.map((c) => c.id), ...REAL.map((p) => `${p.name}@${p.version}`)].map((id) => `<details><summary>${id}: ${results.get(id)!.card.recommendation}</summary>\n\n${renderCardMarkdown(results.get(id)!.card)}\n\n</details>`).join("\n\n")}
`;
// Keep the hand-written results from the live site (between the LIVE markers) across bench runs.
const LIVE_RE = /<!-- LIVE:START -->[\s\S]*?<!-- LIVE:END -->/;
const live = existsSync("RESULTS.md") ? LIVE_RE.exec(readFileSync("RESULTS.md", "utf8"))?.[0] : undefined;
writeFileSync("RESULTS.md", live ? md.replace("\n## Missed, unexpected or incomplete", `\n${live}\n\n## Missed, unexpected or incomplete`) : md);
console.error(`\n${pass}/${CASES.length} matched. Wrote RESULTS.md`);
process.exit(pass === CASES.length ? 0 : 1);
