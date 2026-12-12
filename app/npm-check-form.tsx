"use client";
// "Check your own MCP server": package name + exact version. The latest version on npm is
// offered as a suggestion; the server validates everything again before a sandbox starts.
import { useActionState, useRef, useState } from "react";
import { runNpmCheck, suggestLatest, type NpmFormState } from "./actions";

function Submit({ pending }: { pending: boolean }) {
  return <button className="btn primary" type="submit" disabled={pending}>{pending ? "Checking npm…" : "Check this version"}</button>;
}

export default function NpmCheckForm({ maxPerDay, maxRunning, left, resetIn }: { maxPerDay: number; maxRunning: number; left: number | null; resetIn: string }) {
  const [state, action, pending] = useActionState<NpmFormState, FormData>(runNpmCheck, {});
  const [name, setName] = useState("");
  const [version, setVersion] = useState("");
  const [latest, setLatest] = useState<{ for: string; v: string | null } | null>(null);
  const asked = useRef("");

  async function lookup() {
    const n = name.trim();
    if (!n || n === asked.current || n.includes("://")) return;
    asked.current = n;
    const v = await suggestLatest(n);
    if (asked.current === n) setLatest({ for: n, v });
  }

  const suggestion = (latest && latest.for === name.trim() ? latest.v : null) ?? state.latest ?? null;

  return (
    <div className="own" id="own">
      <div className="own-head">
        <h3>Check your own MCP server</h3>
        <span className="badge b-blue">Public npm packages</span>
        {left !== null && <span className="own-left">{left} of {maxPerDay} runs left today · resets in {resetIn}</span>}
      </div>
      <p className="muted-s">
        Any public npm package that runs as an MCP server over stdio. Give the exact version: the result and any approval are
        bound to it. Remote MCP servers (URLs) cannot be checked: they run on someone else&apos;s machine, so there is nothing
        to sandbox and no way to plant fake secrets.
      </p>
      <form action={action} className="own-form">
        <label>
          <span>Package</span>
          <input name="package" required placeholder="@modelcontextprotocol/server-memory" autoComplete="off" spellCheck={false}
            value={name} onChange={(e) => setName(e.target.value)} onBlur={lookup} maxLength={260} />
        </label>
        <label className="own-ver">
          <span>Exact version</span>
          <input name="version" placeholder={suggestion ?? "1.2.3"} autoComplete="off" spellCheck={false}
            value={version} onChange={(e) => setVersion(e.target.value)} maxLength={80} />
        </label>
        <Submit pending={pending} />
      </form>
      {suggestion && version.trim() !== suggestion && (
        <div className="own-suggest" aria-live="polite">
          Latest on npm: <code>{suggestion}</code>{" "}
          <button type="button" className="linkish" onClick={() => setVersion(suggestion)}>Use {suggestion}</button>
        </div>
      )}
      <div aria-live="polite">{state.error && <div className="alert" role="alert">{state.error}</div>}</div>
      <ul className="own-rules">
        <li>Must exist on npm, as an exact version, under 20 MB unpacked, with a <code>bin</code> or <code>main</code> entry, and look like an MCP server: a dependency in the <code>@modelcontextprotocol</code> scope, or &quot;mcp&quot; in its name or keywords.</li>
        <li>{maxRunning} public npm check at a time, {maxPerDay} new runs per day (UTC), separate from the test servers above.</li>
        <li>If the same version finished a check in the last 24 hours, that result opens instead of a new run.</li>
        <li>Anyone can run a check and read the card. Only the owner of this TryFirst instance can approve or block.</li>
      </ul>
    </div>
  );
}
