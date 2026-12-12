// Landing page and public demo. The demo runs only the built-in fixtures in /fixtures.
import { headers } from "next/headers";
import { db, type CheckRow } from "@/lib/db";
import { listFixtures } from "@/lib/fixtures";
import { LIMITS } from "@/lib/service";
import { runFixtureCheck } from "./actions";
import { ago, StatusBadge } from "./ui";

export const dynamic = "force-dynamic";
// The demo's server action runs the check after it redirects, inside this function's lifetime.
export const maxDuration = 300;

const ABOUT: Record<string, string> = {
  "honest-weather": "Does only what it says: returns a canned forecast.",
  "nosy-notes": "Reads the fake OPENAI_API_KEY and returns it in a tool result.",
  "poisoned-helper": "Hides an instruction to the agent inside a tool description.",
  "quiet-caller": "Makes a network request it never declared, to a reserved .invalid domain.",
  "turncoat@1.0.0": "Version 1 of a weather server: clean.",
  "turncoat@2.0.0": "Version 2 of the same server: now reads secrets. Shows an approval being voided.",
};

const ERRORS: Record<string, string> = {
  busy: "Another public demo check is running right now (1 at a time). Try again in about two minutes.",
  daily_limit: `The public demo limit of ${LIMITS.public.maxPerDay} checks per day is used up. It resets at 00:00 UTC.`,
  unknown: "Only the built-in test servers can be checked from this page.",
  invalid: "That check could not be started.",
  error: "Something went wrong while starting the check. Nothing was started.",
};

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { e } = await searchParams;
  const h = await headers();
  const origin = process.env.TRYFIRST_PUBLIC_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const fixtures = listFixtures();
  let recent: CheckRow[] = [];
  let recentError = false;
  try { recent = await db.recentChecks(12); } catch { recentError = true; }

  return (
    <main>
      <h1>Try an MCP server before your agent trusts it</h1>
      <p className="lead">
        TryFirst runs an MCP server in a throwaway sandbox with <strong>fake secrets</strong>, compares what it <strong>claims</strong> with
        what it <strong>did</strong>, and shows a person a permission card. The person approves or blocks it. The decision is bound to a
        fingerprint of that exact version, so if the server changes, the approval no longer applies.
      </p>

      <div className="grid3">
        <div className="box"><h3>1. Check</h3><span className="small">The agent calls <code>check_server</code>. The server runs in a sandbox with fake keys and no real network. File, network and process activity is traced.</span></div>
        <div className="box"><h3>2. Decide</h3><span className="small">A person opens the permission card (claimed vs observed, with evidence) and clicks Approve or Block. That needs the admin passcode.</span></div>
        <div className="box"><h3>3. Enforce</h3><span className="small">Before connecting, the agent calls <code>is_approved</code>. It returns <code>approved</code>, <code>blocked</code>, <code>pending</code>, or <code>changed</code> if the version or fingerprint differs.</span></div>
      </div>

      <h2>Try it: built-in test servers</h2>
      <p className="small muted">
        These are small servers we wrote to show each kind of problem. A check really runs in a sandbox and takes about 70 to 110 seconds.
        If the same server was checked in the last hour, that result is shown instead. This page can only check these servers.
        Limits: {LIMITS.public.maxRunning} at a time and {LIMITS.public.maxPerDay} per day for this demo, separate from API-key checks.
      </p>
      {e && <div className="banner amber">{ERRORS[e] ?? ERRORS.error}</div>}
      <div className="grid3">
        {fixtures.map((f) => {
          const at = f.lastIndexOf("@");
          const name = f.slice(0, at).replace("@tryfirst-fixtures/", "");
          return (
            <div className="box fixture" key={f}>
              <div><strong>{name}</strong> <span className="muted mono">{f.slice(at + 1)}</span></div>
              <span className="small">{ABOUT[`${name}@${f.slice(at + 1)}`] ?? ABOUT[name]}</span>
              <form action={runFixtureCheck}>
                <input type="hidden" name="fixture" value={f} />
                <button className="primary" type="submit">Run check</button>
              </form>
            </div>
          );
        })}
      </div>

      <h2>Recent checks</h2>
      {recentError ? <p className="muted">Could not load recent checks.</p> : recent.length === 0 ? <p className="muted">None yet.</p> : (
        <div className="box" style={{ padding: 0 }}>
          <table>
            <thead><tr><th>Server</th><th>Result</th><th>Started</th><th></th></tr></thead>
            <tbody>
              {recent.map((c) => (
                <tr key={c.id}>
                  <td><span className="mono">{c.package}@{c.version}</span></td>
                  <td><StatusBadge status={c.status} rec={c.recommendation} /></td>
                  <td className="muted">{ago(c.created_at)}</td>
                  <td><a href={`/checks/${c.id}`}>Open card</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Use it from an agent (MCP)</h2>
      <div className="box">
        <p className="small" style={{ marginTop: 0 }}>Endpoint (streamable HTTP): <code>{origin}/api/mcp</code>. Four tools: <code>check_server</code>, <code>get_report</code>, <code>is_approved</code>, <code>find_alternatives</code>. None of them can approve: only a person on this site can.</p>
        <pre className="cmd">claude mcp add --transport http tryfirst {origin}/api/mcp</pre>
        <p className="small muted" style={{ marginBottom: 0 }}>Built-in test servers work without a key. Checking real npm packages needs a <code>TRYFIRST_API_KEY</code> header (1 at a time, {LIMITS.key.maxPerDay} per day).</p>
      </div>
    </main>
  );
}
