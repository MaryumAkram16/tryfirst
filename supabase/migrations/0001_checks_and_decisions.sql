-- Phase 2 (applied to the tryfirst Supabase project as "tryfirst_checks_and_decisions").
create table public.checks (
  id uuid primary key default gen_random_uuid(),
  package text not null,
  version text not null,
  source text not null check (source in ('fixture', 'npm')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  requested_by text not null check (requested_by in ('public', 'key')),
  fingerprint text,
  recommendation text,
  card jsonb,
  error text,
  sandbox_id text,
  timings jsonb,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index checks_pkg_ver_idx on public.checks (package, version, created_at desc);
create index checks_active_idx on public.checks (status) where status in ('queued', 'running');

create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.checks(id),
  package text not null,
  version text not null,
  fingerprint text not null,
  decision text not null check (decision in ('approve', 'block')),
  note text,
  decided_at timestamptz not null default now()
);
create index decisions_pkg_idx on public.decisions (package, decided_at desc);

-- Only the server (service role) may touch these tables. No policies means anon and
-- authenticated users get nothing even with the public key.
alter table public.checks enable row level security;
alter table public.decisions enable row level security;
revoke all on public.checks, public.decisions from anon, authenticated;

-- claim_check: see 0002_split_limits.sql for the current version (the Phase 2 version
-- counted all checks in one pool).
