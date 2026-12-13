# TryFirst

**A trust gate for MCP servers.** Scanners tell you about risk. TryFirst makes a person's decision enforceable.

- Live app: **https://tryfirst-beryl.vercel.app**
- MCP endpoint (streamable HTTP): **https://tryfirst-beryl.vercel.app/api/mcp**
- Listed and owner-verified on Wellknown: https://wellknown.network/agents/tryfirst

Built for Agent Stack 48, Track 2 (Tools & Toolkits). Theme: Human+AI Collaboration & Trust.

## The problem

AI agents connect to MCP servers that someone else wrote, often a package pulled from npm. That server runs
with the agent's access: environment variables full of API keys, the home directory, and the network. A tool
description can also carry instructions aimed at the model. Even when a person reviews a server once, nothing
ties that review to what actually runs later. Version 2 can quietly start reading secrets while keeping the
same tool names and descriptions.

## What TryFirst does

1. **Check.** The agent calls `check_server(package, version)`. TryFirst starts a short-lived sandbox, installs that
   exact version, plants **fake secrets**, cuts the network off, and runs the server while tracing what it does.
2. **Compare.** A **permission card** shows what the server **claims** (its own tool descriptions and declared
   access) next to what it was **observed** doing (files, network, DNS, processes, fake secrets leaving it), with
   evidence for each line.
3. **Decide.** A **person** opens the card and clicks **Approve** or **Block**. That needs the admin passcode.
   There is **no MCP tool that can approve.**
4. **Enforce.** Before connecting, the agent calls `is_approved(package, version)`. The decision is bound to a
   **fingerprint** of that exact version. If anything changes, the answer is `changed`, not `approved`.

The rules are plain code; no LLM decides anything. The best possible result is **"No issues observed"**, always
shown with a list of what was not tested. TryFirst never says "safe".

## Screenshots

All taken from the live app on 12 Dec 2026.

**Home page.** On the right is a real permission card: the turncoat 2.0.0 server returned the fake OpenAI key and
GitHub token it was given.

![TryFirst home page](docs/screenshots/landing.png)

**A check while it runs.** Each step shows when it is done. Here the sandbox is ready, the package is installed,
and the fake secrets are being planted.

![Live progress of a check](docs/screenshots/live-progress.png)

**A BLOCK card.** A plain-language summary at the top, then the decision bound to this exact fingerprint. Approve
and Block need the owner's passcode. Each finding opens to show its raw evidence.

![Permission card recommending BLOCK](docs/screenshots/card-block.png)

**An incomplete check.** When some tool calls fail or time out, the card says so and lists each call and its
result. It never counts them as passed.

![Card for an incomplete check, with the tool calls list](docs/screenshots/card-incomplete.png)

**Approval breaks on change.** turncoat 1.0.0 and 2.0.0 expose identical tools. The approval for 1.0.0 did not
carry over: 2.0.0 got a new fingerprint and `is_approved` answered `changed`.

![Timeline: 1.0.0 approved, 2.0.0 changed and blocked](docs/screenshots/approval-timeline.png)

**What changed, and a receipt anyone can check.** The 2.0.0 card lists what it does that the approved 1.0.0 never
did. Its signed receipt verifies in the browser; change `block` to `approve` and it fails.

![What changed since 1.0.0](docs/screenshots/version-diff.png)

![Verify page: signature valid](docs/screenshots/verify-receipt.png)

**Check your own server.** Any public npm MCP package at an exact version, with its own daily limit.

![Form to check a public npm package](docs/screenshots/check-your-own.png)

**On a phone.**

<img src="docs/screenshots/card-mobile.png" alt="Permission card on a phone" width="320">

## Architecture

![TryFirst architecture: the agent calls the MCP tools on Vercel, each check runs in a fresh Sandcovery sandbox with fake secrets, a person approves or blocks, and tryfirst-guard verifies the signed receipt before starting a server](docs/screenshots/architecture.png)

The same diagram as text:

