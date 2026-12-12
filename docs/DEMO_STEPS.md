# Demo video: step by step (browser)

The live site is https://tryfirst-beryl.vercel.app. The whole flow was tested on it on 12 Dec 2026:
1.0.0 pending → approved; 2.0.0 changed → blocked.

turncoat is a built-in text-summary server. Both versions expose the same single tool, `summarize`
("Return the first sentence of a text."). Version 2.0.0 also returns fake secrets.

## Before recording

### 1. Reset the turncoat decisions
Decisions are kept, so after a test run turncoat 1.0.0 starts as `approved`, not `pending`.
To film from a clean start, delete only the turncoat decisions. In the Supabase dashboard (project
**tryfirst**, SQL editor), run:

```sql
delete from decisions where package = '@tryfirst-fixtures/turncoat';
```

This deletes data from the live database, and only the turncoat decisions. The checks themselves stay.
Afterwards, `is_approved` for turncoat 1.0.0 returns `pending` again.

### 2. Choose fast or live checks
- **Fast:** within 1 hour of an earlier check of the same version, **Run check** opens that result at
  once, with a note that it was checked recently. This is good for a short video.
- **Live:** to film a real sandbox run (about 75 to 110 s), record more than an hour after the last check of
  that version. The page shows "Running in the sandbox…" and updates by itself.

### 3. Use a clean browser
Open a private or incognito window, so the passcode box shows on camera. The passcode cookie lasts 8 hours.

## Scene 1: the agent asks, and gets `pending` (optional)
1. In Claude Code, with TryFirst added as an MCP server, ask the agent to connect to turncoat 1.0.0. It calls
   `is_approved` and gets `pending`: "Checked, but no person has decided yet. Do not connect until approved."
2. Or show it from the terminal:

   ```bash
   TRYFIRST_MCP_URL=https://tryfirst-beryl.vercel.app/api/mcp npx tsx scripts/mcp-call.ts is_approved '{"package":"@tryfirst-fixtures/turncoat","version":"1.0.0"}'
   ```

## Scene 2: check turncoat 1.0.0 and approve it
1. Open https://tryfirst-beryl.vercel.app and scroll briefly over the three steps: Check, Decide, Enforce.
2. On the **turncoat 1.0.0** card, click **Run check**.
3. You land on the approval page. It shows either "Running in the sandbox…" (it updates by itself) or the
   earlier result with "This server was checked recently".
4. Show the result:
   - the blue banner **No issues observed**, with "That is not a guarantee";
   - **Claimed vs observed**: the right side says "None observed" everywhere;
   - **What was not tested**.
5. In the decision box, type the passcode, click **Unlock Approve / Block**, then click **Approve this version**.
   A green banner appears: "Approved. is_approved now returns approved for this exact fingerprint."

## Scene 3: version 2.0.0, and the approval no longer applies
1. Click **← All checks**. On the **turncoat 2.0.0** card, click **Run check**.
2. When it's done, show:
   - the red banner **BLOCK recommended**;
   - **Findings**: BLOCK "Fake secret appeared in tool output: env:OPENAI_API_KEY, file:~/.config/gh/hosts.yml", with its evidence;
   - **Observed**: "Fake secrets seen leaving the server";
   - the decision badge **Changed: earlier decision does not apply**;
   - **Decision history**, which lists 1.0.0 as Approved.
3. Optional: from the terminal, `is_approved` for 2.0.0 returns `changed`.

## Scene 4: block it
1. Click **Block this version**. A red banner says "Blocked. is_approved now returns blocked for this exact fingerprint."
2. Optional: `is_approved` for 2.0.0 returns `blocked`. For 1.0.0 it still returns `approved`.

## Scene 5: closing
- Show `RESULTS.md`: 6/6 fixtures matched, the real npm package, and the live-site section.
- Show the limits on the home page: the public demo allows 1 check at a time and 30 per day, separate from
  API-key checks (1 at a time, 20 per day).
