import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const envArg = args[0];
const env = envArg?.startsWith("--env=") ? envArg.slice("--env=".length) : undefined;
if (args.length !== 1 || (env !== "staging" && env !== "production")) {
  throw new Error("Usage: node tools/package.mjs --env=staging|production");
}

const build = spawnSync(
  process.execPath,
  [path.join(root, "build.mjs"), `--env=${env}`],
  { cwd: root, stdio: "inherit" },
);
if (build.error) throw build.error;
if (build.status !== 0) throw new Error(`Build failed for ${env}`);
const seoCheck = spawnSync(
  process.execPath,
  [path.join(root, "tools", "seo-check.mjs"), `--env=${env}`],
  { cwd: root, stdio: "inherit" },
);
if (seoCheck.error) throw seoCheck.error;
if (seoCheck.status !== 0) throw new Error(`SEO checks failed for ${env}`);

const dist = path.join(root, "dist");
const releaseDir = path.join(root, "release");
const siteConfig = JSON.parse(await readFile(path.join(root, "site.config.json"), "utf8"));
const expectedLocales = Object.entries(siteConfig.locales).filter(([, locale]) =>
  env === "staging" || locale.status !== "draft",
);
const now = new Date();
const stamp = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, "0"),
  String(now.getDate()).padStart(2, "0"),
].join("") + "-" + [
  String(now.getHours()).padStart(2, "0"),
  String(now.getMinutes()).padStart(2, "0"),
].join("");
const zipName = `beok-${env}-${stamp}.zip`;
const zipPath = path.join(releaseDir, zipName);
const zipEnvironment = /^beok-(staging|production)-\d{8}-\d{4}\.zip$/.exec(zipName)?.[1];
if (zipEnvironment !== env) {
  throw new Error(`ZIP environment does not match the build environment: ${zipName}`);
}

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(fullPath));
    else files.push(fullPath);
  }
  return files;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function shortHash(buffer) {
  return createHash("sha256").update(buffer).digest("hex").slice(0, 10);
}

function normalizeLineEndings(value) {
  return value.replace(/\r\n?/g, "\n");
}

function dosDate(date) {
  const year = Math.max(1980, date.getUTCFullYear());
  return ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
}

function dosTime(date) {
  return (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) |
    Math.floor(date.getUTCSeconds() / 2);
}

function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = entry.data;
    const crc = crc32(data);
    const date = dosDate(now);
    const time = dosTime(now);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

