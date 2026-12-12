// Make untrusted text (tool descriptions, paths, server output) safe to show and hard to misread.
// React already escapes HTML. This also makes invisible and direction-changing characters visible
// and caps the length, so hidden text cannot hide in plain sight on the approval page.
const INVISIBLE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ￰-￻]|[\u{E0000}-\u{E0FFF}]/gu;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

export function visible(s: unknown, max = 2000): string {
  let t = typeof s === "string" ? s : JSON.stringify(s) ?? "";
  t = t
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, (c) => `⟦U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟧`)
    .replace(INVISIBLE, (c) => `⟦U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}⟧`);
  const chars = [...t];
  if (chars.length > max) t = chars.slice(0, max).join("") + ` … (${chars.length - max} more characters not shown)`;
  return t;
}