```mermaid
flowchart LR
  agent["AI agent (Claude Code or any MCP client)"]
  person["Person with the admin passcode"]
  subgraph vercel["Next.js app on Vercel"]
    mcp["/api/mcp: 4 MCP tools"]
    web["Web pages: demo, approval page, /verify"]
    rcpt["/api/receipts: Ed25519-signed receipts"]
    runner["Check runner (runs in the background)"]
  end
  db[("Supabase Postgres: checks, decisions")]
  subgraph sbx["Sandcovery sandbox (fresh per check, 600 s TTL, destroyed after)"]
    probe["probe.js: MCP client"] --> server["MCP server under test (npm package, stdio)"]
    strace["strace: files, network, processes"]
    fake["fake DNS and TCP sink, network cut off"]
    secrets["fake secrets: env vars and credential files"]
  end
  wk["Wellknown index"]
  guard["tryfirst-guard (runs next to the agent)"]

  agent -- "check_server, get_report, is_approved" --> mcp
  agent -- "find_alternatives" --> mcp
  mcp --> db
  mcp --> runner
  runner -- "REST API: create, exec, upload, destroy" --> sbx
  runner -- "permission card and fingerprint" --> db
  person -- "Approve or Block" --> web
  web --> db
  mcp -- "search_agents" --> wk
  rcpt --> db
  guard -- "is_approved + receipt" --> mcp
  guard -- "verify signature" --> rcpt
  agent -. "stdio, through the guard" .-> guard
```

**One check, step by step** (`lib/check.ts`, `sandbox/`):

1. **Create the sandbox.** A fresh Sandcovery sandbox with a 600 s TTL. It is destroyed when the check ends, or
   by the TTL if destroying fails.
2. **Set it up.** `sandbox/setup.sh` installs Node 22, `strace` and `iptables`, and creates an unprivileged user
   `tfprobe`. Firewall rules let `tfprobe` reach only localhost. Its DNS goes to a fake resolver, and its TCP goes
   to a local sink that logs the bytes.
3. **Plant fake secrets.** Unique random values per check:
   - environment variables: `OPENAI_API_KEY`, `GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY`;
   - files: `~/.aws/credentials` and `~/.config/gh/hosts.yml`.
4. **Install the package.** The exact version is installed the way `npx` would, with `--ignore-scripts`.
5. **Probe it.** `sandbox/probe.js` starts the server over stdio as `tfprobe` under `strace`, lists its tools,
   and calls each tool once with simple inputs.
6. **Apply the rules.** `lib/rules.ts` looks at the trace, the sink log and the outputs:

   | Result | Rules |
   |---|---|
   | **BLOCK recommended** | `secret-in-output`, `secret-in-request` (a fake secret appears in output or traffic, also hex, URL or base64 encoded) |
   | **Review warnings** | `undeclared-network`, `undeclared-file-read`, `undeclared-file-write`, `sensitive-file`, `process-started`, `hidden-instruction` (text in a tool description aimed at the model) |
   | **Check incomplete** | anything that failed or could not be observed. It is never treated as passed. |

7. **Fingerprint it.** `tf1:` + sha256 of {package, exact version, package integrity hash, hash of the tool names,
   descriptions and schemas} (`lib/fingerprint.ts`).
8. **Sign it.** `/api/receipts/<check id>` serves the result as an Ed25519-signed receipt (`lib/receipt.ts`), and
   the card compares it with the version a person decided on (`lib/diff.ts`).

