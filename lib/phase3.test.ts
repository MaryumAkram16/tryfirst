import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { adminToken, adminTokenValid, passcodeMatches } from "./auth";
import { visible } from "./untrusted";

test("visible() shows hidden characters and caps length", () => {
  assert.equal(visible("a‮b​c"), "a⟦U+202E⟧b⟦U+200B⟧c");
  assert.equal(visible("x\u0007y"), "x⟦U+0007⟧y");
  assert.equal(visible("tag\u{E0041}"), "tag⟦U+E0041⟧");
  assert.equal(visible("line1\r\nline2"), "line1\nline2");
  assert.match(visible("abcdef", 3), /^abc … \(3 more characters not shown\)$/);
  assert.equal(visible("<script>alert(1)</script>"), "<script>alert(1)</script>"); // React escapes it as text
});

test("admin passcode and cookie token", () => {
  const old = process.env.ADMIN_PASSCODE;
  try {
    delete process.env.ADMIN_PASSCODE;
    assert.equal(passcodeMatches("anything"), false);
    assert.equal(adminToken(), null);
    process.env.ADMIN_PASSCODE = "short";
    assert.equal(passcodeMatches("short"), false, "passcodes under 8 characters are refused");
    process.env.ADMIN_PASSCODE = "correct horse battery";
    assert.equal(passcodeMatches("correct horse battery"), true);
    assert.equal(passcodeMatches("correct horse batter"), false);
    assert.equal(passcodeMatches(""), false);
    const t = adminToken()!;
    assert.notEqual(t, process.env.ADMIN_PASSCODE);
    assert.equal(adminTokenValid(t), true);
    assert.equal(adminTokenValid(undefined), false);
    assert.equal(adminTokenValid(t.slice(0, -1) + (t.endsWith("0") ? "1" : "0")), false);
    process.env.ADMIN_PASSCODE = "a different passcode";
    assert.equal(adminTokenValid(t), false, "changing the passcode voids old cookies");
  } finally {
    if (old === undefined) delete process.env.ADMIN_PASSCODE; else process.env.ADMIN_PASSCODE = old;
  }
});

test('no UI text says "Safe"', () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|css)$/.test(f)) files.push(p); } };
  walk(path.join(process.cwd(), "app"));
  files.push(path.join(process.cwd(), "lib", "rules.ts"), path.join(process.cwd(), "lib", "render.ts"));
  for (const f of files) {
    const src = readFileSync(f, "utf8").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(src, /\bsafe\b/i, `${f} contains the word "safe"`);
  }
});

test("pages never render server text as HTML", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of walk(path.join(process.cwd(), "app")).filter((f) => f.endsWith(".tsx"))) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /dangerouslySetInnerHTML/, f);
  }
});
