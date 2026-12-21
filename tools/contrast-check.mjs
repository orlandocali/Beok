function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
}
function luminance(hex) {
  const rgb = hexToRgb(hex).map((v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const cream = "#fefef5";
const lime = "#e7ffc8";
const purple = "#76428c";
const lilac = "#b299d8";
const mint = "#b1ffd3";
const teal = "#0c5466";

function overlay(foreground, background, alpha) {
  const fg = hexToRgb(foreground);
  const bg = hexToRgb(background);
  return `#${fg.map((v, i) => Math.round(v * alpha + bg[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

const raised = overlay(cream, teal, 0.07);
const nestedRaised = overlay(cream, raised, 0.07);
const pairs = [];
for (const [band, bg] of [["cream", cream], ["lime", lime], ["mint", mint]]) {
  pairs.push([`${band} body/headings`, "light", "default", purple, bg, 4.5]);
  pairs.push([`${band} secondary/links`, "light", "default", teal, bg, 4.5]);
}
for (const [band, bg] of [["page", teal], ["raised band", raised], ["raised card", nestedRaised]]) {
  pairs.push([`${band} body/headings`, "dark", "default", cream, bg, 4.5]);
  pairs.push([`${band} secondary`, "dark", "default", lime, bg, 4.5]);
  pairs.push([`${band} links`, "dark", "default", mint, bg, 4.5]);
}
pairs.push(
  ["buy/FAQ text", "light", "default", cream, teal, 4.5],
  ["buy/FAQ text", "dark", "default", cream, teal, 4.5],
  ["buy/FAQ links and markers", "light", "default", mint, teal, 4.5],
  ["buy/FAQ links and markers", "dark", "default", mint, teal, 4.5],
  ["light button", "light", "default", purple, lime, 4.5],
  ["dark button", "dark", "default", teal, mint, 4.5],
  ["decorative large display", "dark", "default", lilac, teal, 3],
);

const themes = {
  light: {
    footer: [teal, cream],
    contact: [mint, teal],
    navCta: [purple, lime],
    header: [purple, cream],
    headerHover: [purple, lime],
    themeToggle: [purple, cream],
    faq: [cream, teal],
  },
  dark: {
    footer: [mint, teal],
    contact: [mint, teal],
    navCta: [teal, mint],
    header: [cream, teal],
    headerHover: [cream, raised],
    themeToggle: [cream, teal],
    faq: [cream, teal],
  },
};

function addStatePairs(selector, theme, colors, states) {
  for (const state of states) {
    const [fg, bg] = colors[state] || colors.default;
    pairs.push([selector, theme, state, fg, bg, 4.5]);
  }
}

for (const [theme, colors] of Object.entries(themes)) {
  addStatePairs(
    "footer email",
    theme,
    {
      default: colors.footer,
    },
    ["default", "hover", "active", "focus", "visited"],
  );
  addStatePairs(
    "contact mailto",
    theme,
    {
      default: colors.contact,
    },
    ["default", "hover", "active", "focus", "visited"],
  );
  addStatePairs(
    "nav CTA links",
    theme,
    {
      default: colors.navCta,
    },
    ["default", "hover", "active", "focus", "visited"],
  );
  addStatePairs(
    "language toggle",
    theme,
    {
      default: colors.header,
      hover: colors.headerHover,
    },
    ["default", "hover", "active", "focus"],
  );
  addStatePairs(
    "theme toggle",
    theme,
    {
      default: colors.themeToggle,
    },
    ["default", "hover", "active", "focus"],
  );
  addStatePairs(
    "FAQ summary",
    theme,
    {
      default: colors.faq,
    },
    ["default", "hover", "active", "focus"],
  );
}

console.log("selector | theme | state | fg | bg | ratio | required | pass/fail");
let failures = 0;
for (const [selector, theme, state, fg, bg, required] of pairs) {
  const ratio = contrast(fg, bg);
  const pass = ratio >= required;
  if (!pass) failures++;
  console.log(`${selector} | ${theme} | ${state} | ${fg} | ${bg} | ${ratio.toFixed(2)}:1 | ${required}:1 | ${pass ? "pass" : "FAIL"}`);
}
if (failures) process.exit(1);
