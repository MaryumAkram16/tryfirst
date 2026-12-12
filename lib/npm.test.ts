import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNpmPackage, looksLikeUrl, MAX_UNPACKED_BYTES, splitSpec } from "./npm-registry";

const packuments: Record<string, unknown> = {
  "https://registry.npmjs.org/ok-server": {
    "dist-tags": { latest: "1.2.0" },
    versions: {
      "1.2.0": { name: "ok-server", version: "1.2.0", bin: { "ok-server": "dist/index.js" }, dist: { unpackedSize: 50_000 } },
      "1.1.0": { name: "ok-server", version: "1.1.0", main: "index.js", dist: { unpackedSize: MAX_UNPACKED_BYTES + 1 } },
      "1.0.0": { name: "ok-server", version: "1.0.0", dist: { unpackedSize: 1000 } },
      "0.9.0": { name: "ok-server", version: "0.9.0", main: "index.js", dist: {} },
    },
  },
  "https://registry.npmjs.org/@scope%2Fthing": {
    "dist-tags": { latest: "2.0.0" },
    versions: { "2.0.0": { name: "@scope/thing", version: "2.0.0", main: "index.js", dist: { unpackedSize: 10 } } },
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
