# Phase 2: MCP server, Supabase storage, background checks

## Design: how a 70–110 s check finishes
- **`check_server` answers at once.** It validates the request, enforces the key and the limits,
  inserts a `queued` row through the `claim_check` Postgres function, and returns the check ID and
  approval link.
- **The check runs in the background with Next.js `after()`** in the same function invocation. The
  MCP route sets `maxDuration = 300`, which gives a 70–110 s check about 3× headroom.
- **`get_report` polls** the row: queued → running → done or failed.
- **Abandoned runs are failed, never left hanging.** A row still queued or running after 360 s is
  marked `failed` ("Timed out… Nothing was observed"), both by `get_report` and by the next
  `claim_check`. Sandcovery destroys the sandbox at its own 600 s TTL whatever happens.

What the Vercel docs say (read through Vercel's documentation search):
- "Promises passed to `waitUntil()` will have the same timeout as the function itself. If the function
  times out, the promises will be cancelled." Next.js `after()` is the App Router form of the same
  thing, and its timeout is configured with `maxDuration`.
- The docs' own examples set `maxDuration` from 300 up to 1800 s.
- **Not verified:** the exact per-plan maximums. vercel.com is not reachable from this dev container
  and the docs search did not return the limits table. 300 s fits every current plan as far as I know;
  check it on the first deploy (Phase 4) with `vercel inspect <url> --json` (it shows each function's
  `timeout`).
- **Tested locally only** (`next start`, same code path). It has not run on Vercel yet.

If background work on Vercel turns out to be unreliable, the simplest fallback is to keep the same
table and tools and have `get_report` advance the check itself (each poll runs one step: create the
sandbox, run setup, run the probe, collect). Every step fits in one short request. Vercel Workflows
or Queues would be the heavier, durable option.

## Tools (`app/api/mcp/route.ts`, streamable HTTP at `/api/mcp`)
| Tool | Does | Needs |
|---|---|---|
| `check_server(package, version)` | queues a check, returns `check_id`, approval page link | key for real npm packages; fixtures are public |
| `get_report(check_id)` | status, recommendation, fingerprint, permission card | nothing |
| `is_approved(package, version)` | `approved` / `blocked` / `pending` / `changed` for that exact version's fingerprint | nothing |
| `find_alternatives(need)` | Wellknown `search_agents` results, marked untrusted | nothing |

No tool can approve or block. Decisions only come from the (Phase 3) passcode-protected web page.

## Key and limits
- `check_server` for anything outside `@tryfirst-fixtures/*` needs the `TRYFIRST_API_KEY` header
  matching the server's `TRYFIRST_API_KEY` env var (compared in constant time). `x-tryfirst-api-key`
  and `Authorization: Bearer` are also accepted, because some proxies drop header names with `_`.
- **Limits are global: 1 check queued or running at a time, 20 checks per UTC day.** They are enforced
  in one Postgres transaction under an advisory lock, so two requests at once cannot both pass.
- A finished check of the same exact version from the last 24 h is reused instead of starting a new
  sandbox (`reused_recent_check: true`).

## Storage (Supabase project `tryfirst`)
- `checks`: one row per check (status, card, fingerprint, timings, error).
- `decisions`: human approve/block bound to a fingerprint (written in Phase 3).
- RLS is on with no policies and grants are revoked from `anon` and `authenticated`. Only the service
  role key (server-only) can read or write. `claim_check` is executable by `service_role` only.

## Verified (locally, against the real Supabase and Sandcovery)
- `tools/list` returns exactly the 4 tools.
- npm package without a key, or with a wrong key → refused. With the key → checked.
- A second `check_server` while one is running → "Another check is running (limit: 1 at a time)".
- `version: "latest"` → refused (exact versions only).
- quiet-caller via MCP: `queued` → `running` → `done` in about 105 s, card as in the bench.
- `@modelcontextprotocol/server-memory@2.2.3` via MCP with the key: done, **Review warnings** (it tries to
  write `memory.jsonl.lock` next to its code). Also in `RESULTS.md`.
- A real agent (Claude Code as the MCP client) called is_approved → check_server → get_report (polling)
  → is_approved and declined to connect while the status was pending: `docs/AGENT_TRANSCRIPT.md`.

## Changes to the check runner in this phase
- The sandbox now installs **Node 22** (`nodejs22`): current MCP SDK servers need Node 20+.
- Packages are installed the way npx does it (as a dependency of an empty host project, with
  `--ignore-scripts`). `npm install` inside an unpacked package hit an npm bug.
- Fixtures are packed at build time into `fixtures-dist/` (no npm needed at runtime).
