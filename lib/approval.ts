// is_approved logic. A human decision is bound to the exact fingerprint that was reviewed.
export type ApprovalStatus = "approved" | "blocked" | "pending" | "changed";

export interface Decision { fingerprint: string; decision: "approve" | "block"; decidedAt: string }

// decisions: every human decision recorded for this package (any version).
// current: fingerprint of the exact version asked about, or null if that version has
// never been checked (then we cannot know it matches anything that was approved).
export function approvalStatus(decisions: Decision[], current: string | null): ApprovalStatus {
  const latestFor = (fp: string) =>
    decisions.filter((d) => d.fingerprint === fp).sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))[0];
  if (current) {
    const d = latestFor(current);
    if (d) return d.decision === "approve" ? "approved" : "blocked";
  }
  // Something about this package was decided before, but not this fingerprint.
  if (decisions.length > 0) return "changed";
  return "pending";
}
