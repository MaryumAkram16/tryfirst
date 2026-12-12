// TRYFIRST_API_KEY check for check_server on real npm packages.
import { createHash, timingSafeEqual } from "node:crypto";

// Accepted headers: "TRYFIRST_API_KEY" (as asked; header names are case-insensitive), and two
// spellings without underscores, because some proxies drop headers that contain "_".
export function presentedKey(req: Request | undefined): string | null {
  if (!req) return null;
  const h = req.headers;
  const v = h.get("tryfirst_api_key") ?? h.get("x-tryfirst-api-key") ?? h.get("tryfirst-api-key");
  if (v) return v.trim();
  const auth = h.get("authorization");
  return auth?.startsWith("Bearer ") ? auth.slice(7).trim() : null;
}

export function keyIsValid(presented: string | null): boolean {
  const expected = process.env.TRYFIRST_API_KEY;
  if (!expected || expected.length < 16 || !presented) return false;
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
