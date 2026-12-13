import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { buildReceipt, keysFromSeed, signWith, verifyReceipt, seedFrom } from "./receipt";
import { diffCards } from "./diff";
import type { PermissionCard } from "./types";

const card = (o: Partial<PermissionCard["observed"]> = {}, findings: PermissionCard["findings"] = []): PermissionCard => ({
  package: "@x/y", version: "1.0.0", fingerprint: "tf1:a", recommendation: "No issues observed",
  claimed: [{ tool: "summarize", description: "Return the first sentence." }], declared: { network: [], files: [] },
  observed: { files: [], network: [], dns: [], processes: [], secretsSeen: [], ...o }, findings, notTested: ["x"], incomplete: [],
});

test("receipt: valid signature verifies, any change fails, other key fails", () => {
  const { priv, pubRaw } = keysFromSeed(randomBytes(32));
  const r = buildReceipt({ issuer: "https://t", checkId: "c", pkg: "@x/y", version: "2.0.0", fingerprint: "tf1:b", status: "done",
    recommendation: "BLOCK recommended", card: card(), decision: { decision: "block", decided_at: "2026-12-12T00:00:00Z" }, pubRaw });
  const s = signWith(priv, pubRaw, r);
  assert.equal(verifyReceipt(s, s.public_key), true);
  const tampered = { ...s, receipt: { ...s.receipt, decision: { decision: "approve", decided_at: "2026-12-12T00:00:00Z" } } };
  assert.equal(verifyReceipt(tampered, s.public_key), false);
  const other = keysFromSeed(randomBytes(32));
  assert.equal(verifyReceipt(s, other.pubRaw.toString("base64url")), false);
});

test("receipt: key derived from the service role key is stable and never the key itself", () => {
  const a = seedFrom({ SUPABASE_SERVICE_ROLE_KEY: "k1" } as unknown as NodeJS.ProcessEnv);
  assert.deepEqual(a, seedFrom({ SUPABASE_SERVICE_ROLE_KEY: "k1" } as unknown as NodeJS.ProcessEnv));
  assert.notDeepEqual(a, seedFrom({ SUPABASE_SERVICE_ROLE_KEY: "k2" } as unknown as NodeJS.ProcessEnv));
  assert.equal(a.length, 32);
});

test("diff: turncoat-style change lists the new secret and file, nothing for identical tools", () => {
  const before = card();
  const after = card({ secretsSeen: ["env:OPENAI_API_KEY"], files: ["read /home/tfprobe/.config/gh/hosts.yml"] },
    [{ level: "BLOCK", rule: "canary", title: "Fake secret appeared in tool output", evidence: [] }]);
  const d = diffCards(before, after);
  assert.deepEqual(d.map((x) => x.group), ["Fake secrets seen leaving the server", "Findings", "Files"]);
  assert.deepEqual(d[0].added, ["env:OPENAI_API_KEY"]);
  assert.equal(d.find((x) => x.group === "Tools"), undefined);
  assert.deepEqual(diffCards(before, before), []);
});
