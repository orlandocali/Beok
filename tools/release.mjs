import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const match = args.length === 1 && /^--env=(staging|production|both)$/.exec(args[0]);
if (!match) throw new Error("Usage: node tools/release.mjs --env=staging|production|both");

const environments = match[1] === "both" ? ["staging", "production"] : [match[1]];
for (const env of environments) {
  const result = spawnSync(process.execPath, [path.join(root, "tools", "package.mjs"), `--env=${env}`], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Packaging failed for ${env}`);
}
