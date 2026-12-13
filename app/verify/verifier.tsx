"use client";
// Verifies a TryFirst receipt in the browser with WebCrypto (Ed25519). Nothing is sent anywhere
// except the two GETs for the receipt and the published public key.
import { useEffect, useState } from "react";

function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
}

function fromB64u(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

type Result = { ok: boolean; keyMatches: boolean | null; error?: string; receipt?: Record<string, unknown> };

async function check(text: string, siteKey: string | null): Promise<Result> {
  let parsed: { receipt?: Record<string, unknown>; signature?: string; public_key?: string };
  try { parsed = JSON.parse(text); } catch { return { ok: false, keyMatches: null, error: "This is not valid JSON." }; }
  if (!parsed.receipt || typeof parsed.signature !== "string") return { ok: false, keyMatches: null, error: "Expected an object with receipt and signature." };
  const keyText = siteKey ?? parsed.public_key;
  if (!keyText) return { ok: false, keyMatches: null, error: "No public key to check against." };
  try {
    const key = await crypto.subtle.importKey("raw", fromB64u(keyText), { name: "Ed25519" }, false, ["verify"]);
    const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, fromB64u(parsed.signature), new TextEncoder().encode(canonicalJson(parsed.receipt)));
    return { ok, keyMatches: siteKey && parsed.public_key ? siteKey === parsed.public_key : null, receipt: parsed.receipt };
  } catch (e) {
    return { ok: false, keyMatches: null, error: `This browser could not verify Ed25519 (${(e as Error).name}). Use scripts/verify-receipt.ts instead.` };
  }
}

export default function Verifier({ initialCheck }: { initialCheck: string | null }) {
  const [text, setText] = useState("");
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    fetch("/api/receipt-key").then((r) => r.json()).then((k) => setSiteKey(k.public_key ?? null)).catch(() => {});
    if (initialCheck) fetch(`/api/receipts/${encodeURIComponent(initialCheck)}`).then((r) => r.text()).then(setText).catch(() => {});
  }, [initialCheck]);

  const r = result?.receipt;
  const dec = r?.decision as { decision?: string; decided_at?: string } | null | undefined;
  return (
    <div>
      <label htmlFor="receipt" className="tag">Receipt JSON</label>
      <textarea id="receipt" value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} rows={14} spellCheck={false}
        style={{ width: "100%", fontFamily: "ui-monospace, Menlo, monospace", fontSize: 13, marginTop: 6 }} />
      <div className="row" style={{ marginTop: 10 }}>
        <button type="button" onClick={async () => setResult(await check(text, siteKey))} disabled={!text}>Verify signature</button>
        <span className="small muted">Public key: {siteKey ? <code>{siteKey.slice(0, 16)}…</code> : "loading…"} from <a href="/api/receipt-key">/api/receipt-key</a></span>
      </div>
      <div aria-live="polite">
        {result && (result.ok ? (
          <div className="banner green">
            <strong>Signature valid.</strong> This receipt was signed by this TryFirst instance and has not been changed since.
            {result.keyMatches === false && <> The key inside the receipt differs from the published key; the published key was used.</>}
            {r && (
              <ul className="small" style={{ marginTop: 8 }}>
                <li><span className="mono">{String(r.package)}</span> {String(r.version)}</li>
                <li>Fingerprint <code>{String(r.fingerprint)}</code></li>
                <li>Check result: {String(r.recommendation)}</li>
                <li>Person&apos;s decision: {dec ? `${dec.decision === "approve" ? "Approved" : "Blocked"} at ${dec.decided_at}` : "none yet"}</li>
                <li>Issued {String(r.issued_at)}</li>
              </ul>
            )}
          </div>
        ) : (
          <div className="banner red"><strong>Not valid.</strong> {result.error ?? "The signature does not match: the receipt was changed or was not signed by this instance."}</div>
        ))}
      </div>
    </div>
  );
}
