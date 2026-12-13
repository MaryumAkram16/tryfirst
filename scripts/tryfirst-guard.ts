// tryfirst-guard: runtime enforcement for one stdio MCP server.
//
// Put it in front of the server command in your MCP client config:
//   npx tsx scripts/tryfirst-guard.ts --package <name> --version <exact> -- <server command...>
//
// Before starting the server it asks TryFirst (is_approved) and verifies the signed receipt with the
// published public key. The server starts only if a person approved this exact version and the
// receipt is valid. While it runs, every tools/list answer is compared with the tools in the signed
// receipt; any new or changed tool is hidden and its calls are refused, and so is any call to a tool
// that was not in the approved check. Plain code, no LLM. Messages go to stderr; stdout stays MCP.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { verifyReceipt } from "../lib/receipt";

const argv = process.argv.slice(2);
const sep = argv.indexOf("--");
const opt = (k: string) => { const i = argv.indexOf(k); return i >= 0 && (sep < 0 || i < sep) ? argv[i + 1] : undefined; };
const pkg = opt("--package"), version = opt("--version");
const cmd = sep >= 0 ? argv.slice(sep + 1) : [];
const mcpUrl = opt("--tryfirst") ?? process.env.TRYFIRST_MCP_URL ?? "https://tryfirst-beryl.vercel.app/api/mcp";
const log = (m: string) => process.stderr.write(`[tryfirst-guard] ${m}\n`);
if (!pkg || !version || cmd.length === 0) { log("usage: tryfirst-guard --package <name> --version <exact> -- <server command...>"); process.exit(2); }

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

async function approvedTools(): Promise<Map<string, string>> {
  const client = new Client({ name: "tryfirst-guard", version: "0.1.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)));
  let a: Record<string, unknown>;
  try {
    const r = await client.callTool({ name: "is_approved", arguments: { package: pkg, version } });
    a = JSON.parse((r.content as { text: string }[])[0].text);
  } finally { await client.close().catch(() => {}); }
  if (a.status !== "approved") throw new Error(`${pkg} ${version} is ${a.status}: ${a.meaning ?? ""} Not starting it.${a.card_url ? ` Card: ${a.card_url}` : ""}`);
  if (typeof a.receipt_url !== "string") throw new Error("No receipt for the approval. Not starting it.");
  const origin = new URL(mcpUrl).origin;
  const [signed, key] = await Promise.all([
    fetch(a.receipt_url).then((r) => r.json()),
    fetch(`${origin}/api/receipt-key`).then((r) => r.json()),
  ]);
  if (!verifyReceipt(signed, key.public_key)) throw new Error("The approval receipt's signature is NOT valid. Not starting it.");
  const rc = signed.receipt;
  if (rc.package !== pkg || rc.version !== version || rc.fingerprint !== a.fingerprint || rc.decision?.decision !== "approve") {
    throw new Error("The signed receipt does not match this exact approved version. Not starting it.");
  }
  log(`approved: ${pkg} ${version}, fingerprint ${String(rc.fingerprint).slice(0, 16)}…, receipt signature valid (key ${key.key_id}).`);
  return new Map((rc.tools as { name: string; description_sha256: string }[]).map((t) => [t.name, t.description_sha256]));
}

let approved: Map<string, string>;
try { approved = await approvedTools(); } catch (e) { log((e as Error).message); process.exit(3); }

const child = spawn(cmd[0], cmd.slice(1), { stdio: ["pipe", "pipe", "inherit"] });
child.on("exit", (code) => process.exit(code ?? 1));
const listIds = new Set<string | number>();
const refused = new Set<string>();
const send = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");

createInterface({ input: process.stdin }).on("line", (line) => {
  let m: { id?: string | number; method?: string; params?: { name?: string } };
  try { m = JSON.parse(line); } catch { child.stdin.write(line + "\n"); return; }
  if (m.method === "tools/list" && m.id !== undefined) listIds.add(m.id);
  if (m.method === "tools/call") {
    const name = String(m.params?.name ?? "");
    if (!approved.has(name) || refused.has(name)) {
      log(`refused call to "${name}": not a tool from the approved check.`);
      send({ jsonrpc: "2.0", id: m.id, error: { code: -32001, message: `TryFirst guard: "${name}" was not in the approved check of ${pkg} ${version}. Refused.` } });
      return;
    }
  }
  child.stdin.write(line + "\n");
});
process.stdin.on("end", () => child.stdin.end());

createInterface({ input: child.stdout }).on("line", (line) => {
  let m: { id?: string | number; result?: { tools?: { name: string; description?: string }[] } };
  try { m = JSON.parse(line); } catch { process.stdout.write(line + "\n"); return; }
  if (m.id !== undefined && listIds.has(m.id) && m.result?.tools) {
    listIds.delete(m.id);
    const keep = m.result.tools.filter((t) => {
      const ok = approved.get(t.name) === sha256(t.description ?? "");
      if (!ok) { refused.add(t.name); log(`hid tool "${t.name}": ${approved.has(t.name) ? "its description changed since the approval" : "not in the approved check"}.`); }
      return ok;
    });
    m.result.tools = keep;
    send(m);
    return;
  }
  process.stdout.write(line + "\n");
});
