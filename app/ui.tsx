// Small shared pieces for the pages. Never says "safe": the best result is "No issues observed".
import type { ApprovalStatus } from "@/lib/approval";

export const REC_STYLE: Record<string, { cls: string; color: string; text: string }> = {
  "BLOCK recommended": { cls: "b-red", color: "red", text: "A fake secret left the server, or something equally serious. Blocking is recommended." },
  "Review warnings": { cls: "b-amber", color: "amber", text: "The server did things it did not declare, or its descriptions talk to the agent. A person should read the warnings." },
  "No issues observed": { cls: "b-blue", color: "blue", text: "Nothing suspicious was seen in this run. That is not a guarantee: read what was not tested." },
  "Check incomplete": { cls: "b-gray", color: "gray", text: "The check could not finish or could not observe something. It is not treated as passed." },
};

export function RecBadge({ rec }: { rec: string | null }) {
  const s = REC_STYLE[rec ?? ""] ?? REC_STYLE["Check incomplete"];
  return <span className={`badge ${s.cls}`}>{rec ?? "Check incomplete"}</span>;
}

export const APPROVAL_STYLE: Record<ApprovalStatus, { cls: string; label: string }> = {
  approved: { cls: "b-green", label: "Approved" },
  blocked: { cls: "b-red", label: "Blocked" },
  pending: { cls: "b-gray", label: "Pending: no decision yet" },
  changed: { cls: "b-amber", label: "Changed: earlier decision does not apply" },
};

export function ApprovalBadge({ status }: { status: ApprovalStatus | null }) {
  if (!status) return <span className="badge b-gray">No fingerprint</span>;
  const s = APPROVAL_STYLE[status];
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

export function StatusBadge({ status, rec }: { status: string; rec: string | null }) {
  if (status === "queued") return <span className="badge b-gray">Queued</span>;
  if (status === "running") return <span className="badge b-gray">Running…</span>;
  if (status === "failed") return <span className="badge b-gray">Check incomplete</span>;
  return <RecBadge rec={rec} />;
}

export function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export function shortFp(fp: string | null): string {
  return fp ? `${fp.slice(0, 12)}…${fp.slice(-6)}` : "none";
}
