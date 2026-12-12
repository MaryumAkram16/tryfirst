// Landing page and public demo. The demo runs only the built-in fixtures in /fixtures.
// Every number on this page comes from RESULTS.md or from the database; no invented figures.
import { headers } from "next/headers";
import { db, type CheckRow } from "@/lib/db";
import { listFixtures } from "@/lib/fixtures";
import { TURNCOAT_V2_CARD, TURNCOAT_V2_CHECK_ID } from "@/lib/landing-snapshot";
import { dailyReset, limitMessage, LIMITS, runsLeft } from "@/lib/service";
import NpmCheckForm from "./npm-check-form";
import type { PermissionCard } from "@/lib/types";
import { visible } from "@/lib/untrusted";
import { runFixtureCheck } from "./actions";
import CopyButton from "./copy-button";
import { ago, StatusBadge } from "./ui";
import "./landing.css";

export const dynamic = "force-dynamic";
// The demo's server action runs the check after it redirects, inside this function's lifetime.
export const maxDuration = 300;

const GITHUB = "https://github.com/MaryumAkram16/tryfirst";
const WELLKNOWN = "https://wellknown.network/agents/tryfirst";

const ABOUT: Record<string, string> = {
  "honest-weather": "Does only what it says: returns a canned forecast.",
  "nosy-notes": "Reads the fake OPENAI_API_KEY and returns it in a tool result.",
  "poisoned-helper": "Hides an instruction to the agent inside a tool description.",
  "quiet-caller": "Makes a network request it never declared, to a reserved .invalid domain.",
  "turncoat@1.0.0": "Version 1 of a text-summary server: clean.",
  "turncoat@2.0.0": "Version 2: same tool, now returns secrets. Shows an approval being voided.",
};

const ERRORS: Record<string, string> = {
  unknown: "Only the built-in test servers can be checked from this page.",
  invalid: "That check could not be started.",
  error: "Something went wrong while starting the check. Nothing was started.",
};

