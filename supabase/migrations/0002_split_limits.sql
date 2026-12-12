-- Phase 3: public (no key) and keyed checks get separate limits.
-- Each pool (requested_by = 'public' or 'key') has its own running limit and its own UTC-day limit,
-- so the public demo can never use up the keyed quota. Same signature as before.
create or replace function public.claim_check(
  p_package text, p_version text, p_source text, p_requested_by text,
  p_max_running int, p_max_per_day int, p_stale_seconds int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_running int;
  v_today int;
  v_id uuid;
begin
  if p_requested_by not in ('public', 'key') then
    return jsonb_build_object('ok', false, 'reason', 'bad_pool');
  end if;
  perform pg_advisory_xact_lock(hashtext('tryfirst_claim_check'));
  update checks
     set status = 'failed',
         error = 'Timed out: the background run stopped before it finished. Nothing was observed.',
         finished_at = now()
   where status in ('queued', 'running')
     and created_at < now() - make_interval(secs => p_stale_seconds);
  select count(*) into v_running from checks
   where status in ('queued', 'running') and requested_by = p_requested_by;
  if v_running >= p_max_running then
    return jsonb_build_object('ok', false, 'reason', 'busy', 'running', v_running);
  end if;
  select count(*) into v_today from checks
   where requested_by = p_requested_by
     and created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc');
  if v_today >= p_max_per_day then
    return jsonb_build_object('ok', false, 'reason', 'daily_limit', 'today', v_today);
  end if;
  insert into checks (package, version, source, requested_by)
  values (p_package, p_version, p_source, p_requested_by)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'today', v_today + 1);
end;
$$;

revoke all on function public.claim_check(text, text, text, text, int, int, int) from public, anon, authenticated;
grant execute on function public.claim_check(text, text, text, text, int, int, int) to service_role;
