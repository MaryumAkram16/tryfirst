// Node preload hook (node --require hook.cjs). Logs file, network and process
// activity of the Node process it is loaded into, as JSON lines to $TF_HOOK_LOG.
// Limits: sees only Node APIs in processes that load it; native code, raw
// syscalls and non-Node children escape it. A hostile server can also undo it.
"use strict";
const fs = require("fs");
const LOG = process.env.TF_HOOK_LOG;
if (LOG) {
  const write = fs.appendFileSync.bind(fs);
  const log = (kind, detail) => { try { write(LOG, JSON.stringify({ t: Date.now(), pid: process.pid, kind, detail }) + "\n"); } catch {} };
  const wrap = (obj, name, kind, fmt) => {
    const orig = obj[name];
    if (typeof orig !== "function") return;
    obj[name] = function (...args) { log(kind, { fn: name, ...fmt(args) }); return orig.apply(this, args); };
  };
  const p = (a) => ({ path: String(a[0]) });
  for (const n of ["readFileSync", "readFile", "openSync", "open", "writeFileSync", "writeFile", "appendFile", "readdirSync", "readdir", "createReadStream", "createWriteStream"]) {
    wrap(fs, n, /write|append/i.test(n) ? "file_write" : "file_read", p);
  }
  for (const n of ["readFile", "open", "writeFile", "readdir"]) wrap(fs.promises, n, /write/i.test(n) ? "file_write" : "file_read", p);
  const net = require("net");
  wrap(net, "connect", "net_connect", (a) => ({ target: JSON.stringify(a[0]) }));
  wrap(net, "createConnection", "net_connect", (a) => ({ target: JSON.stringify(a[0]) }));
  wrap(net.Socket.prototype, "connect", "net_connect", (a) => ({ target: JSON.stringify(a[0]) }));
  const dns = require("dns");
  wrap(dns, "lookup", "dns_lookup", (a) => ({ host: String(a[0]) }));
  for (const mod of ["http", "https"]) {
    const m = require(mod);
    wrap(m, "request", "http_request", (a) => ({ target: typeof a[0] === "string" ? a[0] : JSON.stringify(a[0] && { host: a[0].host || a[0].hostname, path: a[0].path }) }));
  }
  const cp = require("child_process");
  for (const n of ["spawn", "exec", "execFile", "fork", "spawnSync", "execSync", "execFileSync"]) wrap(cp, n, "process", (a) => ({ cmd: String(a[0]), args: Array.isArray(a[1]) ? a[1].map(String) : undefined }));
  log("hook_loaded", { argv: process.argv });
  // Make child Node processes load the hook too.
  process.env.NODE_OPTIONS = ((process.env.NODE_OPTIONS || "") + " --require " + __filename).trim();
}
