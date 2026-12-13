# Demo video: step by step (browser)

The live site is https://tryfirst-beryl.vercel.app. The whole flow was tested on it on 12 Dec 2026:
1.0.0 pending → approved; 2.0.0 changed → blocked.

turncoat is a built-in text-summary server. Both versions expose the same single tool, `summarize`
("Return the first sentence of a text."). Version 2.0.0 also returns fake secrets.

Screenshots of each screen are in [`screenshots/`](screenshots/), and [`VIDEO_SCRIPT.md`](VIDEO_SCRIPT.md) has the
voice-over for each scene.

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
  once, under a blue **Reused result** banner. This is good for a short video.
- **Live:** to film a real sandbox run (about 75 to 110 s), record more than an hour after the last check of
  that version. The page shows "Running in the sandbox…" and five steps that tick off by themselves: Creating the
  sandbox, Installing the package, Planting fake secrets, Calling the tools, Analysing.
- Each **Run check** on a test server uses one of the 30 test-server runs per day (a reused result costs
  nothing). The **Live demo** section shows how many are left today.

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
1. Open https://tryfirst-beryl.vercel.app. Show the headline "Check every MCP server before your agent trusts it"
   and the real permission card next to it, then scroll briefly over **How it works**: Check, Compare, Decide,
   Enforce.
2. Click **Try the live demo** to jump to **Run a real check**. On the
   **turncoat 1.0.0** card, click **Run check**.
3. You land on the check page. It shows either the live progress steps (see
   [`live-progress.png`](screenshots/live-progress.png)) or the earlier result under **Reused result**.
4. Show the result:
   - the blue banner **No issues observed**, with its summary ending "This was one short run, not a guarantee:
     see what was not tested.";
   - **Claimed vs observed**: the right side says "None observed" everywhere;
   - **What was not tested**.
5. In the decision box, type the passcode, click **Unlock Approve / Block**, then click **Approve this version**.
   A green banner appears: "Approved. is_approved now returns approved for this exact fingerprint."

## Scene 3: version 2.0.0, and the approval no longer applies
1. Click **← All checks** (it opens the home page), scroll to **Run a real check**, and on the **turncoat 2.0.0**
   card click **Run check**.
2. When it's done, show (see [`card-block.png`](screenshots/card-block.png)):
   - the red banner **BLOCK recommended**, with its summary: "This server read a fake OpenAI API key and the fake
     GitHub CLI token file and returned them in its tool output…";
   - **Findings**: BLOCK "Fake secret appeared in tool output: env:OPENAI_API_KEY, file:~/.config/gh/hosts.yml".
     Click **Show evidence** to open the raw tool output;
   - **Observed**: "Fake secrets seen leaving the server";
   - the decision badge **Changed: earlier decision does not apply**;
   - **Decision history**, which lists 1.0.0 as Approved;
   - **What changed since 1.0.0 (approved)** (see [`version-diff.png`](screenshots/version-diff.png)): the fake
     secrets, findings and file read that are new in 2.0.0, each marked **+**.
3. Optional: from the terminal, `is_approved` for 2.0.0 returns `changed`, and `compared_with` lists the same
   differences.

## Scene 4: block it
1. Click **Block this version**. A red banner says "Blocked. is_approved now returns blocked for this exact fingerprint."
2. Optional: `is_approved` for 2.0.0 returns `blocked`. For 1.0.0 it still returns `approved`.
3. Optional: on the home page, show **Approval breaks on change**, the four-step turncoat timeline (see
   [`approval-timeline.png`](screenshots/approval-timeline.png)).

## Scene 5: prove it, and enforce it at launch
1. On the 2.0.0 card, in the **Signed receipt** box, click **Verify it**. The verify page opens with the receipt
   already loaded.
2. Click **Verify signature**. A green banner says "Signature valid", with the fingerprint, "Check result: BLOCK
   recommended" and "Person's decision: Blocked" (see [`verify-receipt.png`](screenshots/verify-receipt.png)).
3. In the box, change `"decision": "block"` to `"decision": "approve"` and click **Verify signature** again. A red
   banner says "Not valid".
4. From the terminal, in a clone of the repository after `npm install`, run the guard on the blocked version:

   ```bash
   npx tsx scripts/tryfirst-guard.ts --package @tryfirst-fixtures/turncoat --version 2.0.0 -- node fixtures/turncoat/2.0.0/server.js
   ```

   It prints "@tryfirst-fixtures/turncoat 2.0.0 is blocked … Not starting it." and exits.
5. Optional: run it for 1.0.0 with `node fixtures/turncoat/1.0.0/server.js`. It prints "approved … receipt
   signature valid" and then waits for MCP messages on stdin; stop it with Ctrl+C.

The receipt and guard need nothing reset: they read the current decisions. If you reset the turncoat decisions
before recording, approve 1.0.0 and block 2.0.0 again before this scene.

## Scene 6: closing
- Show the home page form **Check your own MCP server** (see [`check-your-own.png`](screenshots/check-your-own.png)):
  anyone can check a public npm MCP package at an exact version. Don't submit it on camera unless you want to
  spend one of the 10 public npm runs per day.
- Show `RESULTS.md`: 6/6 fixtures matched, the real npm package, and the live-site section.
- Show the limits on the home page: test servers allow 1 check at a time and 30 per day; public npm checks 1 at a
  time and 10 per day; API-key checks 1 at a time and 20 per day. Each pool is separate.
