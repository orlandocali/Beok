import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envArg = process.argv.slice(2).find((arg) => arg.startsWith("--env="));
const env = envArg?.slice("--env=".length);
if (env !== "staging" && env !== "production") {
  throw new Error("Usage: node tools/seo-check.mjs --env=staging|production");
}

const config = JSON.parse(await readFile(path.join(root, "site.config.json"), "utf8"));
const siteUrl = config.siteUrl[env];
const includedLocales = Object.entries(config.locales).filter(([, locale]) =>
  env === "staging" || locale.status !== "draft",
);
const reviewedLocales = includedLocales.filter(([, locale]) => locale.status === "reviewed");
const expectedLanguage = reviewedLocales.map(([, locale]) => locale.hreflang);
const socialHosts = ["instagram.com", "facebook.com"];
const forbiddenKeys = new Set([
  "aggregaterating",
  "openinghours",
  "offers",
  "price",
  "rating",
  "review",
]);
const allowedOrganizationKeys = new Set([
  "@context",
  "@type",
  "name",
  "url",
  "email",
  "telephone",
  "logo",
  "contactPoint",
  "sameAs",
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function visitSchema(value, page) {
  if (Array.isArray(value)) {
    for (const entry of value) visitSchema(entry, page);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, nested] of Object.entries(value)) {
    assert(!forbiddenKeys.has(key.toLowerCase()), `${page}: forbidden JSON-LD property ${key}`);
    if (key === "@type") {
      const types = Array.isArray(nested) ? nested : [nested];
      const forbiddenTypes = new Set(["product", "localbusiness"]);
      assert(
        !types.some((type) => forbiddenTypes.has(String(type).split("/").pop().toLowerCase())),
        `${page}: forbidden JSON-LD type ${types.join(", ")}`,
      );
    }
    visitSchema(nested, page);
  }
}

function getScripts(html, page) {
  const scripts = [...html.matchAll(
    /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )];
  return scripts.map((match) => {
    try {
      return JSON.parse(match[1]);
    } catch (error) {
      throw new Error(`${page}: invalid JSON-LD: ${error.message}`);
    }
  });
}

function getImageContexts(html) {
  const root = { tag: "root", children: [], text: "" };
  const stack = [root];
  const images = [];
  const voidTags = new Set([
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
  ]);
  const tokens = html.matchAll(
    /<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<\/?[a-z][\w:-]*\b[^>]*>|[^<]+/gi,
  );

  for (const [token] of tokens) {
    if (token.startsWith("<!--") || /^<(?:script|style)\b/i.test(token)) continue;
    const tagMatch = token.match(/^<(\/)?([a-z][\w:-]*)\b/i);
    if (!tagMatch) {
      stack.at(-1).text += token;
      continue;
    }

    const [, closing, rawTag] = tagMatch;
    const tag = rawTag.toLowerCase();
    if (closing) {
      while (stack.length > 1) {
        const node = stack.pop();
        if (node.tag === tag) break;
      }
      continue;
    }

    const parent = stack.at(-1);
    const node = { tag, parent, children: [], text: "", source: token };
    parent.children.push(node);
    if (tag === "img") images.push(node);
    if (!voidTags.has(tag) && !/\/\s*>$/.test(token)) stack.push(node);
  }

  return images;
}

function getAttribute(tag, name) {
  const match = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? match[1] ?? match[2] ?? match[3] : null;
}

function decodeHtml(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|#39);/gi, (entity, code) => {
    if (code[0] === "#") {
      const number = code[1].toLowerCase() === "x"
        ? Number.parseInt(code.slice(2), 16)
        : Number.parseInt(code.slice(1), 10);
      if (!Number.isInteger(number) || number < 0 || number > 0x10ffff) return entity;
      return String.fromCodePoint(number);
    }
    return {
      amp: "&",
      lt: "<",
      gt: ">",
      quot: '"',
      apos: "'",
      "#39": "'",
    }[code.toLowerCase()] ?? entity;
  });
}

function textContent(node) {
  return node.text + node.children.map(textContent).join(" ");
}

function normalizeText(value) {
  return decodeHtml(value).replace(/\s+/g, " ").trim().toLowerCase();
}