function verifyZip(buffer, entries) {
  let offset = 0;
  for (const entry of entries) {
    if (buffer.readUInt32LE(offset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header at offset ${offset}`);
    }
    const crc = buffer.readUInt32LE(offset + 14);
    const size = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const name = buffer.toString("utf8", nameStart, nameStart + nameLength);
    const payload = buffer.subarray(dataStart, dataStart + size);
    if (name !== entry.name || crc !== crc32(payload) || size !== entry.data.length) {
      throw new Error(`ZIP CRC or entry verification failed: ${entry.name}`);
    }
    offset = dataStart + size;
  }
  if (buffer.readUInt32LE(offset) !== 0x02014b50) {
    throw new Error("ZIP central directory is missing");
  }
}

const packageExclusions = ["legacy/"];
function isPackagingExcluded(name) {
  return packageExclusions.some((prefix) =>
    name === prefix.slice(0, -1) || name.startsWith(prefix)
  );
}

const distFiles = (await walk(dist)).filter((file) =>
  !isPackagingExcluded(path.relative(dist, file).replace(/\\/g, "/")),
);
function assertNoForbiddenDeployableText(name, data) {
  const text = data.toString("utf8");
  if (/\bTODO(?:\b|_)/i.test(text) ||
      /example\.com|localhost|127\.0\.0\.1/i.test(text)) {
    throw new Error(`Deployable file contains forbidden text: ${name}`);
  }
}
for (const file of distFiles) {
  assertNoForbiddenDeployableText(
    path.relative(dist, file).replace(/\\/g, "/"),
    await readFile(file),
  );
}

const htmlFiles = distFiles.filter((file) => file.toLowerCase().endsWith(".html"));
const expectedPages = new Set(expectedLocales.map(([, locale]) => {
  const segments = locale.path.split("/").filter(Boolean);
  return [...segments, "index.html"].join("/");
}));
const actualPages = new Set(htmlFiles.map((file) => path.relative(dist, file).replace(/\\/g, "/")));
if (actualPages.size !== expectedPages.size ||
    [...expectedPages].some((page) => !actualPages.has(page))) {
  throw new Error(
    `Unexpected locale pages in dist: expected ${[...expectedPages].join(", ")}; got ${[...actualPages].join(", ")}`,
  );
}
if (!actualPages.has("index.html")) throw new Error("dist/index.html is required at the ZIP root");

const stylesheetPath = path.join(dist, "assets", "css", "styles.css");
let css = await readFile(stylesheetPath, "utf8");
if (/<\/style/i.test(css) || /@import\b/i.test(css)) {
  throw new Error("Stylesheet cannot safely be inlined");
}
const cssReferences = new Set();
css = css.replace(
  /url\(\s*(?:"([^"]*)"|'([^']*)'|([^'"()\s]+))\s*\)/gi,
  (whole, doubleQuoted, singleQuoted, unquoted) => {
    const value = doubleQuoted ?? singleQuoted ?? unquoted;
    if (/^(?:data:|https?:|\/\/|#)/i.test(value)) return whole;
    if (/[\\]/.test(value)) throw new Error(`Unsupported CSS URL: ${value}`);
    const [pathname] = value.split(/[?#]/);
    const resolved = pathname.startsWith("/")
      ? path.posix.normalize(pathname.slice(1))
      : path.posix.normalize(path.posix.join("assets/css", pathname));
    if (!pathname || !resolved.startsWith("assets/") || resolved.startsWith("../")) {
      throw new Error(`Unsupported CSS URL: ${value}`);
    }
    cssReferences.add(resolved);
    return `url("/${resolved}${value.slice(pathname.length)}")`;
  },
);
if ((css.match(/url\s*\(/gi) || []).length !==
    (css.match(/url\(\s*(?:"[^"]*"|'[^']*'|[^'"()\s]+)\s*\)/gi) || []).length) {
  throw new Error("Unsupported CSS url() syntax");
}

const stylesheetLink =
  /<link\s+rel="stylesheet"\s+href="\/?assets\/css\/styles\.css\?v=[^"]+"\s*\/?>/g;
const pageEntries = [];
for (const file of htmlFiles) {
  let html = normalizeLineEndings(await readFile(file, "utf8"));
  const matches = [...html.matchAll(stylesheetLink)];
  if (matches.length !== 1) {
    throw new Error(`Expected exactly one source stylesheet link in ${path.relative(dist, file)}`);
  }
  html = html.replace(stylesheetLink, () => `<style>\n${css}\n</style>`);
  if (/\.css\?v=/i.test(html)) {
    throw new Error(`Packaged HTML contains a versioned stylesheet URL: ${path.relative(dist, file)}`);
  }
  for (const assetPath of await walk(path.join(dist, "assets"))) {
    if (!/\.(css|js)$/i.test(assetPath)) continue;
    const relative = path.relative(dist, assetPath).replace(/\\/g, "/");
    const hash = shortHash(await readFile(assetPath));
    const escaped = relative.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    html = html.replace(new RegExp(`(/${escaped}\\?v=)[^"']+`, "g"), `$1${hash}`);
  }
  pageEntries.push({
    name: path.relative(dist, file).replace(/\\/g, "/"),
    data: Buffer.from(html),
  });
}

const assetFiles = distFiles.filter((file) =>
  path.relative(dist, file).replace(/\\/g, "/").startsWith("assets/") &&
  !/(^|\/)(psd|ai)$/i.test(file),
);
const availableAssets = new Set(
  assetFiles.map((file) => path.relative(dist, file).replace(/\\/g, "/")),
);
const referencedAssets = new Set(cssReferences);

function addReference(value) {
  const cleaned = value.split(/[?#]/)[0];
  if (!cleaned || cleaned.startsWith("#") || /^(?:https?:|mailto:|tel:|data:|\/\/)/i.test(cleaned)) {
    return;
  }
  const reference = cleaned.replace(/^\/+/, "");
  if (reference.startsWith("assets/")) referencedAssets.add(reference);
}

for (const page of pageEntries) {
  const html = page.data.toString("utf8");
  for (const match of html.matchAll(/(?:src|href|srcset)\s*=\s*(["'])(.*?)\1/gi)) {
    const value = match[2];
    if (/^srcset$/i.test(match[0].slice(0, match[0].indexOf("=")).trim())) {
      for (const candidate of value.split(",")) addReference(candidate.trim().split(/\s+/)[0]);
    } else {
      addReference(value);
    }
  }
  for (const match of html.matchAll(/https:\/\/[^/"'\s]+\/(assets\/[^"'<,\s]+)/g)) {
    addReference(match[1]);
  }
}

for (const reference of referencedAssets) {
  if (!availableAssets.has(reference)) {
    throw new Error(`Referenced deployable file is missing: ${reference}`);
  }
  if (/(^|\/)(?:src|test|tests|tools|node_modules)(\/|$)|\.(?:map|md|mjs|ps1|py|ts|tsx|jsx|json|ya?ml|lock)$/i.test(reference) ||
      /(^|\/)LICENSE(?:\.[^/]*)?$/i.test(reference)) {
    throw new Error(`Source or development file is referenced by deployable HTML: ${reference}`);
  }
  if (/[-._][a-f0-9]{8,}\./i.test(reference)) {
    throw new Error(`Hashed asset copy is not allowed in the ZIP: ${reference}`);
  }
}

const rootIndex = pageEntries.find((entry) => entry.name === "index.html");
const otherPages = pageEntries.filter((entry) => entry.name !== "index.html");
const expectedPublicFiles = env === "staging"
  ? new Set(["_headers", "robots.txt"])
  : new Set(["_headers", "robots.txt", "sitemap.xml"]);
const publicFiles = [];
for (const name of expectedPublicFiles) {
  const file = path.join(dist, ...name.split("/"));
  try {
    publicFiles.push({ name, data: await readFile(file) });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`Required deployable file is missing: ${name}`);
    throw error;
  }
}
for (const file of distFiles) {
  const name = path.relative(dist, file).replace(/\\/g, "/");
  if (name.startsWith("assets/") || name.endsWith(".html") || expectedPublicFiles.has(name)) continue;
  throw new Error(`Unexpected non-page file in dist: ${name}`);
}

const canonicalByHash = new Map();
const assetAliases = new Map();
for (const reference of [...referencedAssets].sort()) {
  const data = await readFile(path.join(dist, ...reference.split("/")));
  const hash = createHash("sha256").update(data).digest("hex");
  const canonical = canonicalByHash.get(hash) || reference;
  canonicalByHash.set(hash, canonical);
  assetAliases.set(reference, canonical);
}
const duplicateAssets = [...assetAliases].filter(([reference, canonical]) => reference !== canonical);
if (duplicateAssets.length) {
  for (const page of pageEntries) {
    let html = page.data.toString("utf8");
    for (const [reference, canonical] of duplicateAssets) {
      html = html.split(reference).join(canonical);
    }
    page.data = Buffer.from(html);
  }
}
const uniqueReferencedAssets = new Set(assetAliases.values());
referencedAssets.clear();
for (const reference of uniqueReferencedAssets) referencedAssets.add(reference);

const deployFiles = [
  rootIndex,
  ...otherPages,
  ...publicFiles,
  ...[...referencedAssets].sort().map(async (name) => ({
    name,
    data: await readFile(path.join(dist, ...name.split("/"))),
  })),
];
const resolvedEntries = [];
for (const entry of deployFiles) resolvedEntries.push(await entry);

if (resolvedEntries.length > 20000) {
  throw new Error(`File count exceeds 20,000: ${resolvedEntries.length}`);
}
const entryNames = resolvedEntries.map(({ name }) => name);
if (new Set(entryNames).size !== entryNames.length) {
  throw new Error("ZIP contains duplicate entry paths");
}
const allowedEntries = new Set([
  ...expectedPages,
  ...expectedPublicFiles,
  ...referencedAssets,
]);
for (const name of entryNames) {
  if (!allowedEntries.has(name)) throw new Error(`Unexpected ZIP entry: ${name}`);
}
for (const entry of resolvedEntries) {
  if (entry.data.length > 25 * 1024 * 1024) {
    throw new Error(`File exceeds 25 MiB: ${entry.name}`);
  }
  if (entry.name.includes("\\") || entry.name.startsWith("/") || entry.name.split("/").includes("..")) {
    throw new Error(`Invalid ZIP entry path: ${entry.name}`);
  }
  assertNoForbiddenDeployableText(entry.name, entry.data);
}
if (env === "production") {
  for (const page of pageEntries) {
    const beaconScripts = [
      ...page.data.toString("utf8").matchAll(
        /<script\b(?=[^>]*\bsrc\s*=\s*["'][^"']*cloudflareinsights[^"']*["'])[^>]*>/gi,
      ),
    ];
    if (beaconScripts.length !== 1) {
      throw new Error(`Production page must contain exactly one Cloudflare Insights script: ${page.name}`);
    }
  }
}
if (env === "staging") {
  if (!resolvedEntries.some((entry) => entry.name === "robots.txt" &&
      /User-agent:\s*\*\s+Disallow:\s*\/\s*$/m.test(entry.data.toString("utf8")))) {
    throw new Error("Staging ZIP must have a deny-all robots.txt");
  }
  if (resolvedEntries.some((entry) => entry.name === "sitemap.xml")) {
    throw new Error("Staging ZIP must not include a sitemap");
  }
  for (const page of pageEntries) {
    if (!/name="robots"\s+content="noindex,\s*nofollow"/i.test(page.data.toString("utf8"))) {
      throw new Error(`Staging page is missing noindex: ${page.name}`);
    }
  }
}
if (!resolvedEntries.some((entry) => entry.name === "index.html")) {
  throw new Error("ZIP must contain index.html at its root");
}

await mkdir(releaseDir, { recursive: true });
const zip = makeZip(resolvedEntries);
verifyZip(zip, resolvedEntries);
await writeFile(zipPath, zip);
const bytes = (await stat(zipPath)).size;
const preview = resolvedEntries.slice(0, 5).map(({ name }) => name).join(", ");
const ending = resolvedEntries.slice(-5).map(({ name }) => name).join(", ");
console.log(`ZIP: ${zipPath}`);
console.log(`Environment: ${env}; size: ${bytes} bytes; files: ${resolvedEntries.length}; CRC: verified`);
console.log(`Entry list (${resolvedEntries.length}): ${preview}${resolvedEntries.length > 5 ? ` ... ${ending}` : ""}`);
const unreferencedCount = availableAssets.size - assetAliases.size;
console.log(`Referenced assets: ${referencedAssets.size}; unreferenced excluded: ${unreferencedCount}; duplicate contents excluded: ${duplicateAssets.length}.`);
console.log("Packaging checks passed.");
