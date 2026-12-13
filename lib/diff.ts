// What a version does differently from another version of the same package. Compares two
// stored permission cards line by line. Plain code; text from the server stays untrusted data.
import type { PermissionCard } from "./types";

export interface CardDiff { group: string; added: string[]; removed: string[] }

function sets(c: PermissionCard): Record<string, string[]> {
  return {
    "Fake secrets seen leaving the server": c.observed.secretsSeen,
    "Findings": c.findings.map((f) => `${f.level}: ${f.title}`),
    "Files": c.observed.files,
    "Network": c.observed.network,
    "DNS lookups": c.observed.dns,
    "Processes": c.observed.processes,
    "Tools": c.claimed.map((t) => `${t.tool}: ${t.description}`),
    "Declared access": [...c.declared.network.map((n) => `network ${n}`), ...c.declared.files.map((f) => `file ${f}`)],
  };
}

// before: the version a person decided on. after: the version being looked at.
export function diffCards(before: PermissionCard, after: PermissionCard): CardDiff[] {
  const a = sets(before), b = sets(after);
  return Object.keys(b).map((group) => {
    const was = new Set(a[group]), now = new Set(b[group]);
    return { group, added: [...now].filter((x) => !was.has(x)), removed: [...was].filter((x) => !now.has(x)) };
  }).filter((d) => d.added.length || d.removed.length);
}

export function diffSentences(d: CardDiff[], beforeVersion: string): string[] {
  if (d.length === 0) return [`Nothing the sandbox observed differs from ${beforeVersion}; the fingerprint changed because the version, package hash or tool schema changed.`];
  return d.map((x) => `${x.group}: ${x.added.length ? `new in this version: ${x.added.join("; ")}` : ""}${x.added.length && x.removed.length ? ". " : ""}${x.removed.length ? `no longer seen: ${x.removed.join("; ")}` : ""}`);
}
