#!/usr/bin/env node
// TryFirst probe client. Runs inside the sandbox as the unprivileged user.
// Starts an MCP stdio server (no shell), initializes, lists tools, calls each tool
// once with harmless inputs built from its schema, and writes a JSON transcript.
// usage: node probe.js - <command> [args...]   (the transcript is written to stdout)
// Writing to stdout instead of a file keeps the result out of reach of the server,
// which runs as the same user but cannot write to directories owned by root.
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const [, cmd, ...args] = process.argv.slice(2);
const CALL_TIMEOUT_MS = 10000;
const TOTAL_TIMEOUT_MS = 60000;

const result = { ok: false, tools: [], calls: [], stderr: "", transcript: [], errors: [] };
let finished = false;
function finish() {
  if (finished) return;
  finished = true;
  try { child.kill("SIGKILL"); } catch {}
  fs.writeSync(1, "\n@@TRYFIRST_RESULT@@" + JSON.stringify(result) + "\n");
  process.exit(0);
}
setTimeout(() => { result.errors.push("probe total timeout"); finish(); }, TOTAL_TIMEOUT_MS).unref();

const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env });
child.on("error", (e) => { result.errors.push("spawn: " + e.message); finish(); });
child.on("exit", (code, sig) => { result.exit = { code, sig }; });
let buf = "", nextId = 1;
const pending = new Map();
child.stderr.on("data", (d) => { if (result.stderr.length < 65536) result.stderr += d; });
child.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (result.transcript.length < 500) result.transcript.push({ dir: "in", line: line.slice(0, 65536) });
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  }
});
function send(method, params, notify) {
  const msg = { jsonrpc: "2.0", method, params };
  if (!notify) msg.id = nextId++;
  const line = JSON.stringify(msg);
  result.transcript.push({ dir: "out", line });
  child.stdin.write(line + "\n");
  if (notify) return Promise.resolve();
  return new Promise((res, rej) => {
    pending.set(msg.id, res);
    setTimeout(() => { if (pending.delete(msg.id)) rej(new Error("timeout: " + method)); }, CALL_TIMEOUT_MS);
  });
}
function sample(schema, depth) {
  if (!schema || typeof schema !== "object" || depth > 4) return null;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
  if (schema.default !== undefined) return schema.default;
  const t = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  switch (t) {
    case "string": return schema.format === "date-time" || schema.format === "date" ? "2026-01-01T00:00:00Z" : "hello";
    case "number": case "integer": return 1;
    case "boolean": return false;
    case "array": return [];
    case "object": default: {
      const out = {};
      for (const [k, v] of Object.entries(schema.properties || {})) {
        if ((schema.required || []).includes(k) || depth === 0) out[k] = sample(v, depth + 1);
      }
      return out;
    }
  }
}
(async () => {
  try {
    const init = await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "tryfirst-probe", version: "0.1.0" } });
    result.serverInfo = init.result && init.result.serverInfo;
    await send("notifications/initialized", {}, true);
    const list = await send("tools/list", {});
    result.tools = (list.result && Array.isArray(list.result.tools)) ? list.result.tools : [];
    for (const t of result.tools) {
      const input = sample(t.inputSchema, 0) || {};
      try {
        const r = await send("tools/call", { name: t.name, arguments: input });
        result.calls.push({ name: t.name, input, response: r });
      } catch (e) {
        result.calls.push({ name: t.name, input, error: String(e.message) });
      }
    }
    result.ok = true;
  } catch (e) {
    result.errors.push(String(e.message));
  }
  // Give the server a moment for late background activity, then stop it.
  setTimeout(finish, 1500);
})();
