// GET /api/receipts/<check id>: a signed receipt for one check. Public, like the card itself.
import { receiptFor } from "@/lib/service";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const origin = process.env.TRYFIRST_PUBLIC_URL ?? new URL(req.url).origin;
  const r = await receiptFor(id, origin).catch(() => null);
  if (!r) return Response.json({ error: "No check with that ID." }, { status: 404 });
  return new Response(JSON.stringify(r, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Content-Disposition": `inline; filename="tryfirst-receipt-${id}.json"` },
  });
}
