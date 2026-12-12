// Live progress of a running check, read from the timings the background run writes to its row
// after every step (see runCheck's onProgress). Nothing here is estimated from a timer: a step is
// "done" only when the run reported it.
export interface ProgressStep { key: string; label: string; detail: string; state: "done" | "active" | "waiting"; seconds: number | null }

const STEPS: { key: string; until: string[]; label: string; detail: string }[] = [
  { key: "sandbox", until: ["sandbox_ready"], label: "Creating the sandbox", detail: "A fresh, throwaway Sandcovery machine with a short time limit." },
  { key: "install", until: ["setup_done", "package_ready"], label: "Installing the package", detail: "Tracing and the fake network are set up; the exact version is installed with install scripts off." },
  { key: "secrets", until: ["secrets_planted"], label: "Planting fake secrets", detail: "Fake API keys and credential files that give access to nothing." },
  { key: "tools", until: ["probe_done"], label: "Calling the tools", detail: "The server starts with the network cut off, lists its tools and answers one call to each." },
  { key: "analyse", until: ["collected", "total"], label: "Analysing", detail: "The trace and the fake network log are compared with what the server claims." },
];

export function progressSteps(status: string, timings: Record<string, number> | null | undefined): ProgressStep[] {
  const t = timings ?? {};
  let activeSet = false;
  let prevEnd = 0;
  return STEPS.map((s) => {
    const end = s.until.map((k) => t[k]).every((v) => typeof v === "number") ? Math.max(...s.until.map((k) => t[k])) : null;
    let state: ProgressStep["state"];
    if (end !== null) state = "done";
    else if (!activeSet && status === "running") { state = "active"; activeSet = true; }
    else state = "waiting";
    const seconds = end !== null ? Math.max(0, Math.round((end - prevEnd) / 1000)) : null;
    if (end !== null) prevEnd = end;
    return { key: s.key, label: s.label, detail: s.detail, state, seconds };
  });
}
