// Run one check and print the permission card.
// usage: npm run check -- fixtures/nosy-notes      or      npm run check -- npm:<package>@<version>
import { runCheck, type Source } from "../lib/check";
import { renderCardMarkdown } from "../lib/render";

const arg = process.argv[2];
if (!arg) { console.error("usage: npm run check -- <fixture dir | npm:name@version>"); process.exit(2); }
let source: Source;
if (arg.startsWith("npm:")) {
  const spec = arg.slice(4);
  const at = spec.lastIndexOf("@");
  if (at <= 0) { console.error("give an exact version: npm:name@1.2.3"); process.exit(2); }
  source = { kind: "npm", name: spec.slice(0, at), version: spec.slice(at + 1) };
} else source = { kind: "dir", dir: arg };
const r = await runCheck(source, { log: (m) => console.error(`[check] ${m}`) });
console.log(renderCardMarkdown(r.card));
console.error(`[check] timings ms: ${JSON.stringify(r.timings)}`);
