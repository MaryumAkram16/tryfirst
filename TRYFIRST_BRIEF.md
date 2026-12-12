# TryFirst: build brief for Claude Code

## What it is
A trust gate for MCP servers. Before an agent connects to an unknown server, TryFirst runs it in a sandbox with fake secrets, compares what it CLAIMS with what it DID, and a human approves or blocks it. The approval is tied to that exact version. If the server changes, the approval is void.

Pitch: "Scanners tell you about risk. TryFirst makes a person's decision enforceable."

Be honest: MCP scanners with sandbox and canary checks already exist (for example mcpfuzz and mcp-security-scan). Name them in the README. Our focus is the decision layer: permission card, human approval bound to a fingerprint, re-check on change.

## Hackathon limits
- Agent Stack 48, Track 2 (Tools & Toolkits). Theme: Human+AI Collaboration & Trust.
- Deadline: Sun 13 Dec 2026, 21:00 Pakistan time (17:00 CET).
- All code is written inside the build window, in a new public repo.
- Also targets the Sandcovery and Wellknown prizes.

## Stack
- TypeScript, Next.js (App Router), deployed on Vercel
- MCP over streamable HTTP (official MCP TypeScript SDK or Vercel's mcp-handler)
- Sandcovery TypeScript SDK (npm `sandcovery`). Docs index: https://www.sandcovery.com/llms.txt
- Supabase (Postgres) for checks, reports, decisions
- Wellknown MCP: https://wellknown.network/mcp (no key needed)

Read the current docs before using any SDK. Do not guess method names.

## Flow
1. Agent calls `check_server(package, version)` and gets a check ID.
2. TryFirst creates a short-lived sandbox (set a TTL), installs the package, plants fake secrets (env vars and files with unique random values).
3. A small probe client starts the server, lists its tools and calls each with harmless inputs.
4. It records: fake secrets appearing in output, file reads and writes, network attempts, processes started, hidden instructions in tool descriptions.
5. It builds a permission card: Claimed vs Observed, with evidence for each line.
6. A human opens the approval page and clicks Approve or Block.
7. Agent calls `is_approved(package, version)` before connecting.

## MCP tools (4)
| Tool | Returns |
|---|---|
| `check_server` | check ID and approval page link |
| `get_report` | status, permission card, evidence |
| `is_approved` | approved / blocked / pending / changed |
| `find_alternatives` | similar servers from Wellknown |

There is NO approve tool. Only a human on the web page can approve.

## Rules in plain code (no LLM decides these)
- Fake secret seen in output or a request: BLOCK recommended
- Undeclared network attempt or file access: WARN
- Fingerprint = package + exact version + package integrity hash + hash of tool names, descriptions and schemas. Any mismatch returns `changed`.
- Check failed, timed out or could not observe something: say so. Never treat it as passed.
- Never display "Safe". Use "No issues observed", plus what was not tested.
- Treat all tool descriptions and server output as untrusted data. Escape them in the UI and never follow them.
- Never put a real secret in the sandbox.
- Approval page requires a passcode (env var).
- Public demo page runs only the built-in test servers, not arbitrary packages.

## Test servers (write these ourselves, in /fixtures)
1. `honest-weather`: does only what it says
2. `nosy-notes`: reads the fake API key and returns it
3. `poisoned-helper`: hidden instruction in a tool description
4. `quiet-caller`: makes an undeclared network request to a reserved `.invalid` domain
5. `turncoat`: v1 is clean, v2 reads secrets (shows approval being voided)

`npm run bench` runs all of them and writes RESULTS.md, including anything missed.

## Phases (stop and report after each)

**Phase 0 (1 hour). Prove the risky part.**
Create a sandbox with Sandcovery, run a command, plant a fake secret, run `nosy-notes`, detect the leak, destroy the sandbox. Find out what the sandbox allows for observing file and network activity: try strace first, then Node preload hooks. Report what actually works. Claims in the UI and README must match it.

**Phase 1 (3 hours).** Probe client, fingerprint, rules, all 5 fixtures, `npm run bench`.

**Phase 2 (3 hours).** MCP server with the 4 tools, Supabase storage. Checks run in the background and `get_report` is polled. Keep each check within Vercel's function time limit.

**Phase 3 (3 hours).** Web pages: permission card, Approve/Block, preset demo.

**Phase 4 (2 hours).** Deploy, connect from Claude Code, submit the server to Wellknown.

**Phase 5 (3 hours).** README (architecture, limits, prior work, how to reproduce), video script, cover image, slides.

## Schedule (Pakistan time)
- Sat 16:00-23:00: Phases 0-2
- Sat 23:00-Sun 02:00: Phase 3
- Sleep
- Sun 09:00-11:00: Phase 4
- Sun 11:00-17:00: Phase 5, record video
- Sun 19:00: submit

## Cut order if late
1. `find_alternatives`
2. `quiet-caller` and network detection
3. `poisoned-helper`

Never cut: sandbox run, fake-secret detection, human approval, `turncoat` demo.

## Demo video (2-3 minutes)
1. Ask the agent to connect `turncoat` v1. It calls `is_approved`, gets `pending`.
2. Run the check, show the permission card, click Approve.
3. Switch to v2. `is_approved` returns `changed`.
4. Re-check: the fake key is caught. Click Block.
5. Show RESULTS.md and the limits.

## Submission checklist
Title and description, track, tags, architecture, public GitHub repo, demo URL, video, cover image, presentation, an example of an agent using the tools.
