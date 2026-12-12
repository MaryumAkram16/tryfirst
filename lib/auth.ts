// TRYFIRST_API_KEY check for check_server on real npm packages.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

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

// ADMIN_PASSCODE gate for the Approve/Block buttons on the web page.
// After the passcode is entered once, the browser gets an httpOnly cookie holding an HMAC derived
// from the passcode (never the passcode itself). Changing ADMIN_PASSCODE voids every cookie.
export const ADMIN_COOKIE = "tf_admin";
export const ADMIN_COOKIE_MAX_AGE = 8 * 3600;

function adminPasscode(): string | null {
  const p = process.env.ADMIN_PASSCODE;
  return p && p.length >= 8 ? p : null;
}

export function adminConfigured(): boolean {
  return adminPasscode() !== null;
}

function sameSecret(a: string, b: string): boolean {
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

export function passcodeMatches(presented: string): boolean {
  const p = adminPasscode();
  return p !== null && presented.length > 0 && sameSecret(presented, p);
}

export function adminToken(): string | null {
  const p = adminPasscode();
  return p ? createHmac("sha256", p).update("tryfirst-admin-v1").digest("hex") : null;
}

export function adminTokenValid(presented: string | undefined): boolean {
  const t = adminToken();
  return t !== null && !!presented && sameSecret(presented, t);
}
