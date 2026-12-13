// Signed receipts. A receipt is a small JSON record of one check (and the person's decision on
// it, if any), signed with Ed25519. Anyone can verify it with the public key at /api/receipt-key,
// in the browser at /verify or offline with scripts/verify-receipt.ts. Plain code, no LLM.
//
// The signing key is TRYFIRST_SIGNING_KEY (32-byte seed, base64) if set. Otherwise it is derived
// with HKDF from SUPABASE_SERVICE_ROLE_KEY, so no new secret is needed. The private key never
// leaves the server and is never logged.
import { createHash, createPrivateKey, createPublicKey, hkdfSync, sign, verify, type KeyObject } from "node:crypto";
import { canonicalJson } from "./fingerprint";
import type { PermissionCard } from "./types";

export interface Receipt {
  v: 1;
  type: "tryfirst.check-receipt";
  issuer: string;
  key_id: string;
  check_id: string;
  package: string;
  version: string;
  fingerprint: string | null;
  check_status: string;
  recommendation: string | null;
  card_sha256: string | null;
  findings: { level: string; rule: string; title: string }[];
  // The tools the checked version served: name and sha256 of its description (used by the guard).
  tools: { name: string; description_sha256: string }[];
  not_tested: string[];
  decision: { decision: "approve" | "block"; decided_at: string } | null;
  issued_at: string;
}

export interface SignedReceipt { receipt: Receipt; signature: string; public_key: string; alg: "Ed25519" }

const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");
const b64u = (b: Buffer) => b.toString("base64url");
const sha256hex = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

let cached: { priv: KeyObject; pubRaw: Buffer } | null = null;

export function seedFrom(env: NodeJS.ProcessEnv = process.env): Buffer {
  if (env.TRYFIRST_SIGNING_KEY) {
    const s = Buffer.from(env.TRYFIRST_SIGNING_KEY, "base64");
    if (s.length !== 32) throw new Error("TRYFIRST_SIGNING_KEY must be 32 bytes, base64");
    return s;
  }
  const base = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) throw new Error("No signing key: set TRYFIRST_SIGNING_KEY or SUPABASE_SERVICE_ROLE_KEY");
  return Buffer.from(hkdfSync("sha256", base, "tryfirst", "tryfirst-receipt-signing-v1", 32));
}

export function keysFromSeed(seed: Buffer) {
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, seed]), format: "der", type: "pkcs8" });
  const spki = createPublicKey(priv).export({ format: "der", type: "spki" }) as Buffer;
  return { priv, pubRaw: spki.subarray(spki.length - 32) };
}

function keys() {
  if (!cached) cached = keysFromSeed(seedFrom());
  return cached;
}

export const keyId = (pubRaw: Buffer) => sha256hex(pubRaw).slice(0, 16);

export function publicKeyInfo() {
  const { pubRaw } = keys();
  return { alg: "Ed25519" as const, public_key: b64u(pubRaw), key_id: keyId(pubRaw) };
}

export const cardHash = (card: PermissionCard | null) => (card ? sha256hex(canonicalJson(card)) : null);

export function buildReceipt(args: {
  issuer: string; checkId: string; pkg: string; version: string; fingerprint: string | null; status: string;
  recommendation: string | null; card: PermissionCard | null; decision: Receipt["decision"]; now?: Date; pubRaw: Buffer;
}): Receipt {
  return {
    v: 1,
    type: "tryfirst.check-receipt",
    issuer: args.issuer,
    key_id: keyId(args.pubRaw),
    check_id: args.checkId,
    package: args.pkg,
    version: args.version,
    fingerprint: args.fingerprint,
    check_status: args.status,
    recommendation: args.recommendation,
    card_sha256: cardHash(args.card),
    findings: (args.card?.findings ?? []).map((f) => ({ level: f.level, rule: f.rule, title: f.title })),
    tools: (args.card?.claimed ?? []).map((t) => ({ name: t.tool, description_sha256: sha256hex(t.description ?? "") })),
    not_tested: args.card?.notTested ?? [],
    decision: args.decision,
    issued_at: (args.now ?? new Date()).toISOString(),
  };
}

export function signWith(priv: KeyObject, pubRaw: Buffer, receipt: Receipt): SignedReceipt {
  const sig = sign(null, Buffer.from(canonicalJson(receipt)), priv);
  return { receipt, signature: b64u(sig), public_key: b64u(pubRaw), alg: "Ed25519" };
}

export function signReceipt(args: Omit<Parameters<typeof buildReceipt>[0], "pubRaw">): SignedReceipt {
  const { priv, pubRaw } = keys();
  return signWith(priv, pubRaw, buildReceipt({ ...args, pubRaw }));
}

// Verifies a signed receipt against a public key (base64url, raw 32 bytes).
export function verifyReceipt(s: { receipt: unknown; signature: string }, publicKeyB64u: string): boolean {
  try {
    const raw = Buffer.from(publicKeyB64u, "base64url");
    if (raw.length !== 32) return false;
    const pub = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]), format: "der", type: "spki" });
    return verify(null, Buffer.from(canonicalJson(s.receipt)), pub, Buffer.from(s.signature, "base64url"));
  } catch {
    return false;
  }
}
