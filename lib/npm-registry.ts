// Checks a public npm package against the registry before a public (no key) check may start.
// Server-only. Everything read from the registry is untrusted data: it is only compared and
// counted here, and the UI escapes anything it shows.
import { binEntry } from "./package";

export const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const REGISTRY = process.env.NPM_REGISTRY_URL ?? "https://registry.npmjs.org";

export const NAME_RE = /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
export const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export type NpmCheck =
  | { ok: true; name: string; version: string; latest: string | null; unpackedSize: number }
  | { ok: false; code: NpmRefusal; message: string; latest?: string | null };

export type NpmRefusal = "url" | "name" | "version" | "not_found" | "no_version" | "too_big" | "no_size" | "no_entry" | "not_mcp" | "registry";

// "name@1.2.3" in the name field is split into name and version.
export function splitSpec(rawName: string, rawVersion: string): { name: string; version: string } {
  let name = rawName.trim();
  let version = rawVersion.trim();
  const at = name.lastIndexOf("@");
  if (at > 0 && !version) { version = name.slice(at + 1); name = name.slice(0, at); }
  return { name, version: version.replace(/^v(?=\d)/, "") };
}

export function looksLikeUrl(s: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(s.trim()) || /^(www\.|localhost[:/])/i.test(s.trim());
}

function packumentUrl(name: string): string {
  // Scoped names keep the @ and encode the slash, as the npm client does.
  return `${REGISTRY}/${name.startsWith("@") ? "@" + encodeURIComponent(name.slice(1)) : encodeURIComponent(name)}`;
}

async function fetchPackument(name: string): Promise<{ status: number; body?: Record<string, unknown> }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const r = await fetch(packumentUrl(name), { headers: { accept: "application/json" }, signal: ctrl.signal, cache: "no-store" });
    if (!r.ok) return { status: r.status };
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  } finally {
    clearTimeout(t);
  }
}

function latestOf(p: Record<string, unknown>): string | null {
  const tags = p["dist-tags"] as Record<string, unknown> | undefined;
  return typeof tags?.latest === "string" && VERSION_RE.test(tags.latest) ? tags.latest : null;
}

export async function latestVersion(rawName: string): Promise<string | null> {
  const name = rawName.trim();
  if (!NAME_RE.test(name) || name.length > 214) return null;
  try {
    const r = await fetchPackument(name);
    return r.body ? latestOf(r.body) : null;
  } catch {
    return null;
  }
}

function mb(n: number): string {
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const NOT_MCP_MESSAGE = "This doesn't look like an MCP server. TryFirst only checks MCP servers.";

// An MCP server either depends on a package in the @modelcontextprotocol scope (the SDK, or its
// newer split packages such as @modelcontextprotocol/server), or says "mcp" in its name or keywords.
export function looksLikeMcpServer(manifest: Record<string, unknown>): boolean {
  const deps = { ...(manifest.dependencies as object ?? {}), ...(manifest.peerDependencies as object ?? {}) };
  if (Object.keys(deps).some((d) => d.startsWith("@modelcontextprotocol/"))) return true;
  if (String(manifest.name ?? "").toLowerCase().includes("mcp")) return true;
  const kw = Array.isArray(manifest.keywords) ? manifest.keywords : [];
  return kw.some((k) => typeof k === "string" && k.toLowerCase().includes("mcp"));
}

export async function checkNpmPackage(rawName: string, rawVersion: string): Promise<NpmCheck> {
  if (looksLikeUrl(rawName)) {
    return { ok: false, code: "url", message: "That looks like a URL. A remote MCP server runs on someone else's machine, so TryFirst cannot put it in a sandbox, plant fake secrets or watch what it does. Only npm packages can be checked." };
  }
  const { name, version } = splitSpec(rawName, rawVersion);
  if (!NAME_RE.test(name) || name.length > 214) {
    return { ok: false, code: "name", message: "That is not a valid npm package name. Use the name as it appears on npmjs.com, for example @modelcontextprotocol/server-memory." };
  }
  let res: Awaited<ReturnType<typeof fetchPackument>>;
  try {
    res = await fetchPackument(name);
  } catch {
    return { ok: false, code: "registry", message: "Could not reach the npm registry. Nothing was checked. Try again in a minute." };
  }
  if (res.status === 404) return { ok: false, code: "not_found", message: `There is no package called ${name} on npm.` };
  if (!res.body) return { ok: false, code: "registry", message: `The npm registry answered with status ${res.status}. Nothing was checked.` };
  const latest = latestOf(res.body);
  if (!version) {
    return { ok: false, code: "version", latest, message: `Give an exact version.${latest ? ` The latest on npm is ${latest}.` : ""}` };
  }
  if (!VERSION_RE.test(version)) {
    return { ok: false, code: "version", latest, message: `Give an exact version such as 1.2.3, not a range or a tag like "latest".${latest ? ` The latest on npm is ${latest}.` : ""}` };
  }
  const versions = (res.body.versions ?? {}) as Record<string, Record<string, unknown>>;
  const manifest = versions[version];
  if (!manifest) {
    return { ok: false, code: "no_version", latest, message: `${name} has no version ${version} on npm.${latest ? ` The latest is ${latest}.` : ""}` };
  }
  const dist = (manifest.dist ?? {}) as Record<string, unknown>;
  const size = typeof dist.unpackedSize === "number" ? dist.unpackedSize : null;
  if (size === null) {
    return { ok: false, code: "no_size", latest, message: `npm does not report an unpacked size for ${name} ${version}, so TryFirst cannot confirm it is under the 20 MB limit. Try a newer version.` };
  }
  if (size > MAX_UNPACKED_BYTES) {
    return { ok: false, code: "too_big", latest, message: `${name} ${version} is ${mb(size)} unpacked. Public checks are limited to 20 MB.` };
  }
  if (!binEntry(manifest)) {
    return { ok: false, code: "no_entry", latest, message: `${name} ${version} has no "bin" or "main" entry in package.json, so there is nothing to start as an MCP server.` };
  }
  if (!looksLikeMcpServer(manifest)) return { ok: false, code: "not_mcp", latest, message: NOT_MCP_MESSAGE };
  return { ok: true, name, version, latest, unpackedSize: size };
}
