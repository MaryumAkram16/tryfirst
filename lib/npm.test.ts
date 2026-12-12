import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNpmPackage, looksLikeUrl, MAX_UNPACKED_BYTES, splitSpec } from "./npm-registry";

const packuments: Record<string, unknown> = {
  "https://registry.npmjs.org/ok-server": {
    "dist-tags": { latest: "1.2.0" },
    versions: {
      "1.2.0": { name: "ok-server", version: "1.2.0", bin: { "ok-server": "dist/index.js" }, dependencies: { "@modelcontextprotocol/sdk": "^1.0.0" }, dist: { unpackedSize: 50_000 } },
      "1.1.0": { name: "ok-server", version: "1.1.0", main: "index.js", dist: { unpackedSize: MAX_UNPACKED_BYTES + 1 } },
      "1.0.0": { name: "ok-server", version: "1.0.0", dist: { unpackedSize: 1000 } },
      "0.9.0": { name: "ok-server", version: "0.9.0", main: "index.js", dist: {} },
    },
  },
  "https://registry.npmjs.org/@scope%2Fthing": {
    "dist-tags": { latest: "2.0.0" },
    versions: { "2.0.0": { name: "@scope/thing", version: "2.0.0", main: "index.js", keywords: ["MCP-Server"], dist: { unpackedSize: 10 } } },
  },
  // Real shapes: lodash (a library with "main", no MCP dependency, keywords modules/stdlib/util) and
  // an official server that depends on the split SDK package @modelcontextprotocol/server.
  "https://registry.npmjs.org/lodash": {
    "dist-tags": { latest: "4.18.1" },
    versions: { "4.18.1": { name: "lodash", version: "4.18.1", main: "lodash.js", keywords: ["modules", "stdlib", "util"], dist: { unpackedSize: 1_413_741 } } },
  },
  "https://registry.npmjs.org/@modelcontextprotocol%2Fserver-memory": {
    "dist-tags": { latest: "2.2.3" },
    versions: { "2.2.3": { name: "@modelcontextprotocol/server-memory", version: "2.2.3", bin: { "mcp-server-memory": "dist/index.js" },
      dependencies: { "@modelcontextprotocol/node": "^2.0.0", "@modelcontextprotocol/server": "^2.0.0" }, dist: { unpackedSize: 143_377 } } },
  },
  "https://registry.npmjs.org/plain-tool": {
    "dist-tags": { latest: "1.0.0" },
    versions: { "1.0.0": { name: "plain-tool", version: "1.0.0", bin: "cli.js", dependencies: { "left-pad": "1.0.0" }, dist: { unpackedSize: 100 } } },
  },
  "https://registry.npmjs.org/weather-mcp": {
    "dist-tags": { latest: "0.1.0" },
    versions: { "0.1.0": { name: "weather-mcp", version: "0.1.0", main: "index.js", dist: { unpackedSize: 100 } } },
  },
};

function withRegistry(fn: () => Promise<void>) {
  return async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string | URL) => {
      const body = packuments[String(url)];
      return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("{}", { status: 404 });
    }) as typeof fetch;
    try { await fn(); } finally { globalThis.fetch = real; }
  };
}

test("splitSpec and looksLikeUrl", () => {
  assert.deepEqual(splitSpec(" @scope/thing@2.0.0 ", ""), { name: "@scope/thing", version: "2.0.0" });
  assert.deepEqual(splitSpec("ok-server", "v1.2.0"), { name: "ok-server", version: "1.2.0" });
  assert.deepEqual(splitSpec("@scope/thing", ""), { name: "@scope/thing", version: "" });
  assert.ok(looksLikeUrl("https://example.com/mcp"));
  assert.ok(!looksLikeUrl("@scope/thing"));
});

test("checkNpmPackage accepts a valid package and refuses the rest", withRegistry(async () => {
  const ok = await checkNpmPackage("ok-server", "1.2.0");
  assert.equal(ok.ok, true);
  const scoped = await checkNpmPackage("@scope/thing@2.0.0", "");
  assert.equal(scoped.ok, true);

  const code = async (n: string, v: string) => { const r = await checkNpmPackage(n, v); return r.ok ? "ok" : r.code; };
  assert.equal(await code("https://example.com/mcp", ""), "url");
  assert.equal(await code("Not A Name", "1.0.0"), "name");
  assert.equal(await code("does-not-exist-tf", "1.0.0"), "not_found");
  assert.equal(await code("ok-server", ""), "version");
  assert.equal(await code("ok-server", "^1.2.0"), "version");
  assert.equal(await code("ok-server", "latest"), "version");
  assert.equal(await code("ok-server", "3.0.0"), "no_version");
  assert.equal(await code("ok-server", "1.1.0"), "too_big");
  assert.equal(await code("ok-server", "1.0.0"), "no_entry");
  assert.equal(await code("ok-server", "0.9.0"), "no_size");

  const missing = await checkNpmPackage("ok-server", "");
  assert.ok(!missing.ok && missing.latest === "1.2.0" && /latest on npm is 1\.2\.0/.test(missing.message));
}));

test("only MCP servers are accepted: lodash is refused", withRegistry(async () => {
  const lodash = await checkNpmPackage("lodash", "4.18.1");
  assert.equal(lodash.ok, false);
  assert.ok(!lodash.ok && lodash.code === "not_mcp");
  assert.ok(!lodash.ok && lodash.message === "This doesn't look like an MCP server. TryFirst only checks MCP servers.");

  const plain = await checkNpmPackage("plain-tool", "1.0.0");
  assert.ok(!plain.ok && plain.code === "not_mcp");

  assert.equal((await checkNpmPackage("@modelcontextprotocol/server-memory", "2.2.3")).ok, true); // @modelcontextprotocol/* dependency
  assert.equal((await checkNpmPackage("ok-server", "1.2.0")).ok, true); // depends on @modelcontextprotocol/sdk
  assert.equal((await checkNpmPackage("weather-mcp", "0.1.0")).ok, true); // "mcp" in the name
  assert.equal((await checkNpmPackage("@scope/thing", "2.0.0")).ok, true); // "mcp" in a keyword
}));
