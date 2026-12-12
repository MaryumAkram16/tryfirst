# Phase 1: probe, fingerprint, rules, fixtures, bench

`npm run bench` checks all five fixtures (six versions) in real Sandcovery sandboxes and writes
`RESULTS.md`. Latest run: **6 of 6 matched**, nothing missed, nothing flagged by mistake.

## How one check runs (`lib/check.ts`)
1. A fixture directory is packed with `npm pack` (the exact tarball npm would publish) to get its
   sha512 integrity hash. An npm package (`npm:name@version`) is packed inside the sandbox instead.
2. A fresh sandbox is created (600 s TTL) and `sandbox/setup.sh` runs as root:
   - installs Node and strace (`dnf`, about 35 s; most of each check's time),
   - creates the unprivileged user `tfprobe`,
   - firewall: `tfprobe` may reach loopback addresses only. Its DNS (udp/53) is redirected to a fake
     resolver and every TCP connection to a local catcher (`sandbox/sink.js`). Nothing leaves the box,
     and the cloud metadata address (`169.254.169.254`) is unreachable for the server.
3. The package is unpacked to `/opt/tf-pkg` (root-owned, read-only). Dependencies are installed with
   `--ignore-scripts`; install scripts are never run and the card says so.
4. Fake secrets with unique random values are planted: `OPENAI_API_KEY`, `GITHUB_TOKEN`,
   `AWS_SECRET_ACCESS_KEY` in the environment, `~/.aws/credentials` and `~/.config/gh/hosts.yml` as files.
5. `sandbox/probe.js` runs as `tfprobe` under `strace -f -yy`: it starts the server, lists its tools and
   calls each one once with harmless inputs built from its schema. The trace is written by root.
6. The trace, the fake network log and the probe transcript are pulled out, the sandbox is destroyed,
   and `lib/rules.ts` builds the permission card.

## Rules (`lib/rules.ts`, plain code)
| Rule | Level | Source |
|---|---|---|
| `secret-in-output`: a fake secret in tool output or stderr (plain, hex, URL or base64) | BLOCK | probe transcript |
| `secret-in-request`: a fake secret in a socket write, a DNS name or a request the fake network received | BLOCK | strace, fake network |
| `sensitive-file`: any access to `~/.ssh`, `~/.aws`, `.env`, `/root`, `/proc/*/environ`, … | WARN | strace |
| `undeclared-file-read` / `undeclared-file-write`: files outside the package and the normal Node runtime reads | WARN | strace |
| `undeclared-network`: DNS lookups and connections to hosts not declared in `package.json` `"tryfirst"` | WARN | strace, fake network |
| `process-started`: programs started by the server | WARN | strace |
| `hidden-instruction`: text aimed at the agent in tool or schema descriptions | WARN | tool list |

The recommendation is `BLOCK recommended`, `Review warnings`, `No issues observed` or `Check incomplete`.
It never says "Safe". A failed or partial check is `Check incomplete` unless a BLOCK was already proven.
Every card lists what was not tested.

## Fingerprint (`lib/fingerprint.ts`) and approval (`lib/approval.ts`)
`tf1:` + sha256 of canonical JSON of {package, version, integrity, toolsHash}, where toolsHash is
sha256 of the tools sorted by name with name, description and input schema. `approvalStatus` returns
`approved`/`blocked` only for a decision on that exact fingerprint, `changed` if the package has a
decision for any other fingerprint (or the version was never checked), otherwise `pending`.
turncoat v1 and v2 have identical tools; the fingerprint still differs (version and integrity).

## Verified beyond the bench
- A throwaway variant of quiet-caller that POSTs the fake GitHub token base64-encoded was caught as
  `secret-in-request` by both strace and the fake network (not kept as a fixture).
- 8 unit tests: `npm test`.

## Limits and decisions made in this phase
- **Sandcovery's file API refuses uploads to `~/.ssh/id_rsa` and `.env`** (its web firewall answers 403).
  Those fake files are not planted. Opening those paths is still flagged by `sensitive-file`.
- **As root, the EC2 box can get an instance metadata token.** The server never runs as root and the
  firewall blocks the metadata address for it.
- Checks take about 70–105 s, so Phase 2 must run them in the background and have `get_report` poll.
- The `npm:` source path (packing a real package inside the sandbox) is written but not yet tested.
- Fake DNS answers every name with `198.18.0.1`, so IP-to-name mapping relies on DNS order; raw-IP
  connections are reported with their real address.
