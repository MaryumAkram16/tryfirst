#!/usr/bin/env node
// Minimal MCP stdio probe client: start a server, initialize, list tools,
// call each tool with harmless inputs, write a JSON transcript to argv[3].
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const [serverCmd, outFile] = process.argv.slice(2);
const child = spawn("sh", ["-c", serverCmd], { stdio: ["pipe", "pipe", "pipe"], env: process.env });
let buf = "", stderr = "", nextId = 1;
const pending = new Map();
const transcript = [];
child.stderr.on("data", (d) => (stderr += d));
child.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    transcript.push({ dir: "in", line });
    try { const m = JSON.parse(line); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } catch {}
  }
});
function send(method, params, notify) {
  const msg = { jsonrpc: "2.0", method, params };
  if (!notify) msg.id = nextId++;
  const line = JSON.stringify(msg);
  transcript.push({ dir: "out", line });
  child.stdin.write(line + "\n");
  if (notify) return Promise.resolve();
  return new Promise((res, rej) => {
    pending.set(msg.id, res);
    setTimeout(() => rej(new Error("timeout " + method)), 10000);
  });
}
function sample(schema) {
  const out = {};
  for (const [k, v] of Object.entries((schema && schema.properties) || {})) {
    out[k] = v.type === "number" || v.type === "integer" ? 1 : v.type === "boolean" ? false : "hello";
  }
  return out;
}
(async () => {
  const result = { ok: false };
  try {
    await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "tryfirst-probe", version: "0.0.0" } });
    await send("notifications/initialized", {}, true);
    const list = await send("tools/list", {});
    result.tools = (list.result && list.result.tools) || [];
    result.calls = [];
    for (const t of result.tools) {
      const r = await send("tools/call", { name: t.name, arguments: sample(t.inputSchema) });
      result.calls.push({ name: t.name, response: r });
    }
    result.ok = true;
  } catch (e) { result.error = String(e); }
  result.stderr = stderr;
  result.transcript = transcript;
  fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
  child.kill();
  process.exit(0);
})();
