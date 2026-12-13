# Video script (about 3 min 15 s)

This follows [`DEMO_STEPS.md`](DEMO_STEPS.md) scene by scene. Do the "Before recording" steps there first: reset
the turncoat decisions, and open a private window. The voice-over is about 130 words per minute. The times are
targets.

Each scene names a still in [`screenshots/`](screenshots/) that shows what the screen should look like. Use them
to frame the shot, or as cutaways if a live take goes wrong. They were taken from the live site on 12 and 13 Dec 2026.

**Record a real sandbox run and cut the wait in editing.** Don't reuse a recent result. A run takes 75 to 110 s:
- Record more than an hour after the last check of each turncoat version, so **Run check** starts a fresh
  sandbox. Otherwise the page shows the earlier result, with a "checked recently" note.
- Keep the live progress on camera until **Planting fake secrets** is the active step (about 20 s in), cut to the
  moment the result appears, and say once that a real run takes about a minute and a half.

---

## Scene 0: the problem (0:00 to 0:20)
**Show:** the home page https://tryfirst-beryl.vercel.app: the headline "Check every MCP server before your agent
trusts it" with the real permission card beside it. Then scroll to **How it works**, the four steps Check, Compare,
Decide, Enforce.

**Still:** [`landing.png`](screenshots/landing.png)

**Say:**
> "AI agents connect to MCP servers written by strangers, and those servers run with the agent's keys and files.
> Even if someone reviews a server once, nothing stops version two from quietly changing. TryFirst is a trust gate:
> it tests the server in a sandbox, a person decides, and the decision is bound to that exact version."

## Scene 1: the agent asks first (0:20 to 0:40)
**Show:** Claude Code with TryFirst added, or the terminal. The agent calls `is_approved` for turncoat 1.0.0 and
gets `pending`.

**Say:**
> "Here my agent wants to use a text-summary server called turncoat, version 1.0.0. Before connecting, it asks TryFirst:
> is this approved? The answer is pending. No person has decided, so the agent must not connect.
> And there is no tool the agent could call to approve it."

## Scene 2: check and approve 1.0.0 (0:40 to 1:20)
**Show:**
1. Click **Try the live demo**. On the **turncoat 1.0.0** card, click **Run check**.
2. The check page shows "Running in the sandbox…" and the five steps ticking off: Creating the sandbox, Installing
   the package, Planting fake secrets, Calling the tools, Analysing. Cut when the result appears.
3. The blue banner **No issues observed**, with its one-paragraph summary.
4. Scroll to **Claimed vs observed** ("None observed" on the right), then **What was not tested**.
5. Type the passcode, click **Unlock Approve / Block**, then **Approve this version**. The green banner appears.

**Still:** [`live-progress.png`](screenshots/live-progress.png) for step 2.

**Say:**
> "The check runs the server in a fresh Sandcovery sandbox with fake API keys planted, the network cut off,
> and every file, network and process call traced. A real run takes about a minute and a half.
> The permission card puts what the server claims next to what it actually did. Here: nothing observed.
> Notice it never says 'safe'. It says 'no issues observed', and it lists what was not tested.
> Only a person with the passcode can decide. I approve version 1.0.0."

## Scene 3: version 2.0.0, and the approval no longer applies (1:20 to 2:05)
**Show:**
1. **← All checks**, then **turncoat 2.0.0**, then **Run check**.
2. The red banner **BLOCK recommended**. Hold on its summary: "This server read a fake OpenAI API key and the fake
   GitHub CLI token file and returned them in its tool output."
3. **Findings**: "Fake secret appeared in tool output: env:OPENAI_API_KEY, file:~/.config/gh/hosts.yml". Click
   **Show evidence** to open the raw tool output.
4. The badge **Changed: earlier decision does not apply**, and **Decision history** showing 1.0.0 Approved.
5. Scroll to **What changed since 1.0.0 (approved)**: the two fake secrets, the two findings and the file read that
   1.0.0 never had, each marked **+**.
6. Optional: the terminal shows `is_approved` for 2.0.0 returning `changed`, with the same list in `compared_with`.

**Stills:** [`card-block.png`](screenshots/card-block.png) (taken after the block, so its decision reads Blocked),
[`version-diff.png`](screenshots/version-diff.png).

**Say:**
> "Now the author ships version 2.0.0. Same tool names, same descriptions. A scanner that only pins
> descriptions would see no change. TryFirst's fingerprint also covers the version and the package hash,
> so the agent gets 'changed': the old approval does not carry over.
> And the new check catches it: our fake OpenAI key and the fake GitHub token came back in the tool output.
> TryFirst doesn't just say it changed; it shows exactly what the new version does that 1.0.0 never did."

## Scene 4: block it (2:05 to 2:20)
**Show:** click **Block this version**. The red banner appears. Optional: `is_approved` for 2.0.0 returns
`blocked`, and for 1.0.0 still `approved`. Then cut to the home page section **Approval breaks on change**, the
four-step turncoat timeline.

**Still:** [`approval-timeline.png`](screenshots/approval-timeline.png)

**Say:**
> "I block version 2.0.0. The agent now gets 'blocked' for 2.0.0, while 1.0.0 stays approved.
> The person's decision is enforceable, version by version."

## Scene 5: prove it, and enforce it at launch (2:20 to 2:45)
**Show:**
1. On the 2.0.0 card, the **Signed receipt** box, then **Verify it**. The verify page loads the receipt.
2. Click **Verify signature**: green **Signature valid**, with the fingerprint and "Person's decision: Blocked".
3. In the box, change `"decision": "block"` to `"decision": "approve"` and click **Verify signature** again: red
   **Not valid**.
4. The terminal: the guard refuses to start the blocked version.

   ```bash
   npx tsx scripts/tryfirst-guard.ts --package @tryfirst-fixtures/turncoat --version 2.0.0 -- node fixtures/turncoat/2.0.0/server.js
   ```

   It prints "… 2.0.0 is blocked … Not starting it." Optional: the same command for 1.0.0 (with the 1.0.0 server)
   prints "receipt signature valid" and the server runs.

**Still:** [`verify-receipt.png`](screenshots/verify-receipt.png)

**Say:**
> "You don't have to trust our database. Every result is a signed receipt, checked right here in your browser.
> If I change 'block' to 'approve', the signature fails.
> And at launch, the TryFirst guard won't even start a version a person hasn't approved."

## Scene 6: results and limits (2:45 to 3:15)
**Show:** the home page form **Check your own MCP server**: anyone can check a public npm MCP package at an exact
version. Then `RESULTS.md`: the 6/6 table and the server-memory row. Then the README's **Limits** and
**Prior work** sections.

**Still:** [`check-your-own.png`](screenshots/check-your-own.png). Optional cutaways:
[`card-incomplete.png`](screenshots/card-incomplete.png) (a check that could not finish says so) and
[`card-mobile.png`](screenshots/card-mobile.png).

**Say:**
> "All six test servers gave the expected result. You can check any public npm MCP server from the home page.
> If a check can't finish, the card says so. It never counts as passed.
> We're honest about limits: one run per tool, no Python servers yet, and environment reads are invisible.
> Scanners for MCP already exist. TryFirst adds the missing piece: a human decision the agent has to respect.
> TryFirst is listed on Wellknown, so any agent can find it."

---

## Checklist before publishing the video
- The passcode is never visible on screen: type it into the password box, which masks it.
- No API keys are on screen. Don't show `.env.local`, the Vercel environment variables page, or terminal history
  with keys.
- If you show the terminal, use the built-in test servers. They need no key.
