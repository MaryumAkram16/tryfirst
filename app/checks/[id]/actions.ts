"use server";
// Approve / Block. Needs ADMIN_PASSCODE: entered once, then an httpOnly, SameSite=Strict cookie
// holds an HMAC derived from it. The fingerprint comes from the stored check, never from the form.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, ADMIN_COOKIE_MAX_AGE, adminConfigured, adminToken, adminTokenValid, passcodeMatches } from "@/lib/auth";
import { db } from "@/lib/db";
import { recordDecision, ToolError } from "@/lib/service";

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function checkId(formData: FormData): string {
  const id = String(formData.get("check_id") ?? "");
  if (!ID_RE.test(id)) redirect("/");
  return id;
}

export async function unlockAdmin(formData: FormData) {
  const id = checkId(formData);
  if (!adminConfigured()) redirect(`/checks/${id}?auth=off`);
  const passcode = String(formData.get("passcode") ?? "");
  if (!passcodeMatches(passcode)) {
    await new Promise((r) => setTimeout(r, 1500)); // slow down guessing
    redirect(`/checks/${id}?auth=wrong`);
  }
  (await cookies()).set(ADMIN_COOKIE, adminToken()!, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/", maxAge: ADMIN_COOKIE_MAX_AGE,
  });
  redirect(`/checks/${id}`);
}

export async function lockAdmin(formData: FormData) {
  const id = checkId(formData);
  (await cookies()).delete(ADMIN_COOKIE);
  redirect(`/checks/${id}`);
}

export async function decide(formData: FormData) {
  const id = checkId(formData);
  if (!adminTokenValid((await cookies()).get(ADMIN_COOKIE)?.value)) redirect(`/checks/${id}?auth=required`);
  const decision = formData.get("decision") === "approve" ? "approve" : "block";
  if (decision === "approve") {
    const row = await db.getCheck(id);
    if (row?.recommendation === "BLOCK recommended" && formData.get("confirm") !== "yes") redirect(`/checks/${id}?e=confirm`);
  }
  let target = `/checks/${id}?decided=${decision}`;
  try {
    await recordDecision(id, decision);
  } catch (e) {
    if (!(e instanceof ToolError)) console.error(e);
    target = `/checks/${id}?e=decision`;
  }
  redirect(target);
}
