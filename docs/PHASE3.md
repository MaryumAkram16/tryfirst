# Phase 3: web pages, Approve/Block, public demo

## What was built
- **`/`: landing page and public demo.** Six buttons, one per built-in fixture. A click starts a real sandbox
  check (server action, `after()`, `maxDuration = 300`) and opens its approval page. The page can only
  start the fixtures listed in `fixtures-dist/index.json`. Arbitrary packages are not possible here.
  It also lists recent checks and how to connect over MCP.
- **`/checks/<id>`: approval page.**
  - Status banner: queued or running (the page refreshes every 5 s), or the recommendation with a plain
    explanation. The page never says "Safe". The best result is "No issues observed", and the page says
    it is not a guarantee.
  - Decision box: the approval status of this exact fingerprint (approved, blocked, pending or changed),
    the fingerprint, and Approve or Block.
  - Findings, each with its evidence.
  - Claimed vs observed side by side. Claimed: the tools with their descriptions, plus the access declared
    in package.json. Observed: fake secrets seen, files, network, DNS, processes.
  - What could not be checked, and what was not tested.
  - Decision history for the package. This is what explains `changed`.
- **Approve/Block behind `ADMIN_PASSCODE`.**
  - The passcode is entered once. The browser then gets an `httpOnly`, `SameSite=Strict` cookie (`Secure` in
    production) holding an HMAC derived from the passcode. The passcode itself is never stored.
  - Changing `ADMIN_PASSCODE` voids every cookie.
  - A wrong passcode waits 1.5 s before answering.
  - The decision is bound to the fingerprint stored with the check, never to a value sent by the browser.
  - Approving a check with a BLOCK recommendation needs an extra tick box.
  - Still true: no MCP tool can approve.
- **Untrusted text.** Everything from the checked server (tool names, descriptions, evidence, paths, errors)
  goes through `visible()` (`lib/untrusted.ts`) and is rendered by React as text, in a dashed box.
  - `visible()` turns invisible and direction-changing characters (zero-width, bidi overrides, Unicode
    tags) and control characters into visible `⟦U+XXXX⟧` markers, and caps the length.
  - There is no `dangerouslySetInnerHTML` anywhere. A unit test enforces this, and also that no page or rule
    text contains the word "safe".

## Split limits
Each pool counts its own running checks and its own UTC-day checks (`supabase/migrations/0002_split_limits.sql`).

| Pool | Who | Running at once | Per day | Reuse of a finished check |
|---|---|---|---|---|
| `key` | MCP calls with a valid `TRYFIRST_API_KEY` | 1 | 20 | fixtures 1 h, npm 24 h |
| `public` | demo page and keyless MCP calls (fixtures only) | 1 | 30 | 1 h |

The public demo cannot use up or block the keyed quota. A check of the same version that is still running is
also reused instead of starting a second sandbox.

## Verified locally (`npm run build && npm start`, real Supabase and Sandcovery)
- `npm test`: 12 tests pass (4 new). `npm run typecheck` passes.
- **Demo button:** clicking honest-weather 1.0.0 started a check, and the page refreshed itself from
  "Running" to "No issues observed" after 112 s.
- **Reuse:** a second click within the hour opened the same check with the reuse note.
- **Passcode:** without the cookie, no Approve or Block buttons appear. A wrong passcode shows
  "Wrong passcode." (after the delay). The right one shows the buttons.
- **Approve:** Approve stored a decision, and `is_approved` over MCP returned `approved` for that fingerprint.
  The test decision was then deleted from the shared database.
- **Hidden text:** on the poisoned-helper card, the hidden `<IMPORTANT>` text shows as literal text in the
  untrusted box.
- **Split limits**, tested in the database inside a transaction that was rolled back:
  - public at 30 for the day: `daily_limit`, while a keyed claim still succeeds;
  - keyed with one running: `busy`, while a public claim still succeeds;
  - public with one running: `busy`.

## Limits and honest notes
- **Viewing a card needs no passcode.** Only deciding does. Cards contain redacted output only.
- **Passcode guessing.** It is slowed per request but not locked out across requests. Use a long passcode.
- **Decisions are kept forever,** and the newest decision for a fingerprint wins.
- **`is_approved` uses the newest finished check** of a version. The page links to it when a newer one exists.
