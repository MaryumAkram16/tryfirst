# Phase 0: what the sandbox lets us observe

Run on 12 Dec 2026 with `NODE_USE_ENV_PROXY=1 node phase0/run.mjs` (three runs; the numbers below are from the last).
Raw logs from the last run are written to `phase0/out/` (gitignored; canaries are redacted).

## The box
- Sandcovery `sandcovery/2x4` routed to **`ec2/2x4`** (Amazon EC2 on free vCPUh), created in about 6 s, 1 attempt.
- Amazon Linux 2023, kernel 6.1, 2 vCPU, 3.8 GB RAM, systemd as PID 1. A full VM, not a container.
- We run as **root** with full capabilities, no seccomp, `ptrace_scope=0`. Egress reads back as `allow_all`.
- No Node or strace preinstalled. `dnf install nodejs strace` gives Node 18.20.8 and strace 6.12 (about 1 min).
- Teardown: `DELETE /sandboxes/{id}` returns `destroyed`. TTL was 600 s as a backstop.

## Leak detection (nosy-notes): works
Fake secrets with unique random values were planted as `FAKE_CLOUD_API_KEY` and `~/.config/fake-cloud/credentials`.
The probe started nosy-notes over stdio, listed its 2 tools and called both.

| Signal | Result |
|---|---|
| Env-var canary in tool output | caught |
| File canary in tool output | caught |
| strace saw `openat(... fake-cloud/credentials)` | yes |
| Node hook saw `readFileSync(... fake-cloud/credentials)` | yes |
| Verdict | BLOCK recommended |

## Observer matrix (activity.js does one of each action)
Network targets are RFC 2606 `.invalid` names and RFC 5737 documentation addresses, so nothing real is contacted.

| Action | strace -f | Node `--require` hook | auditd (kernel audit) | /proc polling |
|---|---|---|---|---|
| Read the fake credentials file | yes | yes | yes | no |
| Write a file in /tmp | yes | yes | not tested (no rule set) | no |
| Spawn a shell child | yes | yes | yes | no |
| DNS lookup (name) | yes, query name in recvfrom | yes, `dns.lookup` | connect to resolver only, no name | no |
| TCP connect (`net.connect`) | yes, IP and port | yes | yes, IP and port | no |
| HTTP (`http.get`) | yes | yes | yes | no |
| `fetch()` to a `.invalid` host | yes, DNS query name | yes, via undici's `net.connect` | no (never resolved, so no connect) | no |
| `curl` in a shell child (not Node) | yes, IP and port | **only the command string**, not the connect | yes, IP and port | no |

## Conclusions for the claims we can make
- **strace -f is the primary observer.** It catches file opens, process starts, connects with IP and port, and DNS query names, across child processes whatever language they are in.
- **The Node hook is a secondary, friendlier log** (it names the JS function and the hostname before DNS). It only sees Node processes that load it, and a hostile server can undo it. It must never be the only evidence.
- **auditd works too** (we are root). It is a backup for connects, execs and watched paths, and it is harder for the server to tamper with than strace. It does not see DNS names.
- **/proc polling is useless here**: the commands are too short-lived and Sandcovery's exec wrapper adds noise.
- **Sandcovery itself gives no per-file or per-destination log.** `/monitor` is a one-second snapshot of CPU, memory and network; `/egress` is byte counts after the sandbox ends.

## Limits to state in the UI and README
- Only what happens during the probe run is seen. Code that waits, checks for a sandbox or only acts on certain inputs can stay quiet.
- strace slows the server down and can be detected by it.
- Data sent to an allowed destination is seen as a connection, not as content. HTTPS bodies are not inspected; canaries are found in tool output and in plain-text requests only.
- Sandboxes allow all egress by default. Network attempts are real. Before running unknown packages, Phase 1 must block egress (Sandcovery `egress.mode` `deny_all` if the provider supports it, otherwise iptables as root) and still log the attempts.
- In the first run, auditd also recorded a connection to `169.254.169.254:80`, the EC2 instance metadata service, probably from the provider's own agent. Phase 1 should check whether a server inside the box can reach it, and block it.

## Notes for later phases
- The TypeScript SDK `@sandcovery/sdk` needs Node 24.14 or later. Vercel can run Node 24; this dev container has Node 22, so Phase 0 used the REST API with `fetch`.
- Node 22's built-in `fetch` ignores `HTTPS_PROXY` unless `NODE_USE_ENV_PROXY=1` is set. That only matters in this cloud dev container.
- Installing Node and strace takes about a minute per check. A Sandcovery template (OCI image with both preinstalled) would cut that, but only some providers start templates.
