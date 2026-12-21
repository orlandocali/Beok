import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("locale indexing and purchase channel gates", async (t) => {
  const fixture = await mkdtemp(path.join(tmpdir(), "beok-locale-test-"));
  const run = (...args) => {
    const result = spawnSync(process.execPath, args, { cwd: fixture, encoding: "utf8" });
    if (result.error) throw result.error;
    return result;
  };
  const check = (env, expected = 0) => {
    const result = run("tools/seo-check.mjs", `--env=${env}`);
    assert.equal(result.status, expected, result.stderr || result.stdout);
  };
  try {
    for (const name of ["assets", "locales", "src"]) {
      await cp(path.join(root, name), path.join(fixture, name), { recursive: true });
    }
    await cp(path.join(root, "tools"), path.join(fixture, "tools"), { recursive: true });
    for (const name of ["build.mjs", "site.config.json", "_headers"]) {
      await cp(path.join(root, name), path.join(fixture, name));
    }
    const configPath = path.join(fixture, "site.config.json");
    const config = JSON.parse(await readFile(configPath, "utf8"));
    for (const code of ["es", "en"]) config.locales[code].status = "reviewed";
    for (const code of ["fr", "de", "pt"]) config.locales[code].status = "preview";
    await writeFile(configPath, JSON.stringify(config, null, 2));
    const build = run("build.mjs", "--env=production");
    assert.equal(build.status, 0, build.stderr || build.stdout);
    check("production");
    const productionHeaders = await readFile(path.join(fixture, "dist", "_headers"), "utf8");
    assert.doesNotMatch(productionHeaders, /X-Robots-Tag:\s*noindex/i);

    async function rejectsMutation(name, relative, mutate, env = "production") {
      await t.test(name, async () => {
        const file = path.join(fixture, "dist", relative);
        const original = await readFile(file, "utf8");
        const changed = mutate(original);
        assert.notEqual(changed, original, "mutation must change the fixture");
        try {
          await writeFile(file, changed);
          check(env, 1);
        } finally {
          await writeFile(file, original);
        }
      });
    }

    await rejectsMutation("preview must be noindex", "fr/index.html",
      (html) => html.replace('content="noindex, follow"', 'content="index, follow"'));
    await rejectsMutation("reviewed pages must be indexable", "en/index.html",
      (html) => html.replace('content="index, follow"', 'content="noindex, follow"'));
    await rejectsMutation("sitemap excludes previews", "sitemap.xml",
      (xml) => xml.replace("</urlset>", `  <url><loc>${config.siteUrl.production}/fr/</loc></url>\n</urlset>`));
    await rejectsMutation("hreflang excludes previews", "index.html",
      (html) => html.replace("</head>", `<link rel="alternate" hreflang="fr" href="${config.siteUrl.production}/fr/" /></head>`));
    await rejectsMutation("reviewed hreflang cluster is complete", "index.html",
      (html) => html.replace(/<link rel="alternate" hreflang="en"[^>]*\/>/, ""));
    await rejectsMutation("internal anchors have targets", "index.html",
      (html) => html.replace('href="#ingredientes"', 'href="#missing-section"'));

    await t.test("disabled WhatsApp emits no links or misleading purchase line", async () => {
      config.locales.fr.buy.whatsapp = false;
      await writeFile(configPath, JSON.stringify(config, null, 2));
      const rebuilt = run("build.mjs", "--env=production");
      assert.equal(rebuilt.status, 0, rebuilt.stderr || rebuilt.stdout);
      check("production");
      const html = await readFile(path.join(fixture, "dist", "fr", "index.html"), "utf8");
      assert.doesNotMatch(html, /wa\.me|data-wa-link|class="price"/);
      assert.match(html, /mailto:/);
    });

    await t.test("reviewed status requires a sign-off; draft and preview do not", async () => {
      assert.notEqual(run("tools/set-status.mjs", "fr", "reviewed").status, 0);
      assert.equal(run("tools/set-status.mjs", "fr", "draft").status, 0);
      assert.equal(run("tools/set-status.mjs", "fr", "preview").status, 0);
    });

    const staging = run("build.mjs", "--env=staging");
    assert.equal(staging.status, 0, staging.stderr || staging.stdout);
    check("staging");
    const stagingHeaders = await readFile(path.join(fixture, "dist", "_headers"), "utf8");
    for (const host of [":project", ":version.:project"]) {
      assert.ok(stagingHeaders.includes(`https://${host}.pages.dev/*\n  X-Robots-Tag: noindex`));
    }
    await rejectsMutation("staging pages must be noindex", "de/index.html",
      (html) => html.replace('content="noindex, nofollow"', 'content="index, follow"'), "staging");
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
