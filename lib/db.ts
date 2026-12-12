// Tiny Supabase (PostgREST) client for the two TryFirst tables. Server-only.
// The service role key bypasses RLS and is never sent to a browser.
import type { PermissionCard } from "./types";

export interface CheckRow {
  id: string;
  package: string;
  version: string;
  source: "fixture" | "npm";
  status: "queued" | "running" | "done" | "failed";
  requested_by: "public" | "key" | "public_npm";
  fingerprint: string | null;
  recommendation: string | null;
  card: PermissionCard | null;
  error: string | null;
  sandbox_id: string | null;
  timings: Record<string, number> | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface DecisionRow {
  id: string;
  check_id: string;
  package: string;
  version: string;
  fingerprint: string;
  decision: "approve" | "block";
  note: string | null;
  decided_at: string;
}

function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  return { url: url.replace(/\/$/, ""), key };
}

async function rest<T>(method: string, pathAndQuery: string, body?: unknown, prefer?: string): Promise<T> {
  const { url, key } = config();
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  // Legacy JWT keys also need the Authorization header; new sb_secret_ keys must not use it.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${method} ${pathAndQuery.split("?")[0]} -> ${res.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

const enc = encodeURIComponent;

export const db = {
  // New runs started today (UTC) in one pool; claim_check counts the same way.
  async countToday(pool: CheckRow["requested_by"]): Promise<number> {
    const d = new Date();
    const midnight = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
    const rows = await rest<{ id: string }[]>("GET", `checks?requested_by=eq.${enc(pool)}&created_at=gte.${enc(midnight)}&select=id&limit=1000`);
    return rows.length;
  },
  async claimCheck(args: { pkg: string; version: string; source: "fixture" | "npm"; requestedBy: "public" | "key" | "public_npm"; maxRunning: number; maxPerDay: number; staleSeconds: number }) {
    return rest<{ ok: boolean; id?: string; reason?: string; running?: number; today?: number }>("POST", "rpc/claim_check", {
      p_package: args.pkg, p_version: args.version, p_source: args.source, p_requested_by: args.requestedBy,
      p_max_running: args.maxRunning, p_max_per_day: args.maxPerDay, p_stale_seconds: args.staleSeconds,
    });
  },
  async getCheck(id: string): Promise<CheckRow | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const rows = await rest<CheckRow[]>("GET", `checks?id=eq.${enc(id)}&select=*`);
    return rows[0] ?? null;
  },
  async updateCheck(id: string, patch: Partial<CheckRow>, onlyIfStatus?: CheckRow["status"][]): Promise<CheckRow | null> {
    const cond = onlyIfStatus ? `&status=in.(${onlyIfStatus.join(",")})` : "";
    const rows = await rest<CheckRow[]>("PATCH", `checks?id=eq.${enc(id)}${cond}`, patch, "return=representation");
    return rows[0] ?? null;
  },
  async latestCheck(pkg: string, version: string, statuses: CheckRow["status"][]): Promise<CheckRow | null> {
    const rows = await rest<CheckRow[]>("GET", `checks?package=eq.${enc(pkg)}&version=eq.${enc(version)}&status=in.(${statuses.join(",")})&order=created_at.desc&limit=1&select=*`);
    return rows[0] ?? null;
  },
  async recentChecks(limit: number): Promise<CheckRow[]> {
    return rest<CheckRow[]>("GET", `checks?order=created_at.desc&limit=${Math.min(100, Math.max(1, limit))}&select=id,package,version,source,status,requested_by,fingerprint,recommendation,created_at,finished_at`);
  },
  async insertDecision(d: { check_id: string; package: string; version: string; fingerprint: string; decision: "approve" | "block"; note?: string | null }): Promise<DecisionRow> {
    const rows = await rest<DecisionRow[]>("POST", "decisions", d, "return=representation");
    return rows[0];
  },
  async decisionsFor(pkg: string): Promise<DecisionRow[]> {
    return rest<DecisionRow[]>("GET", `decisions?package=eq.${enc(pkg)}&order=decided_at.desc&select=*`);
  },
};
