// Turn a local fixture directory into the exact tarball npm would publish, and read
// its integrity hash (sha512, same format as npm's dist.integrity).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export interface PackedPackage {
  name: string;
  version: string;
  integrity: string;
  tarball: Uint8Array;
  manifest: Record<string, unknown>;
}

export function packDirectory(dir: string): PackedPackage {
  const dest = mkdtempSync(path.join(tmpdir(), "tf-pack-"));
  try {
    const out = execFileSync("npm", ["pack", "--json", "--pack-destination", dest], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const info = JSON.parse(out)[0];
    return {
      name: info.name,
      version: info.version,
      integrity: info.integrity,
      tarball: readFileSync(path.join(dest, info.filename)),
      manifest: JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")),
    };
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
}

// Optional declaration a package can make in package.json:
//   "tryfirst": { "network": ["api.example.com"], "files": ["/tmp/my-cache"] }
export function declaredAccess(manifest: Record<string, unknown>): { network: string[]; files: string[] } {
  const d = (manifest.tryfirst ?? {}) as { network?: unknown; files?: unknown };
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { network: list(d.network), files: list(d.files) };
}

export function binEntry(manifest: Record<string, unknown>): string | null {
  const bin = manifest.bin;
  if (typeof bin === "string") return bin;
  if (bin && typeof bin === "object") {
    const entries = Object.entries(bin as Record<string, string>);
    const short = String(manifest.name ?? "").split("/").pop();
    return (entries.find(([k]) => k === short) ?? entries[0])?.[1] ?? null;
  }
  if (typeof manifest.main === "string") return manifest.main;
  return null;
}
