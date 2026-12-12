// Built-in test servers, packed at build time by scripts/pack-fixtures.ts.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PackedPackage } from "./package";

export const FIXTURE_SCOPE = "@tryfirst-fixtures/";
type Index = Record<string, { file: string; integrity: string; manifest: Record<string, unknown> }>;
let cache: Index | null = null;

function index(): Index {
  if (!cache) cache = JSON.parse(readFileSync(path.join(process.cwd(), "fixtures-dist", "index.json"), "utf8")) as Index;
  return cache;
}

export function listFixtures(): string[] {
  return Object.keys(index());
}

export function getFixture(pkg: string, version: string): PackedPackage | null {
  const e = index()[`${pkg}@${version}`];
  if (!e) return null;
  return {
    name: pkg, version, integrity: e.integrity, manifest: e.manifest,
    tarball: readFileSync(path.join(process.cwd(), "fixtures-dist", e.file)),
  };
}
