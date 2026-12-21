import { spawn, spawnSync } from "node:child_process";
import { watch } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const args = process.argv.slice(2);
const envArg = args.find((arg) => arg.startsWith("--env="));
const portArg = args.find((arg) => arg.startsWith("--port="));
const env = envArg?.slice(6) ?? "staging";
const portValue = portArg?.slice(7) ?? "4173";
const port = Number(portValue);
if (args.length !== (envArg ? 1 : 0) + (portArg ? 1 : 0) ||
    !["staging", "production"].includes(env) || !/^\d+$/.test(portValue) ||
    !Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error("Usage: node tools/dev.mjs [--env=staging|production] [--port=4173]");
}

const buildArgs = [path.join(root, "build.mjs"), `--env=${env}`];
const initial = spawnSync(process.execPath, buildArgs, { cwd: root, stdio: "inherit" });
if (initial.error) throw initial.error;
if (initial.status !== 0) throw new Error("Initial build failed");

const clients = new Set();
let building = false;
let pending = false;
let timer;
function rebuild() {
  if (building) {
    pending = true;
    return;
  }
  building = true;
  console.log("Rebuilding...");
  const child = spawn(process.execPath, buildArgs, { cwd: root, stdio: "inherit" });
  child.on("error", (error) => console.error("Could not start build:", error));
  child.on("close", (code) => {
    building = false;
    if (pending) {
      pending = false;
      rebuild();
    } else if (code === 0) {
      for (const client of clients) client.write("data: reload\n\n");
    } else {
      console.error("Build failed; fix the error to rebuild.");
    }
  });
}
const watchers = ["src", "locales", "assets"].map((name) =>
  watch(path.join(root, name), { recursive: true }, changed));
watchers.push(watch(root, (_event, name) => {
  if (!name || ["site.config.json", "_headers", "build.mjs"].includes(name.toString())) changed();
}));
function changed() {
  clearTimeout(timer);
  timer = setTimeout(rebuild, 150);
}
for (const watcher of watchers) {
  watcher.on("error", (error) => {
    console.error("File watcher failed:", error);
    process.exitCode = 1;
    server.close();
    for (const client of clients) client.end();
    for (const item of watchers) item.close();
  });
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};
const reloadScript = '<script>new EventSource("/__beok_reload").onmessage = () => location.reload();</script>';
const server = http.createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/__beok_reload" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(": connected\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  try {
    const pathname = decodeURIComponent(url.pathname);
    if (pathname.includes("\\") || pathname.includes("\0")) {
      res.writeHead(400).end("Bad request");
      return;
    }
    let file = path.resolve(dist, `.${pathname}`);
    if (file !== dist && !file.startsWith(dist + path.sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
    let data = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    if (ext === ".html") data = Buffer.from(data.toString("utf8").replace("</body>", `${reloadScript}</body>`));
    res.writeHead(200, { "Content-Type": types[ext] ?? "application/octet-stream", "Cache-Control": "no-store" });
    res.end(req.method === "HEAD" ? undefined : data);
  } catch (error) {
    if (error instanceof URIError) {
      res.writeHead(400).end("Bad request");
    } else if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      res.writeHead(404).end("Not found");
    } else {
      console.error("Request failed:", error);
      res.writeHead(500).end("Internal server error");
    }
  }
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Local ${env} site: http://127.0.0.1:${server.address().port}/ (Ctrl+C to stop)`);
});
