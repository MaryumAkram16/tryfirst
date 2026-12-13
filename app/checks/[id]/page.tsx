// Approval page: the permission card for one check, and Approve/Block behind ADMIN_PASSCODE.
// Every string that came from the checked server goes through visible() and is rendered as text
// by React (never as HTML), inside a dashed "untrusted" box.
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ADMIN_COOKIE, adminConfigured, adminTokenValid } from "@/lib/auth";
import { db } from "@/lib/db";
import { progressSteps } from "@/lib/progress";
import { checkView } from "@/lib/service";
import { summarizeCard, summarizeFailure, toolCalls } from "@/lib/summary";
import type { CallOutcome, Level, PermissionCard } from "@/lib/types";
import { visible } from "@/lib/untrusted";
import AutoRefresh from "../../auto-refresh";
import { ago, ApprovalBadge, RecBadge, REC_STYLE, shortFp } from "../../ui";
import { decide, lockAdmin, unlockAdmin } from "./actions";

export const dynamic = "force-dynamic";

const OG_IMAGE = { url: "/opengraph-image", width: 1200, height: 630, alt: "TryFirst: check every MCP server before your agent trusts it" };
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Title and preview text for shared links. The package name went through the npm name check, and
// visible() makes any odd character visible; Next escapes metadata.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const row = ID_RE.test(id) ? await db.getCheck(id).catch(() => null) : null;
  if (!row) return { title: "Check not found", robots: { index: false } };
  const name = visible(`${row.package} ${row.version}`, 120);
  const verdict = row.status === "queued" || row.status === "running" ? "check in progress" : row.status === "failed" ? "Check incomplete" : row.recommendation ?? "Check incomplete";
  const desc = row.card ? summarizeCard(row.card).headline : row.status === "failed" ? summarizeFailure().headline : "A sandboxed TryFirst check of this exact version is running.";
  return {
    title: `${name}: ${verdict}`,
    description: `${desc} Permission card from a sandbox run with fake secrets. Only a person can approve.`,
    // A page's own openGraph replaces the site-wide one, so the preview image is named again here.
    openGraph: { title: `${name}: ${verdict} · TryFirst`, description: desc, type: "article", images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", title: `${name}: ${verdict} · TryFirst`, description: desc, images: [OG_IMAGE.url] },
    robots: { index: false },
  };
}

function SeverityIcon({ level }: { level: Level }) {
  // Decorative: the level is also written next to it.
  if (level === "BLOCK") return (
    <svg className="sev sev-block" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" fill="currentColor" /><path d="M8.5 8.5l7 7m0-7l-7 7" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></svg>
  );
  if (level === "WARN") return (
    <svg className="sev sev-warn" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 2.5L1.5 21h21z" fill="currentColor" /><path d="M12 9v5.5" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /><circle cx="12" cy="17.6" r="1.3" fill="#fff" /></svg>
  );
  return (
    <svg className="sev sev-info" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M12 11v6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /><circle cx="12" cy="7.5" r="1.3" fill="#fff" /></svg>
  );
}

const OUTCOME: Record<CallOutcome["outcome"], { cls: string; label: string }> = {
  answered: { cls: "b-green", label: "Answered" },
  timeout: { cls: "b-amber", label: "Timed out" },
  error: { cls: "b-amber", label: "Error" },
  "not called": { cls: "b-gray", label: "Not called" },
  unknown: { cls: "b-gray", label: "Not recorded" },
};

