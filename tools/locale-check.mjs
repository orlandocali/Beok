import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(path.join(root, "site.config.json"), "utf8"));
const localeOrder = Object.keys(config.locales);
const expectedOrder = ["es", "en", "fr", "de", "pt"];
if (localeOrder.join("|") !== expectedOrder.join("|")) {
  throw new Error(`Locale order must be ${expectedOrder.join(", ")}; got ${localeOrder.join(", ")}`);
}

const baseStrings = JSON.parse(await readFile(path.join(root, "locales", "es.json"), "utf8"));
const baseKeys = Object.keys(baseStrings).sort();
const requiredHours = {
  fr: "Du lundi au vendredi, 9 h–17 h (heure de Mérida, UTC−6)",
  de: "Montag bis Freitag, 9:00–17:00 Uhr (Mérida-Zeit, UTC−6)",
  pt: "De segunda a sexta, 9h–17h (horário de Mérida, UTC−6)",
};

for (const code of localeOrder) {
  const locale = config.locales[code];
  const strings = JSON.parse(await readFile(path.join(root, "locales", `${code}.json`), "utf8"));
  const expectedKeys = baseKeys.filter((key) => key !== "buy.priceNote" || locale.buy.amazon);
  const keys = Object.keys(strings).sort();
  if (keys.join("|") !== expectedKeys.join("|")) {
    const missing = expectedKeys.filter((key) => !Object.hasOwn(strings, key));
    const extra = keys.filter((key) => !expectedKeys.includes(key));
    throw new Error(`${code} locale keys differ; missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"}`);
  }
  for (const [key, value] of Object.entries(strings)) {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`Empty or non-string translation: ${code}.${key}`);
    }
  }
  if (strings["meta.locale"] !== locale.ogLocale) {
    throw new Error(`${code} meta.locale must match ${locale.ogLocale}`);
  }
  if (!strings["nav.whatsappAria"].includes("WhatsApp")) {
    throw new Error(`${code} nav.whatsappAria must include the visible WhatsApp label`);
  }
  if (strings["nav.amazon"] !== "Amazon" || strings["contact.whatsappLabel"] !== "WhatsApp") {
    throw new Error(`${code} brand/service names must remain unchanged`);
  }
  if (!strings["whatsapp.message"].includes("BEOK")) {
    throw new Error(`${code} WhatsApp message must retain the BEOK brand name`);
  }
  if (/[\d$€£]/.test(strings["buy.price"])) {
    throw new Error(`${code} buy line must not publish a price`);
  }
  if (requiredHours[code] && strings["contact.hours"] !== requiredHours[code]) {
    throw new Error(`${code} contact hours must be exactly: ${requiredHours[code]}`);
  }
}

for (const code of localeOrder) {
  if (!["draft", "preview", "reviewed"].includes(config.locales[code].status)) {
    throw new Error(`${code} has an invalid locale status`);
  }
}

console.log(`Locale validation passed: ${localeOrder.length} locales, ${baseKeys.length} base keys with channel-specific notes.`);
