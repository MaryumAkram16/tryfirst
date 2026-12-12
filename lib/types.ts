// Shared types for a TryFirst check.

export interface ToolDef {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export interface FileEvent { pid: number; syscall: string; path: string; write: boolean; result: string; line: string }
export interface ProcEvent { pid: number; path: string; argv: string[]; line: string }
export interface NetEvent { pid: number; syscall: string; family: string; address: string; port: number; result: string; line: string }
export interface DnsEvent { pid: number; name: string; line: string }
export interface SendEvent { pid: number; syscall: string; socket: string; data: string; line: string }

export interface Trace {
  files: FileEvent[];
  procs: ProcEvent[];
  net: NetEvent[];
  dns: DnsEvent[];
  sends: SendEvent[];
  lines: number;
}

export interface SinkEvent { kind: "dns" | "tcp" | "sink_ready"; name?: string; qtype?: number; from_port?: number; bytes?: number; data?: string }

export interface ProbeResult {
  ok: boolean;
  serverInfo?: { name?: string; version?: string };
  tools: ToolDef[];
  calls: { name: string; input: unknown; response?: unknown; error?: string }[];
  stderr: string;
  errors: string[];
  exit?: { code: number | null; sig: string | null };
}

export type Level = "BLOCK" | "WARN" | "INFO";

export interface Finding {
  level: Level;
  rule: string;
  title: string;
  evidence: string[];
}

export interface Claim { tool: string; description: string }

// What happened when the probe called one tool. "unknown": an older card that did not record it.
export interface CallOutcome { tool: string; outcome: "answered" | "timeout" | "error" | "not called" | "unknown"; error?: string }

export type Recommendation = "BLOCK recommended" | "Review warnings" | "No issues observed" | "Check incomplete";

export interface PermissionCard {
  package: string;
  version: string;
  fingerprint: string;
  recommendation: Recommendation;
  claimed: Claim[];
  declared: { network: string[]; files: string[] };
  observed: {
    files: string[];
    network: string[];
    dns: string[];
    processes: string[];
    secretsSeen: string[];
  };
  findings: Finding[];
  notTested: string[];
  incomplete: string[];
  // Added after the first cards were stored, so older cards do not have it (see toolCalls()).
  calls?: CallOutcome[];
}
