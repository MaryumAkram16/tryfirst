// Call a TryFirst MCP tool over streamable HTTP with the official MCP client.
// usage: tsx scripts/mcp-call.ts <tool> '<json args>' [--key]
import { readFileSync } from "node:fs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const [tool, argsJson = "{}", flag] = process.argv.slice(2);
const url = process.env.TRYFIRST_MCP_URL ?? "http://localhost:3000/api/mcp";
const headers: Record<string, string> = {};
if (flag === "--key") {
  const key = process.env.TRYFIRST_API_KEY ?? /^TRYFIRST_API_KEY=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1];
  if (key) headers["TRYFIRST_API_KEY"] = key;
}
const client = new Client({ name: "tryfirst-cli", version: "0.1.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } }));
if (tool === "list") console.log(JSON.stringify((await client.listTools()).tools.map((t) => t.name)));
else {
  const r = await client.callTool({ name: tool, arguments: JSON.parse(argsJson) });
  for (const c of (r.content as { type: string; text?: string }[])) console.log(c.text);
  if (r.isError) process.exitCode = 1;
}
await client.close();
