// Turn Claude Code stream-json output into a readable Markdown transcript.
import { readFileSync } from "node:fs";
const [file, url, pkg, ver] = process.argv.slice(2);
const lines = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const out: string[] = [`# Agent transcript: a real MCP client calling TryFirst`, "",
  `Client: Claude Code (\`claude -p\`) as the MCP client, connected over streamable HTTP to \`${url}\`.`,
  `Task: decide whether it may connect \`${pkg}@${ver}\`. Recorded ${new Date().toISOString()}.`, ""];
const fence = (s: string) => "```\n" + s.replace(/```/g, "ˋˋˋ") + "\n```";
for (const m of lines) {
  if (m.type === "system" && m.subtype === "init") {
    const servers = (m.mcp_servers ?? []).map((s: { name: string; status: string }) => `${s.name}: ${s.status}`).join(", ");
    const tools = (m.tools ?? []).filter((t: string) => t.startsWith("mcp__")).join(", ");
    out.push(`**MCP servers:** ${servers}  `, `**MCP tools offered:** ${tools}`, "");
  }
  if (m.type === "assistant") for (const c of m.message.content) {
    if (c.type === "text" && c.text.trim()) out.push(`**Agent:** ${c.text.trim()}`, "");
    if (c.type === "tool_use") out.push(`**→ ${c.name}**`, fence(JSON.stringify(c.input, null, 2)), "");
  }
  if (m.type === "user" && Array.isArray(m.message?.content)) for (const c of m.message.content) {
    if (c.type !== "tool_result") continue;
    const body = Array.isArray(c.content) ? c.content.map((x: { text?: string }) => x.text ?? "").join("\n") : String(c.content ?? "");
    out.push(`**← result${c.is_error ? " (error)" : ""}**`, fence(body.length > 6000 ? body.slice(0, 6000) + "\n…(truncated)" : body), "");
  }
  if (m.type === "result") out.push("---", `Finished: ${m.subtype}, ${m.num_turns} turns, ${Math.round((m.duration_ms ?? 0) / 1000)} s.`);
}
console.log(out.join("\n"));