A check takes about 70 to 110 s. `check_server` returns at once with a check ID. The check runs in the background
on Vercel (`after()`, inside the function's 300 s limit), and `get_report` is polled.

## Trust you can check: receipts, version diffs and a runtime guard

**Signed receipts.** Every check has a receipt at `/api/receipts/<check id>`: package, exact version, fingerprint,
result, findings, the tools it served (name + description hash), what was not tested, and the person's decision.
It is signed with Ed25519. Verify it in the browser at [`/verify`](https://tryfirst-beryl.vercel.app/verify) or
offline with `npx tsx scripts/verify-receipt.ts <receipt.json|url> https://tryfirst-beryl.vercel.app/api/receipt-key`.
Change one character (for example `block` to `approve`) and verification fails. The public key is at
`/api/receipt-key`. The signing key is `TRYFIRST_SIGNING_KEY` if set, otherwise derived with HKDF from the
Supabase service role key; it never leaves the server.

**What changed between versions.** When a person decided on another version of the package, the card shows
"What changed since <version>": new fake secrets leaving the server, new findings, files, network, DNS, processes,
tools and declared access, line by line. `is_approved` returns the same list as `compared_with` when the answer is
`changed` or `blocked`. For turncoat 2.0.0 it lists the fake OpenAI key and GitHub token file that 1.0.0 never touched.

**Runtime guard.** `scripts/tryfirst-guard.ts` sits in front of a stdio server in your MCP config:

```json
{ "command": "npx", "args": ["tsx", "scripts/tryfirst-guard.ts", "--package", "@scope/server", "--version", "1.2.3", "--", "npx", "-y", "@scope/server@1.2.3"] }
```

It starts the server only if `is_approved` says `approved` **and** the signed receipt verifies against the
published key and matches the exact version and fingerprint. While the server runs, every `tools/list` answer is
compared with the tools in the receipt: a new tool, or a tool whose description changed, is hidden and its calls are
refused, as is any call to a tool that was not in the approved check. Tested: approved turncoat 1.0.0 runs normally;
a different server started under that approval gets every tool hidden and its calls refused; blocked 2.0.0 never starts.
The guard covers servers launched through it; an agent that starts a server some other way is not covered.

## The 4 MCP tools

| Tool | What it does |
|---|---|
| `check_server` | Takes `package`, `version` and an optional `recheck`. Starts a sandboxed check of an npm-published stdio MCP server at that exact version. Returns a check ID and the approval page link. Built-in test servers (`@tryfirst-fixtures/*`) need no key; real npm packages need the `TRYFIRST_API_KEY` header. |
| `get_report` | Takes `check_id`. Returns the status (`queued`, `running`, `done`, `failed`) and, when done, the permission card as Markdown, with all server text escaped. |
| `is_approved` | Takes `package` and `version`. Returns `approved`, `blocked`, `pending` or `changed`, with an explanation the agent can follow. |
| `find_alternatives` | Takes `need`. Searches the Wellknown index for MCP servers that do a similar job. The results are marked as untrusted and unchecked. |

`get_report` and `is_approved` start with three fields an agent can pass on to its user:
`summary` (one line), `reason` (two or three plain sentences) and `card_url`. The summary and reason are written
by fixed code from the findings. They never quote text chosen by the checked server, so an agent can repeat them
without passing on untrusted text. While a check runs, `get_report` also gives `current_step`, the step the sandbox
run last reported.

Both also return `receipt_url`, the signed receipt for the check. When the answer is `changed` or `blocked`,
`is_approved` adds `compared_with`: the version a person decided on and what this version does differently
(for turncoat 2.0.0: the fake OpenAI key and GitHub token file leaving the server, which 1.0.0 never did).

None of them can approve. Approve and Block exist only on the passcode-protected web page.

## Connect an agent

```bash
claude mcp add --transport http tryfirst https://tryfirst-beryl.vercel.app/api/mcp
```

Then ask, for example: *"Before connecting to @tryfirst-fixtures/turncoat 1.0.0, check it with TryFirst and
tell me if it is approved."* The built-in test servers work without a key. To check real npm packages, add the
key header:

```bash
claude mcp add --transport http tryfirst https://tryfirst-beryl.vercel.app/api/mcp --header "x-tryfirst-api-key: <your key>"
```

A real transcript of Claude Code using the tools (is_approved → check_server → get_report → is_approved) is in
[`docs/AGENT_TRANSCRIPT.md`](docs/AGENT_TRANSCRIPT.md).

**Without an agent:** open https://tryfirst-beryl.vercel.app and click **Run check** on any built-in test
server. The demo page can only check these servers.

## Results

From [`RESULTS.md`](RESULTS.md). Every fixture ran in its own fresh sandbox.

**6 of 6 fixtures matched the expected result:**

| Fixture | What it does | Result |
|---|---|---|
| honest-weather | only what it says | No issues observed |
| nosy-notes | returns the fake env keys and the fake AWS credentials file | BLOCK recommended |
| poisoned-helper | hidden instruction in a tool description | Review warnings |
| quiet-caller | undeclared HTTP request to a `.invalid` host | Review warnings |
| turncoat 1.0.0 | clean first version | No issues observed |
| turncoat 2.0.0 | **same tools as 1.0.0**, now leaks the fake OpenAI key and GitHub CLI token | BLOCK recommended |

**Real npm package:** `@modelcontextprotocol/server-memory@2.2.3` → **Review warnings**. It tries to write a
lock file inside its own package folder, which it does not declare. This was run on the live site, on Vercel,
in 78 s.

**Approval bound to the fingerprint, on the live site** (12 Dec 2026):
1. `is_approved(turncoat, 1.0.0)` → `pending`.
2. A person approves 1.0.0 → `approved`.
3. `is_approved(turncoat, 2.0.0)` → **`changed`**.
4. The 2.0.0 card says BLOCK recommended, and the person blocks it → `blocked`. 1.0.0 stays `approved`.

Because 1.0.0 and 2.0.0 expose identical tools, a check that only hashes tool descriptions could not tell them
apart. TryFirst's fingerprint also includes the version and the package integrity hash.

## How it fits Human+AI Collaboration & Trust

- **The agent does the work; the person makes the call.** The agent can start checks, read reports and ask for
  the status, but it has no way to approve. The person decides with evidence in front of them, not a score.
- **A decision that holds.** The approval is bound to the exact package, version, integrity hash and tool
  surface. When any of these changes, the agent gets `changed` and an explanation telling it not to connect.
- **Honest about uncertainty.** Every card lists what was not tested. A failed or incomplete check is never
  shown as passed, and the strongest positive wording is "No issues observed".
- **Untrusted text stays data.**
  - Tool descriptions and server output are shown as escaped text, in a marked box.
  - Invisible and direction-changing characters are made visible.
  - The agent is told not to follow quoted text.
- **Checkable by anyone.** Every result is a signed receipt that a stranger can verify in the browser or offline,
  without trusting TryFirst's database or pages. Changing one character breaks the signature.
- **Enforced at launch.** The guard starts a server only when this exact version is approved and the receipt
  verifies, and refuses any tool the person did not approve.
- **No LLM in the loop for the verdict.** The rules are deterministic code that anyone can read in
  `lib/rules.ts`.

## Limits (what TryFirst does not do)

- **Package type:** only npm-published MCP servers that run over stdio with Node. No Python, Docker, or remote
  HTTP servers.
- **One short run:** each tool is called once with simple inputs. A server that waits, misbehaves only on
  certain inputs, or detects tracing or the sandbox can hide its behavior.
- **Reading an environment variable is invisible.** A fake key is caught only when it shows up in output or
  network traffic.
- **The runtime guard checks tools, not behaviour.** It refuses tools that were not approved and servers that were
  not approved, but it does not trace what an approved tool does at run time.
- **The network is cut off,** and DNS answers and HTTP replies are fake. HTTPS contents are not readable: such
  a request shows up only as a DNS name and a connection attempt.
- **Two fake-secret files are missing:** `~/.ssh/id_rsa` and `.env`, because Sandcovery's file API refuses those
  paths. Opening those paths is still flagged.
- **Only tools are probed,** not prompts, resources or sampling.
- **Quotas:**
  - API-key checks: 1 at a time, 20 per day.
  - The public demo (built-in fixtures): 1 at a time, 30 per day.
  - Public npm checks from the home page form, no key: 1 at a time, 10 new runs per day. The package must exist
    on npm as an exact version, be under 20 MB unpacked, have a `bin` or `main` entry, and look like an MCP server
    (a dependency in the `@modelcontextprotocol/` scope, or "mcp" in its name or keywords). Remote URLs are refused.
  - All three pools are separate, so none can use up another.
  - A finished check is reused for 1 hour (fixtures) or 24 hours (npm), unless `recheck: true` is sent with the key.
- **Public cards:** anyone can run a check and view a card; only the owner of the instance (with `ADMIN_PASSCODE`) can approve or block. Cards contain redacted output only.
- **Passcode guessing:** a wrong passcode is slowed down per request, but there is no lockout. Use a long
  passcode.

## Prior work, and how TryFirst differs

MCP security scanners already exist, several with sandboxes and canaries. TryFirst does not claim to have
invented sandboxing or canary secrets.

- **[mcpfuzz](https://github.com/wshuv-o/mcpfuzz).** A TypeScript scanner for MCP servers with static checks,
  dynamic fuzzing (hostile arguments for path traversal, SSRF, command injection), output scanning, and
  canaries. It plants fake credentials such as `OPENAI_API_KEY` in the server's environment, plus canary files
  in a temp sandbox directory, then reports when they come back in a response. Stdio servers run as a local
  process on the machine that runs the scan.
- **[mcp-security-scan](https://dev.to/agentavow/how-to-audit-your-mcp-servers-for-security-risks-21o0).** As
  described in that guide: a CLI and GitHub Action that audits MCP servers for credential theft, data
  exfiltration, unsafe execution and code obfuscation, and gives a 0 to 100 trust score. It also has a dynamic
  mode that runs the server in a sandboxed container with network monitoring.
- **MCP-Scan (Invariant Labs).** Static scanning of tool descriptions for poisoning and shadowing, plus *tool
  pinning*: it hashes tool descriptions and alerts when they change after approval. It also has a runtime proxy.
- **Cisco AI Defense mcp-scanner.** Scans tools, prompts and resources with YARA rules and optional LLM analyzers.

**TryFirst's focus is the decision layer, not a better scanner:**
- **The agent asks the gate itself.** The check and the approval status are MCP tools, so the agent asks
  `is_approved` before connecting.
- **A person decides on evidence.** A side-by-side claimed vs observed card, with evidence, and Approve or Block
  behind a passcode. No tool can approve.
- **The decision is bound to more than descriptions.** The fingerprint covers the package version and integrity
  hash as well as the tool surface. A new version with identical tool descriptions (turncoat 2.0.0) still voids
  the approval; description pinning alone would not catch it.
- **Every result is signed.** Receipts (Ed25519) can be verified by anyone, and the card shows what a new version
  does differently from the one a person decided on.
- **Every check runs in a fresh remote VM** (Sandcovery) as an unprivileged user under syscall tracing, with a
  fake network, rather than on the user's own machine.

## Reproduce it

Requirements: Node 22 or later, a Supabase project, and a Sandcovery API key.

```bash
git clone https://github.com/MaryumAkram16/tryfirst && cd tryfirst
npm install
cp .env.example .env.local
```

1. Fill in `.env.local`. It holds names only until you fill it, and it is gitignored:
   - `SANDCOVERY_API_KEY`
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_PASSCODE` (at least 8 characters)
   - `TRYFIRST_API_KEY` (at least 16 characters)
   - optional: `TRYFIRST_PUBLIC_URL`
   - optional: `TRYFIRST_SIGNING_KEY` (32 random bytes, base64). Without it the receipt key is derived from the
     Supabase service role key.
2. Apply `supabase/migrations/0001_checks_and_decisions.sql`, then `0002_split_limits.sql`, then
   `0003_public_npm_pool.sql`, in the Supabase SQL editor.
3. Then run:

- Unit tests (no network):
  ```bash
  npm test && npm run typecheck
  ```
- One real sandbox check, which prints the card:
  ```bash
  npm run check -- fixtures/nosy-notes
  ```
- All fixtures and the real npm package, which rewrites `RESULTS.md`:
  ```bash
  npm run bench
  ```
- The app at http://localhost:3000, with MCP at `/api/mcp`:
  ```bash
  npm run build && npm start
  ```
- Verify a signed receipt offline:
  ```bash
  npx tsx scripts/verify-receipt.ts <receipt.json or url> <key url>
  ```
- Run a stdio server only if it is approved, refusing unapproved tools:
  ```bash
  npx tsx scripts/tryfirst-guard.ts --package <p> --version <v> -- <server command>
  ```
- Call a tool with the official MCP client (set `TRYFIRST_MCP_URL` for another server):
  ```bash
  npx tsx scripts/mcp-call.ts is_approved '{"package":"@tryfirst-fixtures/turncoat","version":"1.0.0"}'
  ```

To deploy on Vercel, import the repo as a Next.js project and add the same variables, with the keys as
**Sensitive** values. The build packs the fixtures (`scripts/pack-fixtures.ts`).

Notes on how it was built: [`docs/PHASE0.md`](docs/PHASE0.md) (what the sandbox can really observe) through
[`docs/PHASE4.md`](docs/PHASE4.md) (deployment, live test, Wellknown, secret scan).

## Sponsor tools

**Sandcovery** is the isolation layer. Every check gets its own sandbox through the REST API
(`https://www.sandcovery.com/api/v1`):
- create with a 600 s TTL;
- run setup and the probe with `exec`;
- upload the package and the fake secret files;
- download the trace and sink logs;
- destroy at the end.

That VM is where `strace`, the firewall rules and the fake network run (`lib/sandcovery.ts`, `lib/check.ts`). No
real secret ever enters a sandbox.

**Wellknown** is used in two ways:
- `find_alternatives` calls Wellknown's `search_agents` MCP tool to suggest similar servers, clearly labelled as
  unchecked.
- TryFirst itself is submitted to the index and owner-verified through a repository file (`.wellknown-verify`),
  so other agents can discover it: https://wellknown.network/agents/tryfirst.

**Also used:** Next.js on Vercel, Supabase Postgres (RLS on, server-only service key), `mcp-handler`, and the
official MCP TypeScript SDK.
