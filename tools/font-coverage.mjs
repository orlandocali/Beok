import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fonts = [
  ["Fraunces", "assets/fonts/fraunces-latin.woff2"],
  ["Roboto", "assets/fonts/roboto-latin.woff2"],
  ["Montserrat", "assets/fonts/montserrat-latin.woff2"],
];
const requiredCharacters = "äöüßéèêçãõœ€–—’“”«»„…−\u00a0";

const localeDirectory = path.join(root, "locales");
const localeNames = (await readdir(localeDirectory))
  .filter((name) => name.endsWith(".json"))
  .sort();
const localeText = [];
for (const name of localeNames) {
  const strings = JSON.parse(await readFile(path.join(localeDirectory, name), "utf8"));
  localeText.push(...Object.values(strings));
}
const template = await readFile(path.join(root, "src", "index.template.html"), "utf8");
const sourceText = `${template}\n${localeText.join("\n")}`;
const characters = [...new Set(`${sourceText}\n${sourceText.toLocaleUpperCase()}\n${requiredCharacters}`)]
  .filter((character) => !/[\u0000-\u001f]/u.test(character));
const codePoints = characters.map((character) => character.codePointAt(0));

const pythonProgram = String.raw`
import json
import sys
try:
    from fontTools.ttLib import TTFont
except ImportError:
    print("FontTools is required; install it with: python -m pip install --user fonttools[woff]", file=sys.stderr)
    raise SystemExit(2)

request = json.load(sys.stdin)
result = {}
for label, filename in request["fonts"]:
    font = TTFont(filename)
    glyphs = set()
    for table in font["cmap"].tables:
        if table.isUnicode():
            glyphs.update(table.cmap)
    result[label] = [codepoint for codepoint in request["codePoints"] if codepoint not in glyphs]
print(json.dumps(result, ensure_ascii=False))
`;

const python = process.env.PYTHON || "python";
const result = spawnSync(python, ["-c", pythonProgram], {
  cwd: root,
  encoding: "utf8",
  input: JSON.stringify({
    codePoints,
    fonts: fonts.map(([label, file]) => [label, file]),
  }),
});
if (result.status !== 0) {
  throw new Error(result.stderr.trim() || `Font coverage process exited with ${result.status}`);
}

const missingByFont = JSON.parse(result.stdout);
let failures = 0;
console.log(`font | checked characters | missing | pass/fail`);
for (const [label] of fonts) {
  const missing = missingByFont[label];
  failures += missing.length;
  const displayed = missing.map((codePoint) =>
    `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")} ${String.fromCodePoint(codePoint)}`,
  ).join(", ");
  console.log(`${label} | ${characters.length} | ${missing.length ? displayed : "0"} | ${missing.length ? "FAIL" : "pass"}`);
}
if (failures) process.exitCode = 1;
