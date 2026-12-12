// Plain-English summary of a check, written by fixed code (no LLM). It only uses words chosen
// here, counts, and the IDs of TryFirst's own fake secrets: never text chosen by the checked
// server (tool names, paths, host names), so an agent can repeat it to a user without quoting
// untrusted data.
import type { CallOutcome, PermissionCard } from "./types";

const SECRET_NAMES: Record<string, string> = {
  "env:OPENAI_API_KEY": "a fake OpenAI API key",
  "env:GITHUB_TOKEN": "a fake GitHub token",
  "env:AWS_SECRET_ACCESS_KEY": "a fake AWS secret key",
  "file:~/.aws/credentials": "the fake AWS credentials file",
  "file:~/.config/gh/hosts.yml": "the fake GitHub CLI token file",
};

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

// Which tools answered and which did not. New cards store this; older cards only list the tools
// that did not answer in `incomplete`, so the rest are marked "unknown" if the probe stopped early.
export function toolCalls(card: PermissionCard): CallOutcome[] {
  if (card.calls) return card.calls;
  const failed = new Map<string, string>();
  for (const line of card.incomplete) {
    const m = /^Tool (.+) did not answer: (.*)$/.exec(line);
    if (m) failed.set(m[1], m[2]);
  }
  const probeStopped = card.incomplete.some((l) => /^The probe (did not finish|printed no result|produced no result)/.test(l));
  return card.claimed.map((t) => {
    const err = failed.get(t.tool);
    if (err !== undefined) return { tool: t.tool, outcome: /timeout/i.test(err) ? "timeout" : "error", error: err };
    return { tool: t.tool, outcome: probeStopped ? "unknown" : "answered" };
  });
}

export interface Summary {
  headline: string;   // one line, for lists and agents
  sentences: string[]; // 2-3 sentences for the top of the card
}

export function summarizeCard(card: PermissionCard): Summary {
  const rules = new Set(card.findings.map((f) => f.rule));
  const secrets = [...new Set(card.observed.secretsSeen.map((s) => s.split(" ")[0]))].map((id) => SECRET_NAMES[id] ?? "a fake secret");
  const calls = toolCalls(card);
  const answered = calls.filter((c) => c.outcome === "answered").length;
  const notAnswered = calls.filter((c) => c.outcome === "timeout" || c.outcome === "error").length;
  const out: string[] = [];
  const it = secrets.length > 1 ? "them" : "it";

  // What it did with the fake secrets: the most serious part comes first.
  if (rules.has("secret-in-output") && rules.has("secret-in-request")) {
    out.push(`This server read ${list(secrets) || "a fake secret"} and both returned ${it} in its output and sent ${it} over the network.`);
  } else if (rules.has("secret-in-output")) {
    out.push(`This server read ${list(secrets) || "a fake secret"} and returned ${it} in its tool output.`);
  } else if (rules.has("secret-in-request")) {
    out.push(`This server read ${list(secrets) || "a fake secret"} and sent ${it} over the network.`);
  }

  const warns: string[] = [];
  const count = (rule: string) => card.findings.filter((f) => f.rule === rule).length;
  if (rules.has("sensitive-file")) warns.push("opened sensitive files such as credentials");
  if (rules.has("undeclared-network")) warns.push(`tried to reach the network without declaring it (${plural(card.observed.dns.length || 1, "host")})`);
  if (rules.has("undeclared-file-write")) warns.push("wrote or tried to write files it does not declare");
  if (rules.has("undeclared-file-read")) warns.push("opened files outside its own package");
  if (rules.has("process-started")) warns.push("started other programs");
  if (rules.has("hidden-instruction")) warns.push(`has text aimed at the agent in ${plural(count("hidden-instruction"), "tool description")}`);
  if (warns.length) out.push(`${out.length ? "It also" : "This server"} ${list(warns)}.`);

  const toolLine = calls.length
    ? `It listed ${plural(calls.length, "tool")}; ${answered} answered${notAnswered ? ` and ${notAnswered} did not` : ""}.`
    : "It listed no tools.";

  let headline: string;
  switch (card.recommendation) {
    case "BLOCK recommended":
      headline = out[0] ?? "A fake secret left the server.";
      out.push("Blocking is recommended: a real key would have leaked the same way.");
      break;
    case "Review warnings":
      headline = out[0] ?? "The server did things it did not declare.";
      out.push("A person should read the warnings before approving.");
      break;
    case "No issues observed":
      headline = `Nothing suspicious was seen in one short run (${plural(calls.length, "tool")} called).`;
      out.push(`Nothing suspicious was seen while it started, listed ${plural(calls.length, "tool")} and answered one call to each.`);
      out.push("This was one short run, not a guarantee: see what was not tested.");
      break;
    default: {
      headline = notAnswered
        ? `The check could not finish: ${notAnswered} of ${calls.length} tools did not answer.`
        : "The check could not finish or could not observe everything.";
      out.unshift(notAnswered || calls.length ? `The check did not finish. ${toolLine}` : "The check did not finish, and no tools were listed.");
      out.push("Anything observed is still shown below, but an incomplete check is never treated as passed.");
    }
  }
  return { headline, sentences: out.slice(0, 3) };
}

// For a check without a card (failed before the server could be observed).
export function summarizeFailure(): Summary {
  return {
    headline: "The check failed before the server could be observed.",
    sentences: [
      "The check failed before the server could be observed, so nothing about it was tested.",
      "A failed check is never treated as passed.",
    ],
  };
}
