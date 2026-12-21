import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("local server rebuilds and reloads after a source edit", { timeout: 30000 }, async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), "beok-dev-test-"));
  let child;
  const abort = new AbortController();
  try {
    for (const name of ["assets", "locales", "src"]) {
      await cp(path.join(root, name), path.join(fixture, name), { recursive: true });
    }
    await mkdir(path.join(fixture, "tools"));
    for (const name of ["build.mjs", "site.config.json", "_headers", "tools/dev.mjs"]) {
      await cp(path.join(root, name), path.join(fixture, name));
    }
    child = spawn(process.execPath, ["tools/dev.mjs", "--port=0"], {
      cwd: fixture,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stderr.on("data", (chunk) => { output += chunk; });
    const port = await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code) => reject(new Error(`Server exited ${code}: ${output}`)));
      child.stdout.on("data", (chunk) => {
        output += chunk;
        const match = /Local staging site: http:\/\/127\.0\.0\.1:(\d+)\//.exec(output);
        if (match) resolve(match[1]);
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const page = await fetch(`${base}/en/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /EventSource\("\/__beok_reload"\)/);
    assert.match(html, /<picture class="hero-picture">/);
    assert.match(html, /hero-mobile-640\.webp 640w/);
    assert.doesNotMatch(html, /exploded-layer|hero\.titleFirst|scene\.label/);
    assert.doesNotMatch(html, /gsap|ScrollTrigger/i);
    assert.equal((await fetch(`${base}/assets/img/main.png`)).status, 404);
    assert.equal((await fetch(`${base}/assets/img/main_mobile.png`)).status, 404);
    assert.equal((await fetch(`${base}/assets/img/hero-mobile-640.webp`)).status, 200);
    assert.equal((await fetch(`${base}/assets/js/vendor/gsap.min.js`)).status, 404);
    assert.equal((await fetch(`${base}/assets/img/layers/lid.webp`)).status, 404);
    const css = await fetch(`${base}/assets/css/styles.css`);
    assert.match(css.headers.get("content-type"), /^text\/css/);
    assert.equal((await fetch(`${base}/missing`)).status, 404);

    const events = await fetch(`${base}/__beok_reload`, { signal: abort.signal });
    const reader = events.body.getReader();
    const templatePath = path.join(fixture, "src", "index.template.html");
    const template = await readFile(templatePath, "utf8");
    await writeFile(templatePath, template.replace("</body>", "<!-- dev-test-marker --></body>"));
    let message = "";
    while (!message.includes("data: reload")) {
      const { value, done } = await reader.read();
      assert.equal(done, false, output);
      message += new TextDecoder().decode(value);
    }
    const updated = await fetch(`${base}/en/`);
    assert.match(await updated.text(), /dev-test-marker/);
  } finally {
    abort.abort();
    if (child && child.exitCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await exited;
    }
    await rm(fixture, { recursive: true, force: true });
  }
});
