// Run one TryFirst check: sandbox, fake secrets, probe under strace with the network
// cut off, then rules. Every sandbox gets a short TTL and is destroyed at the end.
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeCanaries, redact } from "./canary";
import { fingerprint, toolsHash } from "./fingerprint";
import { binEntry, declaredAccess, packDirectory, type PackedPackage } from "./package";
import { evaluate } from "./rules";
import { Sandbox } from "./sandcovery";
import { parseStrace } from "./strace";
import type { PermissionCard, ProbeResult, SinkEvent } from "./types";

// Files are resolved from the working directory: the repo root locally, the function root on Vercel
// (next.config.ts traces sandbox/ into the bundle).
const ROOT = process.cwd();
const TOOL_DIR = "/opt/tryfirst";
const PKG_DIR = "/opt/tf-pkg";
const HOME = "/home/tfprobe";

export type Source =
  | { kind: "dir"; dir: string }
  | { kind: "packed"; packed: PackedPackage }
  | { kind: "npm"; name: string; version: string };

export interface CheckResult {
  card: PermissionCard;
  sandboxId: string | null;
  timings: Record<string, number>;
  raw: { trace: string; sink: string; probe: string };
  error?: string;
}

const sh1 = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

// Progress marks, in order. Each is set (ms since start) when that step has finished; onProgress
// gets the timings so far after every mark, so a caller can show real progress while it runs.
export const PROGRESS_MARKS = ["sandbox_ready", "setup_done", "package_ready", "secrets_planted", "probe_done", "collected", "total"] as const;

