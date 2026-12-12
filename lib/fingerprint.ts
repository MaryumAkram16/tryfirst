// Fingerprint = package + exact version + package integrity hash + hash of the tool
// names, descriptions and input schemas. Any change gives a different fingerprint.
import { createHash } from "node:crypto";
import type { ToolDef } from "./types";

export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export function toolsHash(tools: ToolDef[]): string {
  const norm = [...tools]
    .map((t) => ({ name: t.name, description: t.description ?? "", inputSchema: t.inputSchema ?? null }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return sha256(canonicalJson(norm));
}

export interface FingerprintParts { package: string; version: string; integrity: string; toolsHash: string }

export function fingerprint(p: FingerprintParts): string {
  return "tf1:" + sha256(canonicalJson(p));
}
