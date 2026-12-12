// Minimal Sandcovery REST client (https://www.sandcovery.com/docs/api.md).
// Uses fetch so it runs on Node 22. The TypeScript SDK @sandcovery/sdk needs Node >= 24.14.
// The key is read from SANDCOVERY_API_KEY and never logged.
import { randomUUID } from "node:crypto";

const API = "https://www.sandcovery.com/api/v1";

export interface ExecResult {
  exit_code: number;
  stdout: string;
  stderr: string;
  duration_ms?: number;
}

export interface SandboxInfo {
  id: string;
  status: string;
  slug?: string | null;
  provider?: string | null;
  expires_at?: string;
  end_reason?: unknown;
}

export class SandcoveryError extends Error {
  constructor(message: string, public status: number, public body: unknown) {
    super(message);
  }
}

function key(): string {
  // In the cloud dev container the proxy injects the real key; any placeholder works there.
  return process.env.SANDCOVERY_API_KEY || "proxy-injected";
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const isBytes = body instanceof Uint8Array;
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${key()}`,
      ...(body !== undefined && !isBytes ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : isBytes ? Buffer.from(body as Uint8Array) : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown;
  try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) {
    const short = typeof json === "string" ? json.slice(0, 300) : JSON.stringify(json).slice(0, 500);
    throw new SandcoveryError(`${method} ${path} -> ${res.status} ${short}`, res.status, json);
  }
  return json as T;
}

export class Sandbox {
  private constructor(public info: SandboxInfo) {}

  get id() { return this.info.id; }

  static async create(opts: { slug?: string; ttlSeconds: number }): Promise<Sandbox> {
    const created = await call<SandboxInfo>(
      "POST", "/sandboxes",
      { slug: opts.slug ?? "sandcovery/2x4", ttl_seconds: opts.ttlSeconds },
      { "Idempotency-Key": randomUUID() },
    );
    const sbx = new Sandbox(created);
    for (let i = 0; i < 90 && sbx.info.status !== "running"; i++) {
      if (sbx.info.status === "failed" || sbx.info.status === "destroyed") {
        throw new Error(`sandbox ${sbx.id} ${sbx.info.status}: ${JSON.stringify(sbx.info.end_reason)}`);
      }
      await new Promise((r) => setTimeout(r, 2000));
      sbx.info = await call<SandboxInfo>("GET", `/sandboxes/${sbx.id}`);
    }
    if (sbx.info.status !== "running") throw new Error(`sandbox ${sbx.id} did not start`);
    return sbx;
  }

  exec(command: string, opts: { env?: Record<string, string>; timeoutSeconds?: number; cwd?: string } = {}): Promise<ExecResult> {
    return call<ExecResult>("POST", `/sandboxes/${this.id}/exec`, {
      command,
      timeout_seconds: opts.timeoutSeconds ?? 120,
      ...(opts.env ? { env: opts.env } : {}),
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
    });
  }

  async writeFile(path: string, content: string | Uint8Array): Promise<void> {
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    await call("PUT", `/sandboxes/${this.id}/files/content?path=${encodeURIComponent(path)}`, bytes, {
      "Content-Type": "application/octet-stream",
    });
  }

  async readFile(path: string): Promise<string | null> {
    const res = await fetch(`${API}/sandboxes/${this.id}/files/content?path=${encodeURIComponent(path)}`, {
      headers: { Authorization: `Bearer ${key()}` },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new SandcoveryError(`GET file ${path} -> ${res.status}`, res.status, await res.text());
    return await res.text();
  }

  async destroy(): Promise<string> {
    await call("DELETE", `/sandboxes/${this.id}`);
    const s = await call<SandboxInfo>("GET", `/sandboxes/${this.id}`);
    return s.status;
  }
}