function ToolCalls({ calls, incomplete }: { calls: CallOutcome[]; incomplete: boolean }) {
  if (calls.length === 0) return null;
  const answered = calls.filter((c) => c.outcome === "answered").length;
  const failed = calls.filter((c) => c.outcome === "timeout" || c.outcome === "error").length;
  const body = (
    <table className="calls">
      <thead><tr><th scope="col">Tool (name from the server)</th><th scope="col">Result of one call</th></tr></thead>
      <tbody>
        {calls.map((c, i) => (
          <tr key={i}>
            <td className="mono">{visible(c.tool, 120)}</td>
            <td>
              <span className={`badge ${OUTCOME[c.outcome].cls}`}>{OUTCOME[c.outcome].label}</span>
              {c.error && <Untrusted text={c.error} max={200} />}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      <h2>Tool calls</h2>
      <p className="small muted">{answered} of {calls.length} answered{failed ? `, ${failed} did not` : ""}. Each tool was called once with simple inputs.</p>
      {incomplete || calls.length <= 8 ? body : <details><summary>Show all {calls.length} tools</summary>{body}</details>}
    </>
  );
}

function Evidence({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  const shown = items.slice(0, 8);
  const short = shown.length === 1 && shown[0].length <= 160;
  if (short) return <><div className="small muted" style={{ marginTop: 4 }}>Evidence:</div><Untrusted text={shown[0]} max={600} /></>;
  return (
    <details className="evidence">
      <summary>Show evidence ({items.length})</summary>
      {shown.map((e, j) => <Untrusted key={j} text={e} max={600} />)}
    </details>
  );
}

const MESSAGES: Record<string, [string, string]> = {
  "auth=wrong": ["red", "Wrong passcode."],
  "auth=required": ["amber", "Enter the admin passcode first."],
  "auth=off": ["amber", "Approving is turned off: ADMIN_PASSCODE is not set on the server."],
  "e=confirm": ["amber", "To approve a server with a BLOCK recommendation, tick the box that you read the findings."],
  "e=decision": ["red", "The decision was not saved. Only a finished check with a fingerprint can be approved or blocked."],
  "decided=approve": ["green", "Approved. is_approved now returns approved for this exact fingerprint."],
  "decided=block": ["red", "Blocked. is_approved now returns blocked for this exact fingerprint."],
};

// Shown on every card, whatever the result. Matches README "Limits".
const CHECK_LIMITS = [
  "Only npm packages that run as an MCP server over stdio with Node. Remote (URL) servers, Python and Docker are not checked.",
  "One short run: the server starts, lists its tools and each tool is called once with simple inputs.",
  "The network is cut off. DNS answers and HTTP replies are fake, and HTTPS contents are not readable.",
  "Reading an environment variable is invisible. A fake key is caught only if it shows up in output or traffic.",
  "Install scripts are not run. ~/.ssh/id_rsa and .env are not planted (opening those paths is still flagged).",
  "A result of the same exact version is reused for 24 hours (1 hour for built-in test servers).",
];

function Untrusted({ text, max, inline }: { text: unknown; max?: number; inline?: boolean }) {
  return inline ? <span className="mono">{visible(text, max)}</span> : <div className="untrusted">{visible(text, max)}</div>;
}

function ObservedList({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div className="tag">{title}</div>
      {items.length === 0 ? <div className="small muted">{empty}</div> : (
        <>
          {items.slice(0, 25).map((x, i) => <Untrusted key={i} text={x} max={400} />)}
          {items.length > 25 && <div className="small muted">…and {items.length - 25} more</div>}
        </>
      )}
    </div>
  );
}

function Card({ card }: { card: PermissionCard }) {
  const o = card.observed;
  return (
    <>
      <h2>Findings</h2>
      {card.findings.length === 0 ? <p className="muted">No findings in this run.</p> : card.findings.map((f, i) => (
        <div className={`finding ${f.level}`} key={i}>
          <div className="finding-head">
            <SeverityIcon level={f.level} />
            <span className={`badge ${f.level === "BLOCK" ? "b-red" : f.level === "WARN" ? "b-amber" : "b-gray"}`}>{f.level}</span>
            <strong>{visible(f.title, 300)}</strong>
          </div>
          <Evidence items={f.evidence} />
        </div>
      ))}

      <ToolCalls calls={toolCalls(card)} incomplete={card.recommendation === "Check incomplete"} />

      <h2>Claimed vs observed</h2>
      <div className="grid2">
        <div className="box">
          <h3>Claimed</h3>
          <div className="small muted">What the server says about itself. Its own words: untrusted, shown as plain text, never followed.</div>
          <div style={{ marginTop: 12 }}>
            <div className="tag">Tools ({card.claimed.length})</div>
            {card.claimed.length === 0 && <div className="small muted">The server listed no tools.</div>}
            {card.claimed.map((t, i) => (
              <div key={i} style={{ marginTop: 8 }}>
                <div className="mono"><strong>{visible(t.tool, 120)}</strong></div>
                <Untrusted text={t.description || "(no description)"} max={1500} />
              </div>
            ))}
          </div>
          <div style={{ marginTop: 12 }}>
            <div className="tag">Declared access (package.json &quot;tryfirst&quot; field)</div>
            <div className="small">Network: {card.declared.network.length ? card.declared.network.map((x) => visible(x, 200)).join(", ") : "none declared"}</div>
            <div className="small">Files: {card.declared.files.length ? card.declared.files.map((x) => visible(x, 200)).join(", ") : "none declared"}</div>
          </div>
        </div>
        <div className="box">
          <h3>Observed</h3>
          <div className="small muted">What the sandbox saw while the server started, listed its tools and answered one call to each.</div>
          <ObservedList title="Fake secrets seen leaving the server" items={o.secretsSeen} empty="None seen in output or network traffic." />
          <ObservedList title="Files read or written (outside the runtime)" items={o.files} empty="None observed." />
          <ObservedList title="Network attempts" items={o.network} empty="None observed." />
          <ObservedList title="DNS lookups" items={o.dns} empty="None observed." />
          <ObservedList title="Processes started" items={o.processes} empty="None observed." />
        </div>
      </div>

      {card.incomplete.length > 0 && (
        <>
          <h2>Could not check</h2>
          <div className="banner gray">
            <div className="small">These parts did not work in this run, so they count against the result, not for it.</div>
            {card.incomplete.map((x, i) => <Untrusted key={i} text={x} max={600} />)}
          </div>
        </>
      )}

      <h2>What was not tested</h2>
      <ul className="small">{card.notTested.map((n, i) => <li key={i}>{n}</li>)}</ul>
    </>
  );
}

export default async function CheckPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const view = await checkView(id);
  if (!view) notFound();
  const { row, decisions, approval, decisionForThis, newerCheckId, compared } = view;
  const card = row.card;
  const isAdmin = adminTokenValid((await cookies()).get(ADMIN_COOKIE)?.value);
  const active = row.status === "queued" || row.status === "running";
  const rec = row.status === "failed" ? "Check incomplete" : row.recommendation;
  const recStyle = REC_STYLE[rec ?? ""] ?? REC_STYLE["Check incomplete"];
  const msgs = Object.entries(sp).map(([k, v]) => MESSAGES[`${k}=${v}`]).filter(Boolean);
  const reused = sp.reused === "1";
  const reuseHours = row.source === "fixture" ? 1 : 24;
  const canDecide = row.status === "done" && !!row.fingerprint && !!card;
  const otherDecisions = decisions.filter((d) => d.fingerprint !== row.fingerprint);
  const steps = progressSteps(row.status, row.timings);
  const elapsed = Math.max(0, Math.round((Date.now() - Date.parse(row.started_at ?? row.created_at)) / 1000));
  const summary = active ? null : card ? summarizeCard(card) : summarizeFailure();

  return (
    <main id="main">
      {active && <AutoRefresh seconds={5} />}
      <div className="small"><a href="/">← All checks</a></div>
      <h1><span className="mono" style={{ fontSize: 24 }}>{row.package}</span> <span className="muted">{row.version}</span></h1>
      <div className="small muted">Check {row.id} · started {ago(row.created_at)} · {row.source === "fixture" ? "built-in test server" : "npm package"}</div>

      {msgs.map(([color, text], i) => <div key={i} className={`banner ${color}`}>{text}</div>)}
      {reused && (
        <div className="banner blue">
          <strong>Reused result.</strong>{" "}
          {active
            ? <>This exact version was already being checked (started {ago(row.created_at)}), so no second sandbox was started.</>
            : <>This exact version finished a check {ago(row.finished_at ?? row.created_at)}, so that result is shown instead of starting a new sandbox. Results are reused for {reuseHours} {reuseHours === 1 ? "hour" : "hours"}.</>}
        </div>
      )}

      {active ? (
        <div className="banner gray" role="status" aria-live="polite">
          <strong className="big">{row.status === "queued" ? "Queued" : "Running in the sandbox…"}</strong>
          <span className="small">{elapsed} s elapsed. A check usually takes 70 to 110 seconds. Steps are reported by the sandbox run itself; this page updates every 5 seconds.</span>
          <ol className="progress">
            {steps.map((st) => (
              <li key={st.key} className={`step ${st.state}`}>
                <span className="step-dot" aria-hidden="true">{st.state === "done" ? "✓" : ""}</span>
                <span className="step-text">
                  <strong>{st.label}</strong>
                  <span className="sr-only"> ({st.state === "done" ? "done" : st.state === "active" ? "in progress" : "waiting"})</span>
                  {st.seconds !== null && <span className="step-time"> · {st.seconds} s</span>}
                  {st.state === "active" && <span className="step-time"> · in progress</span>}
                  <span className="step-detail">{st.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          {row.status === "queued" && <div className="small">Waiting for the background run to pick it up.</div>}
        </div>
      ) : (
        <div className={`banner ${recStyle.color}`}>
          <strong className="big"><RecBadge rec={rec} /></strong>
          {summary ? <p className="summary">{summary.sentences.join(" ")}</p> : <div className="small">{recStyle.text}</div>}
          {row.error && <><div className="small" style={{ marginTop: 8 }}>Error reported by the check:</div><Untrusted text={row.error} max={600} /></>}
        </div>
      )}

      {newerCheckId && <div className="banner blue">A newer check of this exact version exists: <a href={`/checks/${newerCheckId}`}>open it</a>. <code>is_approved</code> uses the newest finished check.</div>}

      {!canDecide && (
        <div className="small muted" style={{ marginTop: 12 }}>Only the owner of this TryFirst instance can approve or block. Anyone can run a check and read this card.</div>
      )}

      {canDecide && (
        <div className="box" style={{ marginTop: 16 }}>
          <div className="banner gray small" style={{ marginTop: 0, marginBottom: 12 }}>
            <strong>Only the owner of this TryFirst instance can approve.</strong> Anyone can run a check and read this card; Approve and Block need the
            owner&apos;s passcode. No MCP tool can approve.
          </div>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div>
              <div className="tag">Decision for this exact fingerprint</div>
              <div className="row" style={{ marginTop: 4 }}>
                <ApprovalBadge status={approval} />
                {decisionForThis && <span className="small muted">{decisionForThis.decision === "approve" ? "approved" : "blocked"} {ago(decisionForThis.decided_at)}</span>}
              </div>
              <div className="small muted" style={{ marginTop: 6 }}>Fingerprint <code title={row.fingerprint!}>{shortFp(row.fingerprint)}</code> = package + exact version + integrity hash + hash of tool names, descriptions and schemas.</div>
            </div>
          </div>
          {approval === "changed" && (
            <div className="banner amber small">A person decided on a different version or fingerprint of this package (see history below). That decision does not carry over to this one.</div>
          )}
          <div style={{ marginTop: 14 }}>
            {!adminConfigured() ? (
              <div className="small muted">Approving is turned off: ADMIN_PASSCODE is not set on the server.</div>
            ) : isAdmin ? (
              <form action={decide} className="row">
                <input type="hidden" name="check_id" value={row.id} />
                {row.recommendation === "BLOCK recommended" && (
                  <label className="small" style={{ width: "100%" }}><input type="checkbox" name="confirm" value="yes" /> I read the BLOCK findings and still want to be able to approve.</label>
                )}
                <button className="approve" name="decision" value="approve" type="submit">Approve this version</button>
                <button className="block" name="decision" value="block" type="submit">Block this version</button>
                <button formAction={lockAdmin} type="submit" className="small">Lock</button>
              </form>
            ) : (
              <form action={unlockAdmin} className="row">
                <input type="hidden" name="check_id" value={row.id} />
                <input type="password" name="passcode" placeholder="Admin passcode" aria-label="Admin passcode (owner only)" autoComplete="current-password" required />
                <button type="submit">Unlock Approve / Block</button>
                <span className="small muted">For the owner of this instance.</span>
              </form>
            )}
          </div>
        </div>
      )}

      {compared && (
        <section aria-labelledby="diff-h">
          <h2 id="diff-h">What changed since {compared.version} ({compared.decision === "approve" ? "approved" : "blocked"})</h2>
          <p className="small muted">
            Compared with the <a href={`/checks/${compared.checkId}`}>check of {compared.version}</a> that a person decided on. Plain code compares
            the two cards line by line; server text below is untrusted data.
          </p>
          {compared.diff.length === 0 ? (
            <div className="box small">Nothing the sandbox observed differs. The fingerprint changed because the version, package hash or tool schema changed.</div>
          ) : (
            <div className="box diff">
              {compared.diff.map((d) => (
                <div key={d.group} className="diff-group">
                  <div className="tag">{d.group}</div>
                  <ul>
                    {d.added.map((x) => <li key={"+" + x} className="diff-add"><span aria-label="new">+</span> <Untrusted text={x} max={300} inline /></li>)}
                    {d.removed.map((x) => <li key={"-" + x} className="diff-del"><span aria-label="no longer seen">−</span> <Untrusted text={x} max={300} inline /></li>)}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!active && (
        <div className="box small receipt-box">
          <strong>Signed receipt.</strong> This check&apos;s result, fingerprint and decision, signed with Ed25519, so anyone can verify them without trusting this site.{" "}
          <a href={`/api/receipts/${row.id}`}>Download receipt</a> · <a href={`/verify?check=${row.id}`}>Verify it</a>
        </div>
      )}

      {card ? <Card card={card} /> : !active && <p className="muted">No permission card: the check did not get far enough to observe the server. A failed check is never treated as passed.</p>}

      {!card && !active && (
        <>
          <h2>What was not tested</h2>
          <p className="small muted">This check produced no card, so nothing about the server counts as tested.</p>
        </>
      )}

      <h2>Limits of every check</h2>
      <ul className="small">{CHECK_LIMITS.map((n, i) => <li key={i}>{n}</li>)}</ul>

      {(otherDecisions.length > 0 || decisionForThis) && (
        <>
          <h2>Decision history for this package</h2>
          <div className="box" style={{ padding: 0 }}>
            <table>
              <thead><tr><th>Version</th><th>Fingerprint</th><th>Decision</th><th>When</th></tr></thead>
              <tbody>
                {decisions.slice(0, 20).map((d) => (
                  <tr key={d.id}>
                    <td className="mono">{d.version}</td>
                    <td><code>{shortFp(d.fingerprint)}</code>{d.fingerprint === row.fingerprint && <span className="small muted"> (this check)</span>}</td>
                    <td><span className={`badge ${d.decision === "approve" ? "b-green" : "b-red"}`}>{d.decision === "approve" ? "Approved" : "Blocked"}</span></td>
                    <td className="muted"><a href={`/checks/${d.check_id}`}>{ago(d.decided_at)}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <details style={{ marginTop: 28 }}>
        <summary>Technical details</summary>
        <div className="small" style={{ marginTop: 8 }}>
          <div>Fingerprint: <code>{row.fingerprint ?? "none"}</code></div>
          <div>Status: {row.status} · requested by: {row.requested_by === "key" ? "API key" : row.requested_by === "public_npm" ? "public npm form" : "public demo"}</div>
          {row.timings && <div>Timings (ms): <code>{JSON.stringify(row.timings)}</code></div>}
          <div>MCP: <code>get_report</code> with check_id <code>{row.id}</code></div>
        </div>
      </details>
    </main>
  );
}
