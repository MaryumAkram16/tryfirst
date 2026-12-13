import type { Metadata } from "next";
import Verifier from "./verifier";

export const metadata: Metadata = { title: "Verify a receipt · TryFirst" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const check = sp.check && /^[0-9a-f-]{36}$/i.test(sp.check) ? sp.check : null;
  return (
    <main id="main">
      <div className="small"><a href="/">← All checks</a></div>
      <h1>Verify a signed receipt</h1>
      <p className="muted">
        Every check has a receipt: the package, exact version, fingerprint, result, findings, what was not tested, and the
        person&apos;s decision. It is signed with Ed25519. This page checks the signature in your browser against the
        published public key, so you do not have to trust this server&apos;s database or pages. Change one character (for example
        <code> block</code> to <code>approve</code>) and the check fails.
      </p>
      <Verifier initialCheck={check} />
      <h2>Verify offline</h2>
      <pre className="small" style={{ whiteSpace: "pre-wrap" }}>npx tsx scripts/verify-receipt.ts receipt.json https://tryfirst-beryl.vercel.app/api/receipt-key</pre>
      <p className="small muted">
        A receipt proves what this instance recorded and when. It does not prove the server is harmless: read the findings and
        the list of what was not tested.
      </p>
    </main>
  );
}
