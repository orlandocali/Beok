import { access, cp, mkdir, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const envArg = args[0];
const env = envArg?.startsWith("--env=") ? envArg.slice("--env=".length) : undefined;
if (args.length !== 1 || (env !== "staging" && env !== "production")) {
  throw new Error("Usage: node build.mjs --env=staging|production");
}

const config = JSON.parse(await readFile(path.join(root, "site.config.json"), "utf8"));
const template = await readFile(path.join(root, "src", "index.template.html"), "utf8");
async function heroVariants(source, prefix, requested) {
  const file = await open(path.join(root, "assets", "img", source), "r");
  const header = Buffer.alloc(24);
  try {
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    if (bytesRead !== 24 || !header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      throw new Error(`Invalid hero PNG: ${source}`);
    }
  } finally {
    await file.close();
  }
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  const widths = [...new Set([
    ...requested.filter((value) => value <= width),
    ...(width < Math.max(...requested) ? [width] : []),
  ])].sort((a, b) => a - b);
  for (const value of widths) {
    await access(path.join(root, "assets", "img", `${prefix}-${value}.webp`));
  }
  return {
    width,
    height,
    src: `/assets/img/${prefix}-${widths.at(-1)}.webp`,
    srcset: widths.map((value) => `/assets/img/${prefix}-${value}.webp ${value}w`).join(", "),
  };
}
const desktopHero = await heroVariants("main.png", "hero-desktop", [1280, 1920, 2560, 3200]);
const mobileHero = await heroVariants("main_mobile.png", "hero-mobile", [640, 900, 1200]);
const siteUrl = config.siteUrl[env];
if (!siteUrl) throw new Error(`Missing siteUrl for ${env}`);
if (config.defaultLocale !== "es") throw new Error("The default locale must remain es");

const allLocales = Object.entries(config.locales);
for (const [code, locale] of allLocales) {
  if (!["draft", "preview", "reviewed"].includes(locale.status)) {
    throw new Error(`Invalid locale status for ${code}: ${locale.status}`);
  }
  const buy = locale.buy;
  if (!buy || !(buy.amazon === null || (typeof buy.amazon === "string" && /^https:\/\/\S+$/i.test(buy.amazon))) ||
      typeof buy.whatsapp !== "boolean" || buy.email !== true || typeof buy.note !== "string") {
    throw new Error(`Invalid purchase channels for ${code}; email must be enabled`);
  }
}
const includedLocales = allLocales.filter(([, locale]) =>
  env === "staging" || locale.status !== "draft",
);
const expectedLocaleKeys = new Set(
  Object.keys(JSON.parse(await readFile(path.join(root, "locales", "es.json"), "utf8"))),
);
const loadedLocales = [];

for (const [code, configEntry] of includedLocales) {
  const localePath = path.join(root, "locales", `${code}.json`);
  let strings;
  try {
    strings = JSON.parse(await readFile(localePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`Missing locale file: locales/${code}.json`);
    throw error;
  }
  const actualKeys = new Set(Object.keys(strings));
  const expectedKeys = new Set(expectedLocaleKeys);
  if (!configEntry.buy.amazon) expectedKeys.delete("buy.priceNote");
  const missing = [...expectedKeys].filter((key) => !actualKeys.has(key));
  const extra = [...actualKeys].filter((key) => !expectedKeys.has(key));
  if (missing.length || extra.length) {
    const diff = [
      ...missing.map((key) => `- ${key}`),
      ...extra.map((key) => `+ ${key}`),
    ];
    throw new Error(`Locale key mismatch for ${code}:\n${diff.join("\n")}`);
  }
  for (const [key, value] of Object.entries(strings)) {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`Empty or non-string locale value: ${code}.${key}`);
    }
  }
  if (strings["meta.locale"] !== configEntry.ogLocale) {
    throw new Error(`Open Graph locale mismatch for ${code}: expected ${configEntry.ogLocale}`);
  }
  loadedLocales.push({ code, config: configEntry, strings });
}