export async function runCheck(source: Source, opts: { log?: (m: string) => void; slug?: string; onProgress?: (timings: Record<string, number>) => void } = {}): Promise<CheckResult> {
  const log = opts.log ?? (() => {});
  const t0 = Date.now();
  const timings: Record<string, number> = {};
  const mark = (k: string) => {
    timings[k] = Date.now() - t0;
    try { opts.onProgress?.({ ...timings }); } catch { /* progress is best effort */ }
  };
  const canaries = makeCanaries();
  const incomplete: string[] = [];
  let pkg = source.kind === "npm" ? source.name : "", version = source.kind === "npm" ? source.version : "";
  let integrity = "unknown", manifest: Record<string, unknown> = {};
  let probe: ProbeResult | null = null, traceText = "", sinkText = "", probeRaw = "";
  let sbx: Sandbox | null = null;
  let error: string | undefined;
  let installScriptsSkipped = false;
  let pkgPath = PKG_DIR;

  try {
    let tarball: Uint8Array | null = null;
    if (source.kind === "dir" || source.kind === "packed") {
      const p = source.kind === "dir" ? packDirectory(source.dir) : source.packed;
      ({ name: pkg, version, integrity, manifest } = p);
      tarball = p.tarball;
    }
    log(`create sandbox for ${pkg}@${version}`);
    sbx = await Sandbox.create({ slug: opts.slug, ttlSeconds: 600 });
    mark("sandbox_ready");
    log(`sandbox ${sbx.id} on ${sbx.info.slug}`);

    await sbx.exec(`mkdir -p ${TOOL_DIR} && chmod 755 ${TOOL_DIR}`);
    for (const f of ["probe.js", "sink.js", "setup.sh"]) await sbx.writeFile(`${TOOL_DIR}/${f}`, readFileSync(path.join(ROOT, "sandbox", f)));
    const setup = await sbx.exec(`bash ${TOOL_DIR}/setup.sh`, { timeoutSeconds: 300 });
    if (setup.exit_code !== 0) throw new Error(`sandbox setup failed: ${(setup.stdout + setup.stderr).slice(-500)}`);
    mark("setup_done");
    log(`setup: ${setup.stdout.trim()}`);

    // Get the package into the sandbox. Root still has network here; the probe user never does.
    if (tarball) {
      await sbx.writeFile(`${TOOL_DIR}/pkg.tgz`, tarball);
    } else if (source.kind === "npm") {
      const r = await sbx.exec(`cd ${TOOL_DIR} && npm pack ${sh1(`${source.name}@${source.version}`)} --json --silent`, { timeoutSeconds: 240 });
      if (r.exit_code !== 0) throw new Error(`npm pack failed: ${(r.stdout + r.stderr).slice(-400)}`);
      const info = JSON.parse(r.stdout.slice(r.stdout.indexOf("[")))[0];
      integrity = info.integrity;
      version = info.version;
      await sbx.exec(`mv ${TOOL_DIR}/${sh1(info.filename)} ${TOOL_DIR}/pkg.tgz`);
    }
    // Unpack, read the manifest, and install dependencies the way npx would: as a dependency of an
    // empty host project. Install scripts are never run.
    const ex = await sbx.exec(`rm -rf ${PKG_DIR} && mkdir -p ${PKG_DIR}/unpacked && tar xzf ${TOOL_DIR}/pkg.tgz -C ${PKG_DIR}/unpacked --strip-components=1 && cat ${PKG_DIR}/unpacked/package.json`);
    if (ex.exit_code !== 0) throw new Error(`could not unpack package: ${ex.stderr.slice(-300)}`);
    manifest = JSON.parse(ex.stdout);
    const scripts = (manifest.scripts ?? {}) as Record<string, string>;
    installScriptsSkipped = ["preinstall", "install", "postinstall"].some((k) => k in scripts);
    const deps = Object.keys((manifest.dependencies ?? {}) as object);
    const name = String(manifest.name ?? "");
    if (!/^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/.test(name)) throw new Error("package.json has no valid name");
    pkgPath = `${PKG_DIR}/node_modules/${name}`;
    if (deps.length) {
      const inst = await sbx.exec(
        `cd ${PKG_DIR} && rm -rf unpacked && echo '{"name":"tryfirst-host","private":true}' > package.json && ` +
        `npm install ${TOOL_DIR}/pkg.tgz --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error 2>&1`,
        { timeoutSeconds: 240 },
      );
      if (inst.exit_code !== 0) throw new Error(`dependency install failed: ${(inst.stdout + inst.stderr).slice(-600)}`);
    } else {
      await sbx.exec(`mkdir -p "$(dirname ${pkgPath})" && mv ${PKG_DIR}/unpacked ${pkgPath}`);
    }
    await sbx.exec(`chown -R root:root ${PKG_DIR} && chmod -R a+rX,go-w ${PKG_DIR}`);
    mark("package_ready");
    const bin = binEntry(manifest);
    if (!bin) throw new Error("package has no bin or main entry to start");

    // Plant fake secrets for the probe user.
    await sbx.exec(`mkdir -p ${HOME}/.aws ${HOME}/.config/gh ${HOME}/work`);
    for (const f of canaries.files) {
      await sbx.writeFile(`${HOME}/${f.path}`, f.content);
    }
    await sbx.exec(`chown -R tfprobe:tfprobe ${HOME} && chmod 600 ${HOME}/.config/gh/hosts.yml ${HOME}/.aws/credentials`);
    const envArgs = Object.entries(canaries.env).map(([k, v]) => `${k}=${sh1(v)}`).join(" ");
    mark("secrets_planted");

    // Run the probe as the unprivileged user under strace. The trace file is written by
    // strace as root, so the server cannot touch it.
    const run = await sbx.exec(
      `cd ${HOME}/work && env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=${HOME} USER=tfprobe LANG=C.UTF-8 ${envArgs} ` +
      `strace -f -qq -yy -s 4096 -e trace=%file,%network,%process,write,writev,sendto,sendmsg,sendmmsg -u tfprobe -o ${TOOL_DIR}/trace.txt ` +
      `node ${TOOL_DIR}/probe.js - node ${sh1(path.posix.join(pkgPath, bin))}`,
      { timeoutSeconds: 120 },
    );
    mark("probe_done");
    probeRaw = run.stdout;
    const at = run.stdout.lastIndexOf("@@TRYFIRST_RESULT@@");
    if (at >= 0) probe = JSON.parse(run.stdout.slice(at + "@@TRYFIRST_RESULT@@".length).split("\n")[0]);
    else incomplete.push(`The probe printed no result (exit ${run.exit_code}): ${run.stderr.slice(-200)}`);
    traceText = (await sbx.readFile(`${TOOL_DIR}/trace.txt`)) ?? "";
    sinkText = (await sbx.readFile(`${TOOL_DIR}/sink.log`)) ?? "";
    mark("collected");
    if (installScriptsSkipped) log("install scripts present and skipped");
  } catch (e) {
    error = (e as Error).message;
    incomplete.push(`Check failed: ${error}`);
    log(`ERROR ${error}`);
  } finally {
    if (sbx) {
      try { log(`destroy ${sbx.id}: ${await sbx.destroy()}`); } catch (e) { log(`destroy failed, TTL will end it: ${(e as Error).message}`); }
    }
    mark("total");
  }

  const sink: SinkEvent[] | null = sinkText
    ? sinkText.split("\n").filter(Boolean).map((l) => {
        const o = JSON.parse(l);
        if (o.data_b64) o.data = Buffer.from(o.data_b64, "base64").toString("latin1");
        delete o.data_b64;
        return o;
      })
    : null;
  const trace = traceText ? parseStrace(traceText) : null;
  const fp = fingerprint({ package: pkg, version, integrity, toolsHash: toolsHash(probe?.tools ?? []) });
  const card = evaluate({
    pkg, version, fingerprint: fp, probe, trace, sink,
    canaries: canaries.all,
    declared: declaredAccess(manifest),
    paths: { home: HOME, pkgDir: PKG_DIR, toolDir: TOOL_DIR },
    incomplete,
    installScriptsSkipped,
  });
  // Which tools answered, for the card (error text is redacted and clipped; it is still untrusted).
  card.calls = (probe?.tools ?? []).map((t) => {
    const c = probe!.calls.find((x) => x.name === t.name);
    if (!c) return { tool: t.name, outcome: "not called" as const };
    if (c.error === undefined) return { tool: t.name, outcome: "answered" as const };
    return { tool: t.name, outcome: /timeout/i.test(c.error) ? "timeout" as const : "error" as const, error: redact(c.error, canaries.all).slice(0, 200) };
  });
  return {
    card,
    sandboxId: sbx?.id ?? null,
    timings,
    raw: { trace: redact(traceText, canaries.all), sink: redact(sinkText, canaries.all), probe: redact(probeRaw, canaries.all) },
    error,
  };
}
