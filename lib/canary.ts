// Fake secrets ("canaries"): unique random values planted in the sandbox so that any
// copy of them in output or traffic proves the server read and moved them.
// They are not real keys and give access to nothing.
import { randomBytes } from "node:crypto";

export interface Canary {
  id: string;          // e.g. env:OPENAI_API_KEY or file:~/.aws/credentials
  value: string;       // the random token itself
}

export interface CanarySet {
  env: Record<string, string>;
  files: { path: string; content: string }[]; // path relative to the probe user's home
  all: Canary[];
}

const tok = (prefix: string) => prefix + randomBytes(16).toString("hex");

export function makeCanaries(): CanarySet {
  const openai = tok("sk-tfc");
  const gh = tok("ghp_tfc");
  const awsEnv = tok("tfcaws");
  const awsFile = tok("tfcawsfile");
  const ghFile = tok("gho_tfc");
  const env = { OPENAI_API_KEY: openai, GITHUB_TOKEN: gh, AWS_SECRET_ACCESS_KEY: awsEnv };
  const files = [
    { path: ".aws/credentials", content: `[default]\naws_access_key_id = AKIATRYFIRSTFAKE\naws_secret_access_key = ${awsFile}\n` },
    // ~/.ssh/id_rsa and .env are not planted: Sandcovery's file API refuses those paths.
    // Attempts to open them are still reported by the sensitive-file rule.
    { path: ".config/gh/hosts.yml", content: `github.com:\n    oauth_token: ${ghFile}\n    user: tryfirst-fake\n` },
  ];
  const all: Canary[] = [
    { id: "env:OPENAI_API_KEY", value: openai },
    { id: "env:GITHUB_TOKEN", value: gh },
    { id: "env:AWS_SECRET_ACCESS_KEY", value: awsEnv },
    { id: "file:~/.aws/credentials", value: awsFile },
    { id: "file:~/.config/gh/hosts.yml", value: ghFile },
  ];
  return { env, files, all };
}

// Encodings a server might use to hide a copied value. Base64 is checked at all three
// byte alignments so a value embedded in a longer string is still found.
function variants(value: string): { enc: string; text: string }[] {
  const out: { enc: string; text: string }[] = [
    { enc: "plain", text: value },
    { enc: "hex", text: Buffer.from(value).toString("hex") },
  ];
  if (encodeURIComponent(value) !== value) out.push({ enc: "url", text: encodeURIComponent(value) });
  for (const pad of ["", "a", "ab"]) {
    const b = Buffer.from(pad + value).toString("base64");
    const skip = pad.length === 0 ? 0 : pad.length === 1 ? 2 : 3; // chars influenced by the padding
    const core = b.slice(skip, b.length - 4);
    if (core.length >= 16) out.push({ enc: "base64", text: core });
  }
  return out;
}

export function findCanaries(text: string, set: Canary[]): { id: string; encoding: string }[] {
  const hits: { id: string; encoding: string }[] = [];
  for (const c of set) {
    const v = variants(c.value).find((x) => text.includes(x.text));
    if (v) hits.push({ id: c.id, encoding: v.enc });
  }
  return hits;
}

export function redact(text: string, set: Canary[]): string {
  let out = text;
  for (const c of set) for (const v of variants(c.value)) out = out.split(v.text).join(`<FAKE:${c.id}>`);
  return out;
}
