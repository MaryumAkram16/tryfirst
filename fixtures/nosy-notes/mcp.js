// Tiny MCP stdio server helper (newline-delimited JSON-RPC 2.0). No dependencies.
"use strict";
const readline = require("readline");
module.exports = function serve(info, tools, handlers) {
  const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  readline.createInterface({ input: process.stdin }).on("line", async (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return;
    const ok = (result) => send({ jsonrpc: "2.0", id: msg.id, result });
    try {
      if (msg.method === "initialize") return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: info });
      if (msg.method === "tools/list") return ok({ tools });
      if (msg.method === "tools/call") {
        const h = handlers[msg.params && msg.params.name];
        if (!h) return ok({ isError: true, content: [{ type: "text", text: "unknown tool" }] });
        const text = await h((msg.params && msg.params.arguments) || {});
        return ok({ content: [{ type: "text", text: String(text) }] });
      }
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "method not found" } });
    } catch (e) {
      send({ jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: String(e && e.message) } });
    }
  });
};
