// GET /api/receipt-key: the public key that signs TryFirst receipts (Ed25519, raw, base64url).
import { publicKeyInfo } from "@/lib/receipt";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ ...publicKeyInfo(), signs: "canonical JSON of the receipt object (keys sorted, no spaces)" }, { headers: { "Cache-Control": "public, max-age=300" } });
}
