// Verify a TryFirst receipt offline: npx tsx scripts/verify-receipt.ts <receipt.json|check-url> [key-url|base64url-key]
import { readFileSync } from "node:fs";
import { verifyReceipt } from "../lib/receipt";

async function load(src: string): Promise<string> {
  return /^https?:\/\//.test(src) ? (await fetch(src)).text() : readFileSync(src, "utf8");
}

const [src, keySrc] = process.argv.slice(2);
if (!src) { console.error("usage: verify-receipt.ts <receipt.json|url> [key-url|key]"); process.exit(2); }
const signed = JSON.parse(await load(src));
let key: string = signed.public_key;
if (keySrc) key = /^https?:\/\//.test(keySrc) ? JSON.parse(await load(keySrc)).public_key : keySrc;
else console.log("No key given: using the key inside the receipt. Pass the published key URL to check who signed it.");
const ok = verifyReceipt(signed, key);
const r = signed.receipt ?? {};
console.log(ok ? "VALID signature" : "INVALID signature");
console.log(`${r.package} ${r.version}  fingerprint ${r.fingerprint}`);
console.log(`result: ${r.recommendation}  decision: ${r.decision ? `${r.decision.decision} at ${r.decision.decided_at}` : "none"}  issued: ${r.issued_at}`);
process.exit(ok ? 0 : 1);
