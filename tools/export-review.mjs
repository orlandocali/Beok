import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(path.join(root, "site.config.json"), "utf8"));
const codes = process.argv.slice(2);
const targets = codes.length ? codes : Object.keys(config.locales).filter((code) => code !== "es");
const base = JSON.parse(await readFile(path.join(root, "locales", "es.json"), "utf8"));
const cell = (value) => String(value).replace(/\t/g, " ").replace(/[\r\n]+/g, " ");
for (const code of targets) {
  if (!Object.hasOwn(config.locales, code) || code === "es") throw new Error(`Unknown review locale: ${code}`);
  const strings = JSON.parse(await readFile(path.join(root, "locales", `${code}.json`), "utf8"));
  const keys = Object.keys(base);
  if (keys.length !== Object.keys(strings).length || keys.some((key) => !Object.hasOwn(strings, key))) {
    throw new Error(`Locale keys differ for ${code}`);
  }
  console.log(`\n${code} (${config.locales[code].status})\nkey\tSpanish\t${code}`);
  for (const key of keys) console.log([key, base[key], strings[key]].map(cell).join("\t"));
}
