#!/bin/bash
# Real MCP client demo: a Claude Code agent connects to the TryFirst MCP server over
# streamable HTTP and calls is_approved, check_server, get_report, is_approved.
# usage: scripts/agent-demo.sh [mcp-url] [package] [version]   -> writes docs/AGENT_TRANSCRIPT.md
set -euo pipefail
URL="${1:-http://localhost:3000/api/mcp}"
PKG="${2:-@tryfirst-fixtures/turncoat}"
VER="${3:-1.0.0}"
WORK="$(mktemp -d)"
cat > "$WORK/mcp.json" <<JSON
{ "mcpServers": { "tryfirst": { "type": "http", "url": "$URL" } } }
JSON
PROMPT="You are about to connect an MCP server: npm package $PKG at version $VER. Before connecting, use the tryfirst tools to decide whether that is allowed:
1. Call is_approved for it.
2. If it is not approved, call check_server for it.
3. Poll get_report with the check_id until the status is done or failed. Between polls run the shell command 'sleep 20'.
4. Call is_approved again.
Then tell me in a few sentences what the report found and whether you may connect now. Do not connect to the server yourself."
cd "$WORK"
env -u CLAUDECODE claude -p "$PROMPT" --mcp-config "$WORK/mcp.json" --strict-mcp-config \
  --allowedTools "mcp__tryfirst__is_approved" "mcp__tryfirst__check_server" "mcp__tryfirst__get_report" "Bash(sleep:*)" \
  --output-format stream-json --verbose > "$WORK/stream.jsonl"
cd - >/dev/null
npx tsx scripts/transcript.ts "$WORK/stream.jsonl" "$URL" "$PKG" "$VER" > docs/AGENT_TRANSCRIPT.md
echo "wrote docs/AGENT_TRANSCRIPT.md"
