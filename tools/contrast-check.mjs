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

const pairs = [
  ["body text", "light", "default", "#76428c", "#fbfbf3", 4.5],
  ["muted text", "light", "default", "#76428c", "#fbfbf3", 4.5],
  ["header/nav", "light", "default", "#76428c", "#fbfbf3", 4.5],
  ["buy block", "light", "default", "#e7ffc8", "#0c5466", 4.5],
  ["body text", "dark", "default", "#e7ffc8", "#071f26", 4.5],
  ["muted text", "dark", "default", "#dfcfaf", "#071f26", 4.5],
  ["header/nav", "dark", "default", "#e7ffc8", "#0c5466", 4.5],
  ["buy block", "dark", "default", "#e7ffc8", "#071f26", 4.5],
  ["almond proposal", "light", "default", "#76428c", "#f1dfc5", 4.5],
  ["coconut cream proposal", "light", "default", "#76428c", "#fff9e8", 4.5],
  ["beeswax gold proposal", "light", "default", "#76428c", "#f0c96a", 4.5],
  ["cornstarch proposal", "light", "default", "#76428c", "#ece8d4", 4.5],
  ["bicarbonate tint proposal", "light", "default", "#76428c", "#dde9e5", 4.5],
  ["almond proposal", "dark", "default", "#e7ffc8", "#3f2c21", 4.5],
  ["coconut cream proposal", "dark", "default", "#e7ffc8", "#24332f", 4.5],
  ["beeswax gold proposal", "dark", "default", "#e7ffc8", "#5a4519", 4.5],
  ["cornstarch proposal", "dark", "default", "#e7ffc8", "#3c3b2d", 4.5],
  ["bicarbonate tint proposal", "dark", "default", "#e7ffc8", "#233a3b", 4.5],
  ["about section", "light", "default", "#76428c", "#fff9e8", 4.5],
  ["about section", "dark", "default", "#e7ffc8", "#24332f", 4.5],
  ["about muted text", "light", "default", "#76428c", "#fff9e8", 4.5],
  ["about muted text", "dark", "default", "#dfcfaf", "#24332f", 4.5],
  ["about heading", "light", "default", "#76428c", "#fff9e8", 4.5],
  ["about heading", "dark", "default", "#b299d8", "#24332f", 4.5],
  ["precautions card", "light", "default", "#76428c", "#f1dfc5", 4.5],
  ["precautions card", "dark", "default", "#e7ffc8", "#3f2c21", 4.5],
  ["about body", "light", "default", "#76428c", "#fbfbf3", 4.5],
  ["about body", "dark", "default", "#e7ffc8", "#071f26", 4.5],
  ["about title", "light", "default", "#76428c", "#fbfbf3", 4.5],
  ["about title", "dark", "default", "#b299d8", "#071f26", 4.5],
  ["about facts", "light", "default", "#76428c", "#fff9e8", 4.5],
  ["about facts", "dark", "default", "#e7ffc8", "#24332f", 4.5],
  ["about benefits", "light", "default", "#76428c", "#ece8d4", 4.5],
  ["about benefits", "dark", "default", "#e7ffc8", "#3c3b2d", 4.5],
  ["about ideal", "light", "default", "#76428c", "#dde9e5", 4.5],
  ["about ideal", "dark", "default", "#e7ffc8", "#233a3b", 4.5],
  ["buy price note", "light", "default", "#e7ffc8", "#0c5466", 4.5],
  ["buy price note", "dark", "default", "#e7ffc8", "#071f26", 4.5],
];

const themes = {
  light: {
    footer: ["#76428c", "#fbfbf3"],
    contact: ["#e7ffc8", "#0c5466"],
    navCta: ["#76428c", "#e7ffc8"],
    header: ["#76428c", "#fbfbf3"],
    headerHover: ["#76428c", "#e7ffc8"],
    themeToggle: ["#76428c", "#fbfbf3"],
    faq: ["#e7ffc8", "#0c5466"],
  },
  dark: {
    footer: ["#e7ffc8", "#0c5466"],
    contact: ["#e7ffc8", "#071f26"],
    navCta: ["#071f26", "#b1ffd3"],
    header: ["#e7ffc8", "#0c5466"],
    headerHover: ["#e7ffc8", "#0c5466"],
    themeToggle: ["#e7ffc8", "#0c5466"],
    faq: ["#e7ffc8", "#071f26"],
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
