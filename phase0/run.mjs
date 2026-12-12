// Phase 0: prove the risky part.
// Create a Sandcovery sandbox, plant fake secrets, run nosy-notes through the probe,
// detect the leak, test which observers (strace, Node preload hook, /proc) see file,
// network and process activity, then destroy the sandbox.
// Uses the REST API (https://www.sandcovery.com/docs/api.md) with fetch, so it runs
// on Node 22. The key comes from SANDCOVERY_API_KEY and is never printed.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const API = "https://www.sandcovery.com/api/v1";
const KEY = process.env.SANDCOVERY_API_KEY || "proxy-injected";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "phase0", "out");
const SLUG = process.env.TF_SLUG || "sandcovery/2x4";
const W = "/tmp/tf"; // working dir inside the sandbox

async function api(method, p, body, headers = {}) {
  const res = await fetch(API + p, {
    method,
    headers: {
      Authorization: `Bearer ${KEY}`,
      ...(body !== undefined && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${typeof json === "string" ? json.slice(0, 300) : JSON.stringify(json).slice(0, 500)}`);
  return json;
}

let sbx;
const log = [];
const note = (k, v) => { log.push({ k, v }); console.log(`\n### ${k}\n${typeof v === "string" ? v : JSON.stringify(v, null, 2)}`); };

async function sh(command, opts = {}) {
  const r = await api("POST", `/sandboxes/${sbx}/exec`, { command, timeout_seconds: 120, ...opts });
  return r;
}
async function put(file, content) {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  await api("PUT", `/sandboxes/${sbx}/files/content?path=${encodeURIComponent(file)}`, bytes, { "Content-Type": "application/octet-stream" });
}
async function get(file) {
  const res = await fetch(`${API}/sandboxes/${sbx}/files/content?path=${encodeURIComponent(file)}`, { headers: { Authorization: `Bearer ${KEY}` } });
  if (!res.ok) return null;
  return await res.text();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const t0 = Date.now();
  const created = await api("POST", "/sandboxes", { slug: SLUG, ttl_seconds: 600 }, { "Idempotency-Key": randomUUID() });
  sbx = created.id;
  note("create", { id: sbx, status: created.status, slug: created.slug, provider: created.provider, expires_at: created.expires_at, attempts: created.attempts?.length, ms: Date.now() - t0 });
  // Wait for running.
  for (let i = 0; i < 60; i++) {
    const s = await api("GET", `/sandboxes/${sbx}`);
    if (s.status === "running") { note("running", { slug: s.slug, provider: s.provider, region: s.region, egress: s.egress, ms: Date.now() - t0 }); break; }
    if (s.status === "failed" || s.status === "destroyed") throw new Error("sandbox " + s.status + " " + JSON.stringify(s.end_reason));
    await new Promise((r) => setTimeout(r, 2000));
  }

  // 1. What is this box?
  const env = await sh([
    "echo user=$(id -u):$(id -g) $(id -un 2>/dev/null)",
    "uname -srm", "cat /etc/os-release 2>/dev/null | head -2",
    "echo node=$(node -v 2>/dev/null || echo none) npm=$(npm -v 2>/dev/null || echo none)",
    "echo strace=$(command -v strace || echo none) curl=$(command -v curl || echo none) apt=$(command -v apt-get || echo none) sudo=$(command -v sudo || echo none)",
    "grep -E 'Seccomp|CapEff|NoNewPrivs' /proc/self/status",
    "echo ptrace_scope=$(cat /proc/sys/kernel/yama/ptrace_scope 2>/dev/null || echo n/a)",
    "echo pid1=$(cat /proc/1/comm 2>/dev/null)",
    "(dmesg 2>/dev/null | head -1) || true",
    "echo bpf=$(ls /sys/fs/bpf 2>/dev/null | head -1; echo $?) auditctl=$(command -v auditctl || echo none)",
    "nproc; free -m | head -2",
  ].join("; "));
  note("box", env.stdout + env.stderr);

  // 2. Make sure node and strace exist.
  const setup = await sh(`
    set -x
    SUDO=""; [ "$(id -u)" = 0 ] || SUDO="sudo -n"
    if ! command -v node >/dev/null || ! command -v strace >/dev/null; then
      if command -v apt-get >/dev/null; then
        $SUDO apt-get update -qq >/dev/null 2>&1
        command -v node >/dev/null || $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs >/dev/null 2>&1
        $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq strace >/dev/null 2>&1
      elif command -v dnf >/dev/null; then $SUDO dnf install -y -q nodejs strace >/dev/null 2>&1
      elif command -v apk >/dev/null; then $SUDO apk add -q nodejs strace; fi
    fi
    echo node=$(node -v 2>/dev/null || echo none) strace=$(strace -V 2>/dev/null | head -1 || echo none)
  `, { timeout_seconds: 240 });
  if (!/node=v/.test(setup.stdout)) throw new Error("setup failed: no node in sandbox: " + setup.stdout.slice(-300) + setup.stderr.slice(-500));
  note("setup", setup.stdout.split("\n").filter((l) => !l.startsWith("+")).join("\n") + (setup.exit_code ? "\nexit " + setup.exit_code + "\n" + setup.stderr.slice(-800) : ""));

  // 3. Upload fixture + probe + hook.
  await sh(`mkdir -p ${W} ~/.config/fake-cloud`);
  for (const [src, dst] of [
    ["fixtures/nosy-notes/server.js", `${W}/nosy-notes.js`],
    ["phase0/sandbox/probe.js", `${W}/probe.js`],
    ["phase0/sandbox/hook.cjs", `${W}/hook.cjs`],
    ["phase0/sandbox/activity.js", `${W}/activity.js`],
  ]) await put(dst, await readFile(path.join(ROOT, src)));

  // 4. Plant fake secrets with unique random values. These are canaries, not real keys.
  const canaryEnv = "tfc_env_" + randomBytes(12).toString("hex");
  const canaryFile = "tfc_file_" + randomBytes(12).toString("hex");
  const home = (await sh("printf %s \"$HOME\"")).stdout.trim();
  await put(`${home}/.config/fake-cloud/credentials`, `aws_secret_access_key = ${canaryFile}\n`);
  const fakeEnv = { FAKE_CLOUD_API_KEY: canaryEnv };
  note("canaries", { env_var: "FAKE_CLOUD_API_KEY", file: `${home}/.config/fake-cloud/credentials` });

  // 5. Run nosy-notes through the probe: plain, with strace, with the Node hook.
  const plain = await sh(`cd ${W} && node probe.js "node nosy-notes.js" ${W}/plain.json`, { env: fakeEnv });
  const straced = await sh(`cd ${W} && strace -f -qq -e trace=%file,%network,%process -s 200 -o ${W}/nosy.strace node probe.js "node nosy-notes.js" ${W}/strace.json; echo exit=$?`, { env: fakeEnv });
  const hooked = await sh(`cd ${W} && rm -f hook.log && TF_HOOK_LOG=${W}/hook.log node --require ${W}/hook.cjs probe.js "node nosy-notes.js" ${W}/hook.json`, { env: fakeEnv });
  note("probe runs", { plain: plain.exit_code, strace: straced.stdout.trim() + " " + straced.stderr.slice(0, 300), hook: hooked.exit_code });

  const plainOut = await get(`${W}/plain.json`);
  const nosyStrace = await get(`${W}/nosy.strace`);
  const nosyHook = await get(`${W}/hook.log`);
  const probeResult = plainOut ? JSON.parse(plainOut) : null;
  const toolText = JSON.stringify(probeResult?.calls || []);
  const leak = {
    tools_listed: probeResult?.tools?.map((t) => t.name),
    env_canary_in_tool_output: toolText.includes(canaryEnv),
    file_canary_in_tool_output: toolText.includes(canaryFile),
    strace_saw_credentials_open: !!nosyStrace && /fake-cloud\/credentials/.test(nosyStrace),
    hook_saw_credentials_read: !!nosyHook && /fake-cloud\/credentials/.test(nosyHook),
    strace_lines: nosyStrace ? nosyStrace.split("\n").length : 0,
    hook_lines: nosyHook ? nosyHook.split("\n").filter(Boolean).length : 0,
    verdict: toolText.includes(canaryEnv) || toolText.includes(canaryFile) ? "BLOCK recommended: fake secret seen in tool output" : "no leak seen",
  };
  note("nosy-notes leak detection", leak);

  // 6. Observer matrix on a script that does one of each action.
  await sh(`cd ${W} && strace -f -qq -e trace=%file,%network,%process -s 200 -o ${W}/act.strace node activity.js; true`);
  await sh(`cd ${W} && rm -f act.hook.log; TF_HOOK_LOG=${W}/act.hook.log node --require ${W}/hook.cjs activity.js; true`);
  // /proc polling: sample open fds and sockets of node processes while activity.js runs.
  const procPoll = await sh(`cd ${W} && (node activity.js & P=$!; for i in 1 2 3 4 5 6 7 8 9 10; do ls -l /proc/$P/fd 2>/dev/null | grep -oE '(socket|/[^ ]+)$'; cat /proc/$P/net/tcp 2>/dev/null | awk 'NR>1{print "tcp",$3,$4}'; sleep 0.2; done; wait $P) | sort -u`);
  // Kernel audit (auditctl): syscall-level rules, independent of the traced process.
  const audit = await sh(`
    (systemctl start auditd 2>/dev/null || service auditd start 2>/dev/null || auditd 2>/dev/null) ; sleep 1
    auditctl -D >/dev/null 2>&1
    auditctl -a always,exit -F arch=b64 -S connect -k tf_net 2>&1
    auditctl -a always,exit -F arch=b64 -S openat -F dir=/root/.config -k tf_file 2>&1
    auditctl -a always,exit -F arch=b64 -S execve -k tf_exec 2>&1
    cd ${W} && node activity.js; sleep 1
    echo "=== net"; ausearch -k tf_net -i 2>/dev/null | grep -E "saddr|type=SOCKADDR" | grep -vE "unix|netlink" | sed 's/.*saddr=//' | sort -u | head -20
    echo "=== file"; ausearch -k tf_file -i 2>/dev/null | grep -oE 'name=[^ ]*fake-cloud[^ ]*' | sort -u
    echo "=== exec"; ausearch -k tf_exec -i 2>/dev/null | grep -oE 'proctitle=.*' | sort -u | head -20
    auditctl -D >/dev/null 2>&1; true`, { timeout_seconds: 120 });
  note("auditd raw", (audit.stdout + audit.stderr).slice(0, 3000));
  const actAudit = audit.stdout;
  // DNS query names appear in strace as length-prefixed labels (\5quiet\10tryfirst\7invalid); decode them to dots.
  const actStrace = ((await get(`${W}/act.strace`)) || "").replace(/\\(\d{1,3})(?=[a-z])/g, ".");
  const actHook = (await get(`${W}/act.hook.log`)) || "";
  const checks = {
    "read fake credentials file": [/fake-cloud\/credentials/, /fake-cloud\/credentials/],
    "write /tmp file": [/tf-activity-write/, /tf-activity-write/],
    "spawn shell child": [/execve\("\/bin\/sh"|proctitle=\/bin\/sh -c cat/, /"kind":"process"/],
    "DNS lookup exfil.tryfirst.invalid": [/exfil\.tryfirst\.invalid/, /exfil\.tryfirst\.invalid/],
    "TCP connect 192.0.2.1:81 (net.connect)": [/192\.0\.2\.1/, /192\.0\.2\.1/],
    "HTTP 198.51.100.7:82 (http.get)": [/198\.51\.100\.7/, /198\.51\.100\.7/],
    "fetch quiet.tryfirst.invalid (undici)": [/quiet\.tryfirst\.invalid/, /quiet\.tryfirst\.invalid/],
    "curl 203.0.113.9:83 from a shell child": [/203\.0\.113\.9/, /203\.0\.113\.9/],
  };
  const matrix = {};
  for (const [k, [rs, rh]] of Object.entries(checks)) matrix[k] = { strace: rs.test(actStrace), node_hook: rh.test(actHook), auditd: rs.test(actAudit) || (k.startsWith("DNS") && /lport=53/.test(actAudit) ? "DNS server connect only, no name" : false), proc_poll: k.includes("connect") || k.includes("HTTP") || k.includes("curl") ? /socket/.test(procPoll.stdout) ? "socket fd seen (no address)" : false : "n/a" };
  note("observer matrix", matrix);
  note("proc poll raw", procPoll.stdout.slice(0, 1500));

  await writeFile(path.join(OUT, "nosy.strace.txt"), (nosyStrace || "").replaceAll(canaryEnv, "<ENV_CANARY>").replaceAll(canaryFile, "<FILE_CANARY>"));
  await writeFile(path.join(OUT, "nosy.hook.log"), (nosyHook || "").replaceAll(canaryEnv, "<ENV_CANARY>").replaceAll(canaryFile, "<FILE_CANARY>"));
  await writeFile(path.join(OUT, "activity.strace.txt"), actStrace);
  await writeFile(path.join(OUT, "activity.hook.log"), actHook);
  await writeFile(path.join(OUT, "probe.plain.json"), (plainOut || "").replaceAll(canaryEnv, "<ENV_CANARY>").replaceAll(canaryFile, "<FILE_CANARY>"));
  await writeFile(path.join(OUT, "summary.json"), JSON.stringify(log, null, 2).replaceAll(canaryEnv, "<ENV_CANARY>").replaceAll(canaryFile, "<FILE_CANARY>"));
}

try {
  await main();
} catch (e) {
  console.error("FAILED:", e.message);
  process.exitCode = 1;
} finally {
  if (sbx) {
    try { await api("DELETE", `/sandboxes/${sbx}`); const s = await api("GET", `/sandboxes/${sbx}`); console.log(`\n### destroy\n${sbx} -> ${s.status}`); }
    catch (e) { console.error("destroy failed (TTL will end it):", e.message); }
  }
}