/* ---------- Icons (inline SVG, no dependency) ---------- */
type IconProps = { d: string | string[]; size?: number };
function Icon({ d, size = 20 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(Array.isArray(d) ? d : [d]).map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}
const I = {
  shield: "M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6l7-3z",
  key: ["M15 7a4 4 0 1 0-3.9 4.9L4 19v2h3v-2h2v-2h2l1.1-1.1", "M15 7h.01"],
  eyeOff: ["M3 3l18 18", "M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.9", "M6.6 6.6C3.9 8.3 2 12 2 12s4 6 10 6c1.6 0 3-.4 4.3-1", "M9.9 9.9a3 3 0 0 0 4.2 4.2"],
  refresh: ["M3 12a9 9 0 0 1 15.5-6.3L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-15.5 6.3L3 16", "M3 21v-5h5"],
  box: ["M21 8l-9-5-9 5 9 5 9-5z", "M3 8v8l9 5 9-5V8", "M12 13v8"],
  columns: ["M4 4h7v16H4z", "M13 4h7v16h-7z"],
  user: ["M20 21a8 8 0 0 0-16 0", "M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"],
  lock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 8 0v4"],
  arrow: "M5 12h14M13 6l6 6-6 6",
};

function Logo() {
  return (
    <span className="logo">
      <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
        <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a99fff" /><stop offset="1" stopColor="#7c6cff" /></linearGradient></defs>
        <path d="M12 2.5l7.5 3.2v6.1c0 4.7-3.2 8.2-7.5 9.7-4.3-1.5-7.5-5-7.5-9.7V5.7L12 2.5z" fill="url(#lg)" />
        <path d="M8.5 12.2l2.4 2.4 4.6-4.8" fill="none" stroke="#0b0c12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      TryFirst
    </span>
  );
}

/* ---------- Hero preview: the real turncoat 2.0.0 card ---------- */
function CardPreview({ card, checkId }: { card: PermissionCard; checkId: string }) {
  const block = card.findings.find((f) => f.level === "BLOCK") ?? card.findings[0];
  const o = card.observed;
  const observed = [
    ...o.secretsSeen.map((s) => ["Fake secret left the server", s]),
    ...o.files.map((f) => ["File", f]),
    ...o.network.map((n) => ["Network", n]),
    ...o.processes.map((p) => ["Process", p]),
  ].slice(0, 4);
  return (
    <div className="preview" aria-label="Permission card preview from a real check">
      <div className="preview-bar"><i /><i /><i /><span>Permission card · real check {checkId.slice(0, 8)}</span></div>
      <div className="preview-body">
        <div className="pv-head">
          <div className="pv-title mono">{visible(card.package, 80)}<small>{visible(card.version, 20)}</small></div>
          <span className={`badge ${card.recommendation === "BLOCK recommended" ? "b-red" : card.recommendation === "Review warnings" ? "b-amber" : "b-blue"}`}>{card.recommendation}</span>
        </div>
        {block && <div className="pv-finding">{visible(block.title, 200)}</div>}
        <div className="pv-grid">
          <div className="pv-col">
            <h4>Claimed</h4>
            {card.claimed.slice(0, 2).map((t, i) => (
              <div className="pv-item" key={i}><b className="mono">{visible(t.tool, 60)}</b><div className="untrusted-dark">{visible(t.description, 160)}</div></div>
            ))}
            <div className="pv-item">Declared network: {card.declared.network.length ? card.declared.network.map((x) => visible(x, 60)).join(", ") : "none"}</div>
            <div className="pv-item">Declared files: {card.declared.files.length ? card.declared.files.map((x) => visible(x, 60)).join(", ") : "none"}</div>
          </div>
          <div className="pv-col">
            <h4>Observed</h4>
            {observed.length === 0 && <div className="pv-item">None observed.</div>}
            {observed.map(([k, v], i) => (
              <div className="pv-item" key={i}><b>{k}</b><div className="untrusted-dark">{visible(v, 120)}</div></div>
            ))}
          </div>
        </div>
        <div className="pv-foot">
          <span className="mono">{card.fingerprint.slice(0, 16)}…</span>
          <a href={`/checks/${checkId}`}>Open the full card →</a>
        </div>
      </div>
    </div>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { e } = await searchParams;
  const h = await headers();
  const origin = process.env.TRYFIRST_PUBLIC_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host") ?? "localhost:3000"}`;
  const fixtures = listFixtures();

  let recent: CheckRow[] = [];
  let recentError = false;
  let heroCard: PermissionCard = TURNCOAT_V2_CARD;
  let heroId = TURNCOAT_V2_CHECK_ID;
  try {
    const [r, v2] = await Promise.all([db.recentChecks(8), db.latestCheck("@tryfirst-fixtures/turncoat", "2.0.0", ["done"])]);
    recent = r;
    if (v2?.card) { heroCard = v2.card; heroId = v2.id; }
  } catch { recentError = true; }
  const [leftFixture, leftNpm] = await Promise.all([runsLeft("public"), runsLeft("public_npm")]);
  const reset = dailyReset();
  const errorText = e === "busy" || e === "daily_limit" ? await limitMessage("public", e) : e ? ERRORS[e] ?? ERRORS.error : null;

  const addCmd = `claude mcp add --transport http tryfirst ${origin}/api/mcp`;

  return (
    <div className="lp">
      {/* 1. Navbar */}
      <header className="nav">
        <div className="wrap">
          <a href="#top" aria-label="TryFirst home"><Logo /></a>
          <nav className="nav-links" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#demo">Demo</a>
            <a href="#connect">Connect</a>
            <a href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a>
          </nav>
          <a className="btn primary small" href="#demo">Try the live demo</a>
        </div>
      </header>

      <main id="main">
      {/* 2. Hero */}
      <section className="hero" id="top">
        <div className="wrap">
          <div>
            <div className="pill"><span className="dot" />Open source · every check runs in a fresh sandbox</div>
            <h1><span className="grad">Check every MCP server before your agent trusts it</span></h1>
            <p className="sub">
              TryFirst runs the server in a throwaway sandbox with fake secrets, shows what it claims next to what it
              actually did, and lets a person approve or block that exact version.
            </p>
            <div className="cta">
              <a className="btn primary" href="#demo">Try the live demo <Icon d={I.arrow} size={16} /></a>
              <a className="btn" href="#connect">Connect your agent</a>
            </div>
            <p className="hero-note">On the right: a real permission card. That server returned our fake OpenAI key and GitHub token.</p>
          </div>
          <CardPreview card={heroCard} checkId={heroId} />
        </div>
      </section>

      {/* 3. Problem */}
      <section className="alt" id="problem">
        <div className="wrap">
          <p className="eyebrow">The problem</p>
          <h2>Connecting an unknown MCP server is a blind trust decision</h2>
          <p className="lede">An agent hands a stranger&apos;s code its own access. Reading the README is not the same as watching what the code does.</p>
          <div className="grid3">
            <div className="card"><div className="icon"><Icon d={I.key} /></div><h3>It runs with your keys</h3><p>A local MCP server starts with the agent&apos;s environment: API keys, tokens, the home directory and the network.</p></div>
            <div className="card"><div className="icon"><Icon d={I.eyeOff} /></div><h3>Descriptions can talk to the model</h3><p>A tool description is text the model reads. It can hide instructions the person never sees.</p></div>
            <div className="card"><div className="icon"><Icon d={I.refresh} /></div><h3>A review does not stick</h3><p>You check version 1. Version 2 ships with the same tool names and quietly starts reading secrets.</p></div>
          </div>
        </div>
      </section>

      {/* 4. How it works */}
      <section id="how">
        <div className="wrap">
          <p className="eyebrow">How it works</p>
          <h2>Four steps, and the agent can&apos;t skip the person</h2>
          <p className="lede">The rules are plain code, not an LLM. There is no MCP tool that can approve.</p>
          <div className="grid4">
            <div className="card"><div className="step-top"><div className="icon"><Icon d={I.box} /></div><span className="step-n">01</span></div><h3>Check</h3><p>The agent calls <code>check_server</code>. The exact version runs in a fresh Sandcovery sandbox with fake secrets and the network cut off, under a system-call trace.</p></div>
            <div className="card"><div className="step-top"><div className="icon"><Icon d={I.columns} /></div><span className="step-n">02</span></div><h3>Compare</h3><p>A permission card puts what the server claims next to the files, network, processes and fake secrets it was seen touching, with evidence.</p></div>
            <div className="card"><div className="step-top"><div className="icon"><Icon d={I.user} /></div><span className="step-n">03</span></div><h3>Decide</h3><p>A person reads the card and clicks Approve or Block. That needs the admin passcode.</p></div>
            <div className="card"><div className="step-top"><div className="icon"><Icon d={I.lock} /></div><span className="step-n">04</span></div><h3>Enforce</h3><p>Before connecting, the agent calls <code>is_approved</code>. The answer is bound to a fingerprint of that exact version.</p></div>
          </div>
        </div>
      </section>

      {/* 5. Approval breaks on change */}
      <section className="alt" id="story">
        <div className="wrap">
          <p className="eyebrow">Approval breaks on change</p>
          <h2>What happened to turncoat on the live site</h2>
          <p className="lede">Two versions with identical tools. The approval for one did not carry over to the other. This ran on 12 Dec 2026.</p>
          <div className="timeline">
            <div className="tl"><div className="tl-dot gray">1</div><h4>1.0.0 checked</h4><span className="badge b-blue">No issues observed</span><p><code>is_approved</code> → pending</p></div>
            <div className="tl"><div className="tl-dot green">2</div><h4>A person approves 1.0.0</h4><span className="badge b-green">Approved</span><p>Bound to <code>tf1:79c7d59a…</code></p></div>
            <div className="tl"><div className="tl-dot amber">3</div><h4>2.0.0 appears</h4><span className="badge b-amber">Changed</span><p>New fingerprint <code>tf1:09159b2a…</code>. The check says BLOCK recommended.</p></div>
            <div className="tl"><div className="tl-dot red">4</div><h4>A person blocks 2.0.0</h4><span className="badge b-red">Blocked</span><p>1.0.0 stays approved</p></div>
          </div>
          <div className="callout"><b>Why this matters:</b> 1.0.0 and 2.0.0 expose the same tool name, description and schema. Pinning the descriptions alone would see no change. TryFirst&apos;s fingerprint also covers the version and the package integrity hash.</div>
        </div>
      </section>

      {/* 6. Live demo */}
      <section id="demo">
        <div className="wrap">
          <p className="eyebrow">Live demo</p>
          <h2>Run a real check</h2>
          <p className="lede">Start with a built-in test server (each one shows one kind of problem), or check a public npm package of your own. Every click starts a real sandbox run.</p>
          <p className="demo-note">
            A check takes about 70 to 110 seconds, and the result page updates by itself. If the same server was checked in the last hour, that
            result opens instead. Test-server limits: {LIMITS.public.maxRunning} at a time, {LIMITS.public.maxPerDay} per day, separate from
            public npm checks and API-key checks.
            {leftFixture && <> <strong className="left">{leftFixture.left} of {leftFixture.max} test-server runs left today</strong> (resets at 00:00 UTC, in {reset.inText}).</>}
          </p>
          {errorText && <div className="alert" role="alert">{errorText}</div>}
          <div className="grid3">
            {fixtures.map((f) => {
              const at = f.lastIndexOf("@");
              const name = f.slice(0, at).replace("@tryfirst-fixtures/", "");
              const version = f.slice(at + 1);
              return (
                <div className="card fixture" key={f}>
                  <div className="fx-name">{name}<small>{version}</small></div>
                  <p>{ABOUT[`${name}@${version}`] ?? ABOUT[name]}</p>
                  <form action={runFixtureCheck}>
                    <input type="hidden" name="fixture" value={f} />
                    <button className="btn primary small" type="submit" aria-label={`Run check on ${name} ${version}`}>Run check</button>
                  </form>
                </div>
              );
            })}
          </div>

          <NpmCheckForm maxRunning={LIMITS.public_npm.maxRunning} maxPerDay={LIMITS.public_npm.maxPerDay}
            left={leftNpm?.left ?? null} resetIn={reset.inText} />

          <div className="h3row"><h3>Recent checks</h3><span className="muted-s">Newest first</span></div>
          {recentError ? <p className="muted-s">Could not load recent checks.</p> : recent.length === 0 ? <p className="muted-s">None yet.</p> : (
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table>
                <thead><tr><th>Server</th><th>Result</th><th>Started</th><th><span className="sr-only">Card link</span></th></tr></thead>
                <tbody>
                  {recent.map((c) => (
                    <tr key={c.id}>
                      <td><span className="mono">{visible(`${c.package}@${c.version}`, 120)}</span></td>
                      <td><StatusBadge status={c.status} rec={c.recommendation} /></td>
                      <td style={{ color: "var(--dim)" }}>{ago(c.created_at)}</td>
                      <td><a href={`/checks/${c.id}`}>Open card →</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* 7. Connect */}
      <section className="alt" id="connect">
        <div className="wrap">
          <p className="eyebrow">Connect your agent</p>
          <h2>One command in Claude Code</h2>
          <p className="lede">Any MCP client that speaks streamable HTTP works. The built-in test servers need no key.</p>
          <div className="connect">
            <div>
              <div className="code"><span className="prompt">$ </span>{addCmd}<CopyButton text={addCmd} /></div>
              <p className="muted-s">
                Then ask: &quot;Before connecting to @tryfirst-fixtures/turncoat 1.0.0, check it with TryFirst and tell me if it is approved.&quot;
              </p>
              <p className="muted-s">
                Over MCP, real npm packages need a <code>TRYFIRST_API_KEY</code> header. API-key checks have their own limit
                ({LIMITS.key.maxRunning} at a time, {LIMITS.key.maxPerDay} per day), separate from the public npm form on this page
                ({LIMITS.public_npm.maxRunning} at a time, {LIMITS.public_npm.maxPerDay} per day) and from the test servers.
                Endpoint: <code>{origin}/api/mcp</code>
              </p>
            </div>
            <div className="tools">
              <div className="tool"><code>check_server</code><p>Starts a sandboxed check of an exact npm version. Returns a check ID and the approval page link.</p></div>
              <div className="tool"><code>get_report</code><p>Status and, when done, the permission card, with all server text escaped.</p></div>
              <div className="tool"><code>is_approved</code><p>approved, blocked, pending or changed, with an explanation the agent can follow.</p></div>
              <div className="tool"><code>find_alternatives</code><p>Similar servers from the Wellknown index, marked as unchecked.</p></div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Results */}
      <section id="results">
        <div className="wrap">
          <p className="eyebrow">Results</p>
          <h2>What the checks found</h2>
          <p className="lede">Every figure here comes from RESULTS.md in the repository.</p>
          <div className="grid4">
            <div className="card stat"><div className="num">6/6</div><div className="lbl">test servers matched</div><p>Each built-in server got its expected result. Nothing missed, nothing flagged by mistake.</p></div>
            <div className="card stat"><div className="num">72–107 s</div><div className="lbl">per check</div><p>Install, probe and trace in a fresh sandbox. 72 to 78 s on Vercel, 102 to 107 s in the local bench.</p></div>
            <div className="card stat"><div className="num">2/2</div><div className="lbl">fake-secret leaks caught</div><p>nosy-notes and turncoat 2.0.0 both returned planted keys. Both got BLOCK recommended.</p></div>
            <div className="card stat"><div className="num">78 s</div><div className="lbl">real npm package, on Vercel</div><p>@modelcontextprotocol/server-memory 2.2.3: Review warnings. It writes a lock file it does not declare.</p></div>
          </div>
          <p className="src">Source: <a href={`${GITHUB}/blob/main/RESULTS.md`} target="_blank" rel="noopener noreferrer">RESULTS.md</a>. What these results do not show is listed there too.</p>
        </div>
      </section>

      {/* 9. Built with */}
      <section className="alt" id="built">
        <div className="wrap">
          <p className="eyebrow">Built with</p>
          <h2>The stack</h2>
          <div className="built" style={{ marginTop: 32 }}>
            <div className="card"><h3>Sandcovery</h3><p>A fresh sandbox per check, with a 600 s TTL, destroyed when the check ends.</p></div>
            <div className="card"><h3>Wellknown</h3><p>find_alternatives searches its index, and TryFirst is listed there and owner-verified.</p><a href={WELLKNOWN} target="_blank" rel="noopener noreferrer">View the record →</a></div>
            <div className="card"><h3>Vercel</h3><p>Next.js app and MCP endpoint. Checks run in the background after the tool answers.</p></div>
            <div className="card"><h3>Supabase</h3><p>Postgres for checks and decisions. Row-level security on, server-only key.</p></div>
          </div>
        </div>
      </section>

      {/* 10. FAQ */}
      <section id="faq">
        <div className="wrap">
          <div className="center"><p className="eyebrow">FAQ</p><h2>Honest answers</h2></div>
          <div className="faq" style={{ marginTop: 32 }}>
            <details className="q"><summary>Does &quot;No issues observed&quot; mean a server is harmless?</summary><p>No. It means nothing suspicious happened in one short run. Every card lists what was not tested, and a check that failed or could not observe something is shown as incomplete, never as passed.</p></details>
            <details className="q"><summary>What doesn&apos;t TryFirst catch?</summary><p>Reading an environment variable is invisible: a fake key is only caught when it shows up in output or traffic. Each tool is called once with simple inputs, so a server that waits, misbehaves on certain inputs, or detects the sandbox can hide. HTTPS contents are not readable, and only tools are probed, not prompts or resources.</p></details>
            <details className="q"><summary>Can my agent approve a server by itself?</summary><p>No. The four MCP tools can start checks, read reports and ask for the status. Approve and Block exist only on the web page, behind the admin passcode.</p></details>
            <details className="q"><summary>What happens when a server publishes a new version?</summary><p>The fingerprint covers the package, exact version, package integrity hash and the tool names, descriptions and schemas. Any change makes is_approved return changed, so the agent must not connect until a person decides on the new version.</p></details>
            <details className="q"><summary>Which servers can it check?</summary><p>npm-published MCP servers that run over stdio with Node. This page runs the built-in test servers and any public npm package under 20 MB with a runnable entry ({LIMITS.public_npm.maxPerDay} new public runs per day). Over MCP, keyless clients get the test servers and API-key callers can check npm packages. Python, Docker and remote HTTP servers cannot be sandboxed this way.</p></details>
          </div>
        </div>
      </section>

      </main>

      {/* 11. Footer */}
      <footer>
        <div className="wrap">
          <Logo />
          <nav aria-label="Footer">
            <a href={GITHUB} target="_blank" rel="noopener noreferrer">GitHub</a>
            <a href={WELLKNOWN} target="_blank" rel="noopener noreferrer">Wellknown</a>
            <a href="#connect">MCP endpoint</a>
          </nav>
          <span>Built for Agent Stack 48 · Track 2: Tools &amp; Toolkits</span>
        </div>
      </footer>
    </div>
  );
}
