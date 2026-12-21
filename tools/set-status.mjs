import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [code, status, ...extra] = process.argv.slice(2);
const configPath = path.join(root, "site.config.json");
const config = JSON.parse(await readFile(configPath, "utf8"));
if (extra.length || !Object.hasOwn(config.locales, code) || !["draft", "preview", "reviewed"].includes(status)) {
  throw new Error("Usage: node tools/set-status.mjs <locale> <draft|preview|reviewed>");
}
if (status === "reviewed") {
  const signoffPath = path.join(root, "review", `${code}.signoff.json`);
  let signoff;
  try {
    signoff = JSON.parse(await readFile(signoffPath, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read valid sign-off for ${code}: ${error.message}`);
  }
  for (const key of ["reviewer", "role", "date", "scope", "notes"]) {
    if (typeof signoff[key] !== "string" || !signoff[key].trim()) {
      throw new Error(`Sign-off field ${key} must be a non-empty string`);
    }
  }
  if (signoff.scope !== "full page" || !/^\d{4}-\d{2}-\d{2}$/.test(signoff.date) ||
      Number.isNaN(Date.parse(`${signoff.date}T00:00:00Z`)) ||
      new Date(`${signoff.date}T00:00:00Z`).toISOString().slice(0, 10) !== signoff.date) {
    throw new Error("Sign-off requires scope 'full page' and a valid ISO date (YYYY-MM-DD)");
  }
  const localePath = `locales/${code}.json`;
  const git = spawnSync("git", ["log", "-1", "--format=%cs", "--", localePath], { cwd: root, encoding: "utf8" });
  if (git.error || git.status !== 0 || !git.stdout.trim()) {
    throw new Error(`Cannot determine the last commit date for ${localePath}: ${git.error?.message ?? git.stderr}`);
  }
  if (signoff.date < git.stdout.trim()) throw new Error(`Sign-off predates the last commit to ${localePath}`);
  const changes = spawnSync("git", ["status", "--porcelain", "--", localePath], { cwd: root, encoding: "utf8" });
  if (changes.error || changes.status !== 0) throw new Error(`Cannot inspect ${localePath}: ${changes.error?.message ?? changes.stderr}`);
  if (changes.stdout.trim()) throw new Error(`Commit ${localePath} before marking it reviewed`);
}
config.locales[code].status = status;
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
console.log(`${code}: ${status}`);
