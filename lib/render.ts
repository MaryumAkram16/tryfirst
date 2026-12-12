// Render a permission card as Markdown. Everything that came from the server (tool
// names, descriptions, output, paths) is untrusted: it is escaped and put in code
// spans so it can never be read as formatting, links or instructions.
import type { PermissionCard } from "./types";

export function codeSpan(s: string): string {
  const clean = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "?").replace(/\r?\n/g, " ⏎ ");
  const longest = Math.max(0, ...[...clean.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence} ${clean} ${fence}`;
}

export function renderCardMarkdown(c: PermissionCard): string {
  const out: string[] = [];
  out.push(`### ${codeSpan(c.package)} ${codeSpan(c.version)}: **${c.recommendation}**`);
  out.push("", `Fingerprint: ${codeSpan(c.fingerprint)}`);
  out.push("", "**Claimed** (tool descriptions, untrusted):");
  for (const t of c.claimed) out.push(`- ${codeSpan(t.tool)}: ${codeSpan(t.description.slice(0, 300))}`);
  if (!c.claimed.length) out.push("- (no tools listed)");
  if (c.declared.network.length || c.declared.files.length) out.push("", `Declared access: network ${codeSpan(c.declared.network.join(", ") || "none")}, files ${codeSpan(c.declared.files.join(", ") || "none")}`);
  out.push("", "**Observed:**");
  const obs: [string, string[]][] = [["Files", c.observed.files], ["Network", c.observed.network], ["Processes", c.observed.processes]];
  for (const [k, v] of obs) out.push(`- ${k}: ${v.length ? v.slice(0, 10).map(codeSpan).join(", ") : "none observed"}`);
  out.push("", "**Findings:**");
  if (!c.findings.length) out.push("- none");
  for (const f of c.findings) {
    out.push(`- **${f.level}** ${f.title.replace(/[<>*_`[\]]/g, "\\$&")}`);
    for (const e of f.evidence) out.push(`  - ${codeSpan(e)}`);
  }
  if (c.incomplete.length) {
    out.push("", "**Could not check:**");
    for (const i of c.incomplete) out.push(`- ${i.replace(/[<>*_`[\]]/g, "\\$&")}`);
  }
  out.push("", "**Not tested:**");
  for (const n of c.notTested) out.push(`- ${n}`);
  return out.join("\n");
}
