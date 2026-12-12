# Phase 4: deploy, live test, Wellknown, secret scan

## Live deployment
- App and MCP endpoint: https://tryfirst-beryl.vercel.app (MCP: `/api/mcp`, streamable HTTP).
- Vercel project `tryfirst`, deployed from `main`. Secrets (`SUPABASE_SERVICE_ROLE_KEY`, `SANDCOVERY_API_KEY`,
  `TRYFIRST_API_KEY`, `ADMIN_PASSCODE`) are Sensitive variables for Production. `SUPABASE_URL` and
  `TRYFIRST_PUBLIC_URL` are not secret.
- Background checks finish on Vercel inside `maxDuration = 300`: poisoned-helper took 74 s, turncoat 2.0.0
  took 72 s, and the real npm package server-memory 2.2.3 (with the key and `recheck: true`) took 78 s. See
  RESULTS.md, "On the live site".
- Live approval flow on 12 Dec 2026:
  1. `is_approved(turncoat, 1.0.0)` → pending.
  2. A person approved 1.0.0 with the passcode → approved, and `is_approved(turncoat, 2.0.0)` → **changed**.
  3. The person blocked 2.0.0 → blocked, while 1.0.0 stayed approved.
- The browser steps to repeat this for the video are in `docs/DEMO_STEPS.md`.

## check_server `recheck`
A finished check of the same version is reused: for 1 hour for fixtures, and for 24 hours for npm packages.
`recheck: true` skips that reuse. It needs the API key, counts toward the 20-per-day keyed limit, and never
starts a second run of a version that is already running.

## Wellknown
- Submitted with `submit_agent` (inline manifest):
  - name TryFirst, kind `mcp_server`;
  - endpoint `https://tryfirst-beryl.vercel.app/api/mcp` (`mcp_streamable_http`);
  - tags mcp, security, sandbox, human-in-the-loop, approval, supply-chain;
  - repository and homepage links.
- Record: https://wellknown.network/agents/tryfirst (handle `tryfirst`). Wellknown observed it as live
  straight away, and it is the first result when searching for "TryFirst trust gate for MCP servers sandbox
  fake secrets approval".
- Ownership claim, by the repository-file method: `.wellknown-verify` at the repository root holds the public
  token Wellknown asked for. **Verified on 12 Dec 2026** after the file reached `main`. Search now shows
  `claimVerified: true`.
- The claim's secret and the owner API key that Wellknown returned once were not stored anywhere: not in the
  repository, not in an environment variable, not in a file.

## Secret scan of the git history (12 Dec 2026)
Scope: all 10 commits on all 4 branches, before this PR.
- **Env files:** the only env file ever committed is `.env.example`, which holds names only.
- **Pattern search on every added line, no matches:**
  - Supabase `sb_secret_` and `sb_publishable_` keys, and JWTs;
  - OpenAI-style `sk-…` keys and GitHub `gh?_…` tokens;
  - AWS access key IDs and private-key blocks;
  - Bearer tokens and `api_key=` / `token=` / `passcode=` assignments.
- **Long hex strings:** 20 lines of 32+ hex characters were found, and all of them are TryFirst fingerprints
  (`tf1:…`).
- **Exact values:** the local `TRYFIRST_API_KEY` and `ADMIN_PASSCODE` values appear in no diff and no commit
  message.
- **Fake keys:** only the code that makes them appears (for example `tok("sk-tfc")`). The values are random and
  made at runtime.
- **`detect-secrets`** over every commit snapshot found nothing. The scanner was checked against a planted fake
  AWS key, which it flagged.
- **Limit:** the real Supabase, Sandcovery and Vercel secret values are not readable from the dev container, so
  for those only their known formats were searched for.