if (!loadedLocales.some(({ code }) => code === config.defaultLocale)) {
  throw new Error(`Default locale ${config.defaultLocale} is not included`);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function jsonForScript(value) {
  return JSON.stringify(value, null, 2).replace(/</g, "\\u003c");
}

function wordReveal(value) {
  return String(value).split(/(\s+)/).map((part) => {
    if (!part) return "";
    if (/^\s+$/.test(part)) return escapeHtml(part);
    return `<span class="word-mask"><span class="word-mask-inner">${escapeHtml(part)}</span></span>`;
  }).join("");
}

function formatPhone(phone, format) {
  const digits = phone.replace(/\D/g, "");
  const slots = (format.match(/#/g) || []).length;
  const prefix = digits.slice(0, digits.length - slots);
  const displayedPrefix = format.replace(/#/g, "").replace(/\D/g, "");
  if (!slots || slots > digits.length || prefix !== displayedPrefix) {
    throw new Error("Phone display format must match the configured phone prefix and digits");
  }
  const nationalDigits = digits.slice(-slots);
  let index = 0;
  return format.replace(/#/g, () => nationalDigits[index++]);
}

function makeLanguageLinks(currentCode) {
  return loadedLocales.map(({ code, config: locale }) => {
    const current = code === currentCode ? ' aria-current="true"' : "";
    return `<a href="${escapeHtml(locale.path)}" lang="${escapeHtml(locale.hreflang)}"${current}>${escapeHtml(locale.name)}</a>`;
  }).join("\n");
}

function makeHreflangLinks() {
  const reviewedLocales = loadedLocales.filter(({ config: locale }) => locale.status === "reviewed");
  if (!reviewedLocales.length) return "";
  const links = reviewedLocales.map(({ config: locale }) => {
    const url = new URL(locale.path.slice(1), `${siteUrl}/`).href;
    return `<link rel="alternate" hreflang="${escapeHtml(locale.hreflang)}" href="${escapeHtml(url)}" />`;
  });
  const defaultLocale = reviewedLocales.find(({ code }) => code === config.defaultLocale)?.config
    ?? reviewedLocales[0].config;
  const defaultUrl = new URL(defaultLocale.path.slice(1), `${siteUrl}/`).href;
  links.push(`<link rel="alternate" hreflang="x-default" href="${escapeHtml(defaultUrl)}" />`);
  return links.join("\n    ");
}

function makeOgLocaleAlternates(currentCode) {
  return loadedLocales
    .filter(({ code, config: locale }) => code !== currentCode && locale.status === "reviewed")
    .map(({ config: locale }) =>
      `<meta property="og:locale:alternate" content="${escapeHtml(locale.ogLocale)}" />`,
    )
    .join("\n    ");
}

function makeSchemas(locale) {
  const siteRoot = new URL(config.locales[config.defaultLocale].path.slice(1), `${siteUrl}/`).href;
  const organization = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "BEOK",
    url: siteRoot,
    email: config.contact.email,
    telephone: formatPhone(config.contact.phone, config.contact.phoneDisplayFormat),
    sameAs: [
      "https://www.instagram.com/beoknatura/",
      "https://www.facebook.com/profile.php?id=61593754904245",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      email: config.contact.email,
      availableLanguage: loadedLocales.filter(({ config: entry }) => entry.status === "reviewed")
        .map(({ config: entry }) => entry.hreflang),
    },
  };
  const website = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "BEOK",
    url: siteRoot,
    inLanguage: locale.config.hreflang,
  };
  return {
    structuredData: [
      `<script type="application/ld+json" id="organization-schema">\n${jsonForScript(organization)}\n</script>`,
      `<script type="application/ld+json" id="website-schema">\n${jsonForScript(website)}\n</script>`,
    ].join("\n"),
  };
}

function render(locale) {
  const canonical = new URL(locale.config.path.slice(1), `${siteUrl}/`).href;
  const ogImage = `${siteUrl}/assets/img/beok-og.webp`;
  const phoneDisplay = formatPhone(config.contact.phone, config.contact.phoneDisplayFormat);
  const whatsappUrl = `https://wa.me/${config.contact.phone.replace(/\D/g, "")}?text=${encodeURIComponent(locale.strings["whatsapp.message"])}`;
  const schemas = makeSchemas(locale);
  const buy = locale.config.buy;
  const buyLine = buy.whatsapp ? locale.strings[buy.amazon ? "buy.price" : "buy.line.noAmazon"] : "";
  const buyPriceNote = buyLine && buy.amazon ? locale.strings["buy.priceNote"] : "";
  const variables = {
    lang: locale.config.hreflang,
    canonical,
    home: locale.config.path,
    robots: env === "staging" ? "noindex, nofollow"
      : locale.config.status === "preview" ? "noindex, follow" : "index, follow",
    ogImage,
    heroDesktopSrc: desktopHero.src,
    heroDesktopSrcset: desktopHero.srcset,
    heroMobileSrcset: mobileHero.srcset,
    heroWidth: desktopHero.width,
    heroHeight: desktopHero.height,
    whatsappUrl,
    email: config.contact.email,
    emailUrl: `mailto:${config.contact.email}`,
    phoneDisplay,
    amazonUrl: buy.amazon ?? "",
    buyLine: escapeHtml(buyLine),
    buyPriceNote: escapeHtml(buyPriceNote),
    navChannels: [
      buy.amazon ? "" : "no-amazon",
      buy.whatsapp ? "" : "no-whatsapp",
    ].filter(Boolean).length
      ? ` class="${[buy.amazon ? "" : "no-amazon", buy.whatsapp ? "" : "no-whatsapp"].filter(Boolean).join(" ")}"`
      : "",
    localeCode: locale.config.code,
    switcherLabelLang: locale.code === "es"
      ? "en"
      : locale.code === "en" ? "es" : locale.config.hreflang,
    mobileActionUrl: escapeHtml(
      buy.amazon ?? (buy.whatsapp ? whatsappUrl : `mailto:${config.contact.email}`),
    ),
    mobileActionLabel: escapeHtml(
      locale.strings[
        buy.amazon ? "nav.amazon" : buy.whatsapp ? "contact.whatsappLabel" : "contact.emailLabel"
      ],
    ),
    mobileActionAria: escapeHtml(
      locale.strings[
        buy.amazon ? "nav.amazon" : buy.whatsapp ? "nav.whatsappAria" : "contact.emailLabel"
      ],
    ),
    mobileActionExternal: buy.amazon || buy.whatsapp
      ? ' target="_blank" rel="noopener noreferrer"'
      : "",
    ...schemas,
    hreflangAlternates: locale.config.status === "reviewed" ? makeHreflangLinks() : "",
    ogLocaleAlternates: locale.config.status === "reviewed" ? makeOgLocaleAlternates(locale.code) : "",
    headerLanguageLinks: makeLanguageLinks(locale.code),
    footerLanguageLinks: makeLanguageLinks(locale.code),
  };
  const conditional = template.replace(
    /\{\{#(amazon|whatsapp|buyLine|buyPriceNote)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (match, key, content) => ({ amazon: buy.amazon, whatsapp: buy.whatsapp, buyLine, buyPriceNote })[key] ? content : "",
  );
  const html = conditional.replace(
    /\{\{(t|h|w) "([^"]+)"\}\}|\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g,
    (placeholder, helper, key, variable) => {
      if (helper) {
        const value = locale.strings[key];
        if (value === undefined) throw new Error(`Missing locale string: ${locale.code}.${key}`);
        if (helper === "w") return wordReveal(value);
        return helper === "h" ? value : escapeHtml(value);
      }
      if (!Object.hasOwn(variables, variable)) {
        throw new Error(`Unknown build placeholder: {{${variable}}}`);
      }
      return variables[variable];
    },
  );
  if (/\{\{|\bTODO\b|localhost/i.test(html)) {
    throw new Error(`Unresolved template token or forbidden text in ${locale.code} page`);
  }
  return { canonical, html };
}

const outputDir = path.join(root, "dist");
await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
const pageUrls = [];

for (const locale of loadedLocales) {
  const { canonical, html } = render(locale);
  const segments = locale.config.path.split("/").filter(Boolean);
  const pagePath = path.join(outputDir, ...segments, "index.html");
  await mkdir(path.dirname(pagePath), { recursive: true });
  await writeFile(pagePath, html);
  if (locale.config.status === "reviewed") pageUrls.push(canonical);
}

await cp(path.join(root, "assets"), path.join(outputDir, "assets"), {
  recursive: true,
  filter: (source) => !(path.dirname(source) === path.join(root, "assets", "img") &&
    /^main(?:_mobile)?\.(?:png|jpe?g)$/i.test(path.basename(source))),
});
const headers = await readFile(path.join(root, "_headers"), "utf8");
const stagingHeaders = env === "staging"
  ? "\nhttps://:project.pages.dev/*\n  X-Robots-Tag: noindex\n\nhttps://:version.:project.pages.dev/*\n  X-Robots-Tag: noindex\n"
  : "";
await writeFile(path.join(outputDir, "_headers"), headers.trimEnd() + "\n" + stagingHeaders);

if (env === "staging") {
  await writeFile(
    path.join(outputDir, "robots.txt"),
    "User-agent: *\nDisallow: /\n",
  );
} else {
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pageUrls.map((url) => `  <url><loc>${url}</loc></url>`).join("\n")}\n</urlset>\n`;
  await writeFile(path.join(outputDir, "sitemap.xml"), sitemap);
  await writeFile(
    path.join(outputDir, "robots.txt"),
    `User-agent: *\nAllow: /\nSitemap: ${siteUrl}/sitemap.xml\n`,
  );
}

const outputFiles = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(fullPath);
    else outputFiles.push(path.relative(outputDir, fullPath).replace(/\\/g, "/"));
  }
}
await walk(outputDir);
console.log(`Built ${loadedLocales.length} locale page(s) for ${env} in dist/ (${outputFiles.length} files).`);
