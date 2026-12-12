"use server";
// Public home page: start a check of a built-in fixture, or of a public npm package that passes
// checkNpmPackage (size, exact version, runnable entry). Never accepts URLs.
import { after } from "next/server";
import { redirect } from "next/navigation";
import { FIXTURE_SCOPE, listFixtures } from "@/lib/fixtures";
import { checkNpmPackage, latestVersion } from "@/lib/npm-registry";
import { checkServer, runQueuedCheck, ToolError } from "@/lib/service";

export async function runFixtureCheck(formData: FormData) {
  const id = String(formData.get("fixture") ?? "");
  if (!listFixtures().includes(id)) redirect("/?e=unknown");
  const at = id.lastIndexOf("@");
  let target: string;
  try {
    const r = await checkServer({ pkg: id.slice(0, at), version: id.slice(at + 1), hasKey: false, origin: "" });
    if (r.startBackground) after(() => runQueuedCheck(r.check.id));
    target = `/checks/${r.check.id}${r.reused ? "?reused=1" : ""}`;
  } catch (e) {
    if (e instanceof ToolError) target = `/?e=${e.code}`;
    else { console.error(e); target = "/?e=error"; }
  }
  redirect(target);
}

export type NpmFormState = { error?: string; latest?: string | null; name?: string; version?: string };

export async function runNpmCheck(_prev: NpmFormState, formData: FormData): Promise<NpmFormState> {
  const rawName = String(formData.get("package") ?? "").slice(0, 300);
  const rawVersion = String(formData.get("version") ?? "").slice(0, 100);
  const echo = { name: rawName, version: rawVersion };
  if (rawName.trim().startsWith(FIXTURE_SCOPE)) {
    return { ...echo, error: "Built-in test servers have their own Run check buttons above." };
  }
  const v = await checkNpmPackage(rawName, rawVersion);
  if (!v.ok) return { ...echo, error: v.message, latest: v.latest ?? null };
  let target: string;
  try {
    const r = await checkServer({ pkg: v.name, version: v.version, hasKey: false, origin: "", publicNpm: true });
    if (r.startBackground) after(() => runQueuedCheck(r.check.id));
    target = `/checks/${r.check.id}${r.reused ? "?reused=1" : ""}`;
  } catch (e) {
    if (e instanceof ToolError) return { ...echo, error: e.message, latest: v.latest };
    console.error(e);
    return { ...echo, error: "Something went wrong while starting the check. Nothing was run." };
  }
  redirect(target);
}

// Suggestion only: the latest version on npm for a package name, or null.
export async function suggestLatest(name: string): Promise<string | null> {
  return latestVersion(String(name).slice(0, 300));
}
