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
const deep = "#071f26";
const pairs = [
  ["hero, story, product, INCI, page text/headings/links", "light", "default", purple, cream, 4.5],
  ["ingredient cards and buttons", "light", "default", purple, lime, 4.5],
  ["marquee", "light", "default", lime, purple, 4.5],
  ["hero/story/page headings", "dark", "default", lilac, deep, 4.5],
  ["hero/product/story/INCI/page body", "dark", "default", lime, deep, 4.5],
  ["page secondary/links", "dark", "default", mint, deep, 4.5],
  ["ingredient card body", "dark", "default", lime, teal, 4.5],
  ["ingredient card titles", "dark", "default", mint, teal, 4.5],
  ["button text", "dark", "default", deep, mint, 4.5],
  ["marquee/header/footer/buy/FAQ text", "light", "default", lime, teal, 4.5],
  ["marquee/header/footer/buy/FAQ text", "dark", "default", lime, teal, 4.5],
  ["buy/FAQ links and markers", "light", "default", mint, teal, 4.5],
  ["buy/FAQ links and markers", "dark", "default", mint, teal, 4.5],
];

const themes = {
  light: {
    footer: [purple, cream],
    contact: [mint, teal],
    navCta: [purple, lime],
    header: [purple, cream],
    headerHover: [purple, lime],
    themeToggle: [purple, cream],
    faq: [lime, teal],
  },
  dark: {
    footer: [mint, teal],
    contact: [mint, teal],
    navCta: [deep, mint],
    header: [lime, teal],
    headerHover: [lime, teal],
    themeToggle: [lime, teal],
    faq: [lime, teal],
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
