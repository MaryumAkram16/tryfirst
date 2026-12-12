// Pack every fixture into fixtures-dist/ so the server can run them without npm at runtime.
import { mkdirSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { packDirectory } from "../lib/package";

const OUT = "fixtures-dist";
mkdirSync(OUT, { recursive: true });
const dirs: string[] = [];
for (const name of readdirSync("fixtures")) {
  const d = path.join("fixtures", name);
  if (name.startsWith("_") || !statSync(d).isDirectory()) continue;
  if (existsSync(path.join(d, "package.json"))) dirs.push(d);
  else for (const v of readdirSync(d)) if (existsSync(path.join(d, v, "package.json"))) dirs.push(path.join(d, v));
}
const index: Record<string, { file: string; integrity: string; manifest: Record<string, unknown> }> = {};
for (const d of dirs) {
  const p = packDirectory(d);
  const file = `${p.name.replace("@", "").replace("/", "__")}-${p.version}.tgz`;
  writeFileSync(path.join(OUT, file), p.tarball);
  index[`${p.name}@${p.version}`] = { file, integrity: p.integrity, manifest: p.manifest };
  console.log(`packed ${p.name}@${p.version} ${p.integrity.slice(0, 20)}…`);
}
writeFileSync(path.join(OUT, "index.json"), JSON.stringify(index, null, 2));
