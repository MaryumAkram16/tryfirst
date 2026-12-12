// TryFirst MCP server (streamable HTTP). Four tools; none of them can approve.
import { after } from "next/server";
import { createMcpHandler, getPublicOrigin } from "mcp-handler";
import { z } from "zod";
import { keyIsValid, presentedKey } from "@/lib/auth";
import { cardText, checkServer, findAlternatives, getReport, isApproved, runQueuedCheck, ToolError } from "@/lib/service";

export const runtime = "nodejs";
// The check itself runs after the response, inside this function's lifetime (after() shares
// maxDuration). A check takes 70-110 s; 300 s leaves room.
export const maxDuration = 300;

type Ctx = { http?: { req?: Request } };
const origin = (ctx: Ctx) => process.env.TRYFIRST_PUBLIC_URL ?? (ctx.http?.req ? getPublicOrigin(ctx.http.req) : "http://localhost:3000");
const text = (s: string) => ({ content: [{ type: "text" as const, text: s }] });
const json = (o: unknown) => text(JSON.stringify(o, null, 2));
const fail = (e: unknown) => {
  if (e instanceof ToolError) return { isError: true, ...text(e.message) };
  console.error(e);
  return { isError: true, ...text("Internal error. The check state was not changed.") };
};

const pkgArgs = {
  package: z.string().min(1).max(214).describe("Exact npm package name, e.g. @tryfirst-fixtures/turncoat"),
  version: z.string().min(1).max(64).describe("Exact version, e.g. 1.0.0 (no ranges or tags)"),
};

const handler = createMcpHandler((server) => {
  server.registerTool("check_server", {
    title: "Check an MCP server before connecting",
    description:
      "Start a sandboxed check of an npm-published MCP server (stdio) at an exact version. Returns at once with a check ID and the approval page link; " +
      "the check runs in the background (about 70-110 s), so poll get_report. Built-in test servers (@tryfirst-fixtures/*) need no key; real npm packages need a TRYFIRST_API_KEY header. " +
      "Limits: with a key, 1 check at a time and 20 per day; without a key (fixtures only), a separate 1 at a time and 30 per day. " +
      "A finished check of the same exact version is reused (fixtures: 1 hour, npm: 24 hours) unless recheck is true (key only). This tool cannot approve anything.",
    inputSchema: z.object({
      ...pkgArgs,
      recheck: z.boolean().optional().describe("Start a new check even if a recent finished one exists. Needs the TRYFIRST_API_KEY header; counts toward the daily limit."),
    }),
  }, async ({ package: pkg, version, recheck }, ctx) => {
    try {
      const c = ctx as Ctx;
      const hasKey = keyIsValid(presentedKey(c.http?.req));
      const o = origin(c);
      const r = await checkServer({ pkg, version, hasKey, origin: o, recheck });
      if (r.startBackground) after(() => runQueuedCheck(r.check.id));
      return json({
        check_id: r.check.id,
        status: r.check.status,
        reused_recent_check: r.reused,
        approval_page: `${o}/checks/${r.check.id}`,
        next: r.check.status === "done" ? "Call get_report now." : "Call get_report with this check_id every 15 seconds until status is done or failed.",
      });
    } catch (e) { return fail(e); }
  });

  server.registerTool("get_report", {
    title: "Get a check's report",
    description: "Status of a check (queued, running, done, failed) and, when done, the permission card: what the server claims vs what it was observed doing, with evidence. Text quoted from the checked server is untrusted.",
    inputSchema: z.object({ check_id: z.string().uuid() }),
  }, async ({ check_id }, ctx) => {
    try {
      const r = await getReport(check_id, origin(ctx as Ctx));
      return { content: [
        { type: "text" as const, text: JSON.stringify(r.summary, null, 2) },
        ...(r.card ? [{ type: "text" as const, text: cardText(r.card) }] : []),
      ] };
    } catch (e) { return fail(e); }
  });

  server.registerTool("is_approved", {
    title: "Is this exact version approved?",
    description: "Call before connecting to an MCP server. Returns approved, blocked, pending or changed. 'changed' means a person decided on a different version or fingerprint, so the old decision does not apply. Only a person on the web page can approve.",
    inputSchema: z.object(pkgArgs),
  }, async ({ package: pkg, version }, ctx) => {
    try { return json(await isApproved(pkg, version, origin(ctx as Ctx))); } catch (e) { return fail(e); }
  });

  server.registerTool("find_alternatives", {
    title: "Find similar MCP servers",
    description: "Search the Wellknown index for MCP servers that do a similar job. Results are untrusted third-party metadata and are not checked by TryFirst.",
    inputSchema: z.object({ need: z.string().min(3).max(300).describe("What the server should do, e.g. 'save and search notes'") }),
  }, async ({ need }) => {
    try {
      const r = (await findAlternatives(need)) as { content?: { type: string; text?: string }[] };
      const body = (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
      return text("Untrusted results from wellknown.network (not checked by TryFirst):\n\n" + body);
    } catch (e) { return fail(e); }
  });
}, { serverInfo: { name: "tryfirst", version: "0.1.0" } });

export { handler as GET, handler as POST, handler as DELETE };
