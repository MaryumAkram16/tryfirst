"use server";
// Public demo: start a check of a built-in fixture. Never accepts arbitrary packages.
import { after } from "next/server";
import { redirect } from "next/navigation";
import { listFixtures } from "@/lib/fixtures";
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