let imageCount = 0;
let nonEmptyAltCount = 0;
const pageContents = new Map();
for (const [, locale] of includedLocales) {
  const segments = locale.path.split("/").filter(Boolean);
  pageContents.set(locale.path, await readFile(path.join(root, "dist", ...segments, "index.html"), "utf8"));
}
for (const [code, locale] of includedLocales) {
  const segments = locale.path.split("/").filter(Boolean);
  const relativePath = path.join(...segments, "index.html");
  const page = relativePath || "index.html";
  const html = pageContents.get(locale.path);
  for (const [, attributes, contents] of html.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section\s*>/gi)) {
    const text = contents.replace(/<[^>]*>/g, "").trim();
    assert(text || /<(?:img|svg|video|audio)\b/i.test(contents),
      `${page}: empty section ${getAttribute(attributes, "id") ?? "(unnamed)"}`);
  }
  for (const [, attributes, contents] of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const text = contents.replace(/<[^>]*>/g, "").trim();
    assert(text || getAttribute(attributes, "aria-label") || /<(?:img|svg)\b/i.test(contents),
      `${page}: empty anchor ${getAttribute(attributes, "href") ?? "(missing href)"}`);
  }
  const anchorTags = [...html.matchAll(/<a\b[^>]*>/gi)].map(([tag]) => tag);
  const anchorHrefs = anchorTags.map((tag) => getAttribute(tag, "href"));
  assert(anchorHrefs.every((href) => href && href.trim() && href.trim() !== "#"),
    `${page}: an anchor has an empty href or target`);
  assert(anchorHrefs.includes(`mailto:${config.contact.email}`), `${page}: email purchase channel is missing`);
  const whatsappLinks = anchorHrefs.filter((href) => /^https:\/\/wa\.me\//i.test(href));
  assert(locale.buy.whatsapp ? whatsappLinks.length > 0 : whatsappLinks.length === 0,
    `${page}: WhatsApp links do not match purchase configuration`);
  const amazonLinks = anchorTags.filter((tag) => /\bheader-amazon\b/.test(tag));
  assert(locale.buy.amazon
    ? amazonLinks.length === 1 && getAttribute(amazonLinks[0], "href") === locale.buy.amazon
    : amazonLinks.length === 0 && !anchorHrefs.some((href) =>
      /^https:\/\/(?:[^/]*\.)?(?:amazon\.[^/]+|a\.co)(?:\/|$)/i.test(href)),
  `${page}: Amazon links do not match purchase configuration`);
  for (const href of anchorHrefs) {
    if (/^(?:mailto:|tel:)/i.test(href)) continue;
    let url;
    try {
      url = new URL(decodeHtml(href), canonicalFor(locale.path));
    } catch {
      throw new Error(`${page}: invalid anchor URL ${href}`);
    }
    if (url.origin !== new URL(siteUrl).origin) {
      assert(url.protocol === "https:", `${page}: unsupported external link ${href}`);
      continue;
    }
    const target = pageContents.get(url.pathname);
    assert(target, `${page}: internal link points to a missing page: ${href}`);
    if (url.hash) {
      const id = decodeURIComponent(url.hash.slice(1));
      const ids = [...target.matchAll(/\bid=["']([^"']+)["']/gi)].map((match) => decodeHtml(match[1]));
      assert(ids.includes(id), `${page}: internal anchor target is missing: ${href}`);
    }
  }
  const images = getImageContexts(html);
  imageCount += images.length;
  for (const image of images) {
    const alt = getAttribute(image.source, "alt");
    assert(alt !== null, `${page}: img is missing an alt attribute`);
    if (!alt.trim()) continue;
    nonEmptyAltCount++;
    const adjacentText = normalizeText(textContent(image.parent));
    const normalizedAlt = normalizeText(alt);
    assert(
      !adjacentText.includes(normalizedAlt),
      `${page}: redundant alt text "${alt}" beside "${adjacentText}"`,
    );
  }
  const canonical = new URL(locale.path.slice(1), `${siteUrl}/`).href;
  const languageLinks = [...html.matchAll(/<link\b[^>]*\bhreflang=["']([^"']+)["'][^>]*>/gi)];
  const htmlLang = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i)?.[1];
  const canonicalHref = html.match(/<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["']/i)?.[1];
  const expectedRobots = env === "staging" ? "noindex, nofollow"
    : locale.status === "preview" ? "noindex, follow" : "index, follow";
  const robotMeta = html.match(/<meta\b[^>]*\bname=["']robots["'][^>]*>/i)?.[0] || "";
  const robotContent = robotMeta.match(/\bcontent=["']([^"']+)["']/i)?.[1] || "";

  assert(htmlLang === locale.hreflang, `${page}: expected html lang=${locale.hreflang}, got ${htmlLang}`);
  assert(canonicalHref === canonical, `${page}: canonical URL mismatch`);
  const defaultReviewed = reviewedLocales.find(([key]) => key === config.defaultLocale) ?? reviewedLocales[0];
  const expectedLinks = locale.status === "reviewed" && defaultReviewed
    ? [...reviewedLocales.map(([, entry]) => [entry.hreflang, entry.path]), ["x-default", defaultReviewed[1].path]]
    : [];
  assert(languageLinks.length === expectedLinks.length, `${page}: hreflang cluster length mismatch`);
  for (let i = 0; i < expectedLinks.length; i++) {
    const [language, localePath] = expectedLinks[i];
    assert(languageLinks[i][1] === language &&
      getAttribute(languageLinks[i][0], "href") === new URL(localePath.slice(1), `${siteUrl}/`).href,
    `${page}: invalid hreflang link for ${language}`);
  }
  const ogAlternates = [...html.matchAll(/<meta\b[^>]*\bproperty=["']og:locale:alternate["'][^>]*>/gi)]
    .map(([tag]) => getAttribute(tag, "content"));
  const expectedAlternates = locale.status === "reviewed"
    ? reviewedLocales.filter(([key]) => key !== code).map(([, entry]) => entry.ogLocale)
    : [];
  assert(ogAlternates.join("|") === expectedAlternates.join("|"), `${page}: invalid og:locale:alternate set`);
  assert(robotContent === expectedRobots, `${page}: robots must be "${expectedRobots}"`);

  const beaconScripts = [
    ...html.matchAll(
      /<script\b(?=[^>]*\bsrc\s*=\s*["'][^"']*cloudflareinsights[^"']*["'])[^>]*>/gi,
    ),
  ];
  assert(beaconScripts.length === 1, `${page}: expected exactly one Cloudflare Insights script`);

  const schemas = getScripts(html, page);
  assert(schemas.length === 2, `${page}: expected Organization and WebSite JSON-LD nodes`);
  for (const schema of schemas) visitSchema(schema, page);
  const organization = schemas.find((schema) => schema["@type"] === "Organization");
  const website = schemas.find((schema) => schema["@type"] === "WebSite");
  assert(organization, `${page}: Organization JSON-LD is missing`);
  assert(website, `${page}: WebSite JSON-LD is missing`);
  assert(Object.keys(organization).every((key) => allowedOrganizationKeys.has(key)),
    `${page}: Organization contains an unapproved property`);
  assert(organization.name === "BEOK", `${page}: Organization name mismatch`);
  assert(organization.url === new URL(config.locales[config.defaultLocale].path.slice(1), `${siteUrl}/`).href,
    `${page}: Organization URL mismatch`);
  assert(organization.email === config.contact.email, `${page}: Organization email mismatch`);
  assert(organization.telephone, `${page}: Organization telephone is missing`);
  assert(organization.contactPoint?.["@type"] === "ContactPoint", `${page}: ContactPoint is missing`);
  assert(
    organization.contactPoint.availableLanguage.join("|") === expectedLanguage.join("|"),
    `${page}: availableLanguage does not match reviewed locales`,
  );
  assert(
    Object.keys(organization.contactPoint).every((key) =>
      ["@type", "contactType", "email", "availableLanguage"].includes(key)),
    `${page}: ContactPoint contains an unapproved property`,
  );
  const linkedUrls = [...html.matchAll(/\bhref=["']([^"']+)["']/gi)]
    .map((match) => match[1].replace(/&amp;/g, "&"));
  const linkedSocialUrls = linkedUrls.filter((url) => {
    if (!url.startsWith("https://")) return false;
    const hostname = new URL(url).hostname;
    return socialHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  });
  assert(
    Array.isArray(organization.sameAs) &&
      organization.sameAs.length === linkedSocialUrls.length &&
      organization.sameAs.every((url) => linkedSocialUrls.includes(url)),
    `${page}: sameAs must contain exactly the linked Instagram and Facebook URLs`,
  );
  assert(website.name === "BEOK", `${page}: WebSite name mismatch`);
  assert(website.url === organization.url, `${page}: WebSite URL mismatch`);
  assert(website.inLanguage === locale.hreflang, `${page}: WebSite inLanguage mismatch`);

  if (organization.logo) {
    const logoUrl = new URL(organization.logo);
    const logoPath = path.join(root, "dist", ...logoUrl.pathname.split("/").filter(Boolean));
    try {
      await readFile(logoPath);
    } catch {
      throw new Error(`${page}: Organization logo points to a missing file`);
    }
  }
}

function canonicalFor(localePath) {
  return new URL(localePath.slice(1), `${siteUrl}/`).href;
}

const distEntries = await readdir(path.join(root, "dist"), { withFileTypes: true });
const htmlPaths = [];
for (const entry of distEntries) {
  if (entry.isFile() && entry.name.endsWith(".html")) htmlPaths.push(entry.name);
  if (entry.isDirectory()) {
    const nested = await readdir(path.join(root, "dist", entry.name), { withFileTypes: true });
    for (const child of nested) {
      if (child.isFile() && child.name === "index.html") htmlPaths.push(`${entry.name}/index.html`);
    }
  }
}
assert(htmlPaths.length === includedLocales.length, "dist contains unexpected or missing locale pages");
if (env === "production") {
  const sitemap = await readFile(path.join(root, "dist", "sitemap.xml"), "utf8");
  const actualUrls = [...sitemap.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map((match) => match[1].trim());
  const expectedUrls = reviewedLocales.map(([, locale]) => new URL(locale.path.slice(1), `${siteUrl}/`).href);
  assert(actualUrls.join("|") === expectedUrls.join("|"), "sitemap must list exactly the reviewed locales");
  const robots = await readFile(path.join(root, "dist", "robots.txt"), "utf8");
  assert(!/^\s*disallow\s*:\s*\/\s*$/im.test(robots), "production robots.txt disallows all crawlers");
  for (const [, locale] of includedLocales.filter(([, item]) => item.status === "preview")) {
    assert(!new RegExp(`^\\s*disallow\\s*:\\s*${locale.path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "im").test(robots),
      `robots.txt disallows preview locale ${locale.path}`);
  }
}
console.log(`SEO checks passed: ${includedLocales.length} pages, 2 JSON-LD nodes/page, 1 beacon/page.`);
console.log(`Image alt checks passed: ${imageCount} images; ${nonEmptyAltCount} descriptive alternatives; no redundant adjacent text.`);
