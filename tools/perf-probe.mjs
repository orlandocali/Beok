import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlibConstants } from "node:zlib";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function usage() {
  return [
    "Usage:",
    "  node tools/perf-probe.mjs --build=dist [--url=/pt/?qa=final] [--out=perf/result.json] [--headed]",
    "  Optional scroll controls: --gestures=20 --fixed-height=8500 --css-file=scratch.css",
    "  node tools/perf-probe.mjs --compare a.json b.json",
  ].join("\n");
}

function parseArgs(args) {
  if (args[0] === "--compare") {
    if (args.length !== 3) throw new Error(usage());
    return { compare: args.slice(1) };
  }
  const options = {};
  for (const arg of args) {
    if (arg === "--headed") {
      options.headed = "1";
      continue;
    }
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (!match) throw new Error(usage());
    options[match[1]] = match[2];
  }
  if (options.build === undefined) options.build = "dist";
  if (options.url === undefined) options.url = "/pt/?qa=final";
  if (options.runs === undefined) options.runs = "5";
  return options;
}

const mimeTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
};

function classifyResource(url, type, mime) {
  const lower = url.toLowerCase();
  if (type === "Script" || mime.includes("javascript") || lower.endsWith(".js")) return "js";
  if (type === "Document" || mime.includes("html") || lower.endsWith(".html") || /\/(?:\?|$)/.test(lower)) return "html";
  if (type === "Stylesheet" || mime.includes("css") || lower.endsWith(".css")) return "css";
  if (mime.includes("font") || lower.endsWith(".woff2")) return "fonts";
  if (type === "Image" || mime.startsWith("image/")) return "images";
  return "other";
}

async function createCompressedServer(directory) {
  const resolved = path.resolve(directory);
  await access(resolved);
  const cache = new Map();
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      let relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (!relative || relative.endsWith("/")) relative += "index.html";
      const file = path.resolve(resolved, relative);
      if (!file.startsWith(`${resolved}${path.sep}`) || file === resolved) {
        response.writeHead(403).end();
        return;
      }
      let item = cache.get(file);
      if (!item) {
        const source = await readFile(file);
        const content = brotliCompressSync(source, {
          params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
        });
        item = {
          content,
          mime: mimeTypes[path.extname(file).toLowerCase()] || "application/octet-stream",
          hash: createHash("sha1").update(source).digest("hex"),
        };
        cache.set(file, item);
      }
      response.writeHead(200, {
        "Content-Type": item.mime,
        "Content-Encoding": "br",
        "Content-Length": item.content.length,
        "Cache-Control": "no-cache",
        ETag: `"${item.hash}"`,
        Vary: "Accept-Encoding",
      });
      if (request.method === "HEAD") response.end();
      else response.end(item.content);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") response.writeHead(404).end();
      else {
        console.error(error);
        response.writeHead(500).end();
      }
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  return candidates.find((candidate) => {
    try {
      return fileExists(candidate);
    } catch {
      return false;
    }
  });
}

function fileExists(file) {
  const fs = process.getBuiltinModule("node:fs");
  fs.accessSync(file);
  return true;
}

async function httpJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`);
  return response.json();
}

class CdpClient {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.socket = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.socket.addEventListener("open", resolve, { once: true });
      this.socket.addEventListener("error", reject, { once: true });
    });
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const request = this.pending.get(message.id);
        if (!request) return;
        this.pending.delete(message.id);
        if (message.error) request.reject(new Error(message.error.message));
        else request.resolve(message.result);
        return;
      }
      for (const listener of this.listeners.get(message.method) || []) listener(message.params);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) || [];
    listeners.push(listener);
    this.listeners.set(method, listeners);
    return () => {
      const next = this.listeners.get(method) || [];
      this.listeners.set(method, next.filter((item) => item !== listener));
    };
  }

  once(method, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  close() {
    this.socket.close();
  }
}

async function launchBrowser(headed = false) {
  const executable = findBrowser();
  if (!executable) throw new Error("Chromium-compatible browser not found; set BROWSER_PATH");
  const profile = await mkdtemp(path.join(os.tmpdir(), "beok-perf-"));
  const child = spawn(executable, [
    ...(headed ? [] : ["--headless=new"]),
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--disable-extensions",
    "--disable-sync",
    ...(headed ? ["--enable-gpu-rasterization", "--window-size=900,1000"] : []),
    "--metrics-recording-only",
    "--no-first-run",
    "--no-sandbox",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  const wsUrl = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Browser did not expose CDP:\n${stderr}`)), 15000);
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderr);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    });
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`Browser exited with ${code}:\n${stderr}`)));
  });
  const { port } = new URL(wsUrl);
  let pages;
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      pages = await httpJson(`http://127.0.0.1:${port}/json/list`);
      if (pages.find((page) => page.type === "page")) break;
    } catch {}
    await delay(100);
  }
  const page = pages?.find((entry) => entry.type === "page");
  if (!page) throw new Error("CDP page target unavailable");
  const cdp = new CdpClient(page.webSocketDebuggerUrl);
  await cdp.connect();
  return {
    cdp,
    async close() {
      if (child.exitCode === null) {
        try {
          await cdp.send("Browser.close");
        } catch {
          cdp.close();
          child.kill("SIGTERM");
        }
      }
      if (child.exitCode === null) {
        await Promise.race([
          new Promise((resolve) => child.once("exit", resolve)),
          delay(10000),
        ]);
      }
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          await rm(profile, { recursive: true, force: true });
          return;
        } catch (error) {
          if (error.code !== "EBUSY" && error.code !== "EPERM") throw error;
          await delay(500);
        }
      }
      console.error(`Retaining locked temporary browser profile: ${profile}`);
    },
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function evaluate(cdp, expression, awaitPromise = false) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result.value;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))];
}

function standardDeviation(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / values.length);
}

function round(value, places = 3) {
  const multiplier = 10 ** places;
  return Math.round((value + Number.EPSILON) * multiplier) / multiplier;
}

const observerScript = `(() => {
  window.__beokProbe = { lcp: 0, lcpElement: "none", cls: 0, longTaskMs: 0 };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__beokProbe.lcp = entry.startTime;
        const element = entry.element;
        window.__beokProbe.lcpElement = element
          ? [element.tagName.toLowerCase(), element.id ? "#" + element.id : "", element.className && typeof element.className === "string" ? "." + element.className.trim().split(/\\\\s+/).join(".") : ""].filter(Boolean).join("")
          : entry.url || "unknown";
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__beokProbe.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__beokProbe.longTaskMs += entry.duration;
    }).observe({ type: "longtask", buffered: true });
  } catch (error) {
    window.__beokProbe.error = String(error);
  }
})()`;

const rAFScript = `(() => {
  const started = performance.now();
  window.__beokRaf = { started, deltas: [], beforeY: scrollY, afterY: scrollY };
  let previous;
  function frame(time) {
    if (previous !== undefined) window.__beokRaf.deltas.push(time - previous);
    previous = time;
    window.__beokRaf.afterY = scrollY;
    if (time - started < 6000) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})()`;

async function dispatchTouchScroll(cdp, distance, durationMs) {
  const point = (y) => [{ x: 195, y, radiusX: 2, radiusY: 2, force: 1, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: point(700),
  });
  const steps = Math.max(1, Math.round(durationMs / 32));
  for (let step = 1; step <= steps; step++) {
    await delay(durationMs / steps);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(700 - ((distance * step) / steps)),
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
}

async function runOnce(cdp, baseUrl, url, runNumber, settings = {}) {
  await cdp.send("Network.enable");
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Performance.enable");
  await cdp.send("Network.clearBrowserCache");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.setBypassServiceWorker", { bypass: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200 * 1024,
    uploadThroughput: 100 * 1024,
    connectionType: "cellular3g",
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
    screenWidth: 390,
    screenHeight: 844,
    positionX: 0,
    positionY: 0,
  });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await cdp.send("DOM.enable");
  const layerSnapshots = [];
  const layerOff = cdp.on("LayerTree.layerTreeDidChange", ({ layers }) => {
    if (layers) {
      layerSnapshots.splice(0, layerSnapshots.length, ...layers);
    }
  });
  await cdp.send("LayerTree.enable");
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: observerScript });

  const transfer = { js: 0, html: 0, css: 0, fonts: 0, images: 0, other: 0, total: 0 };
  const responses = new Map();
  const requestOff = cdp.on("Network.responseReceived", ({ requestId, response, type }) => {
    responses.set(requestId, { url: response.url, type, mime: response.mimeType || "" });
  });
  const loadingOff = cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
    const response = responses.get(requestId);
    if (!response || !Number.isFinite(encodedDataLength)) return;
    const bucket = classifyResource(response.url, response.type, response.mime);
    transfer[bucket] += encodedDataLength;
    transfer.total += encodedDataLength;
  });

  const loaded = cdp.once("Page.loadEventFired", 60000);
  await cdp.send("Page.navigate", { url: `${baseUrl}${url}` });
  await loaded;
  if (settings.fixedHeight) {
    await evaluate(cdp, `document.body.style.minHeight=${JSON.stringify(`${settings.fixedHeight}px`)}`);
  }
  if (settings.css) {
    await evaluate(cdp, `(() => {
      const style = document.createElement("style");
      style.textContent = ${JSON.stringify(settings.css)};
      document.head.append(style);
    })()`);
  }
  await delay(3500);

  const traceEvents = [];
  const traceOff = cdp.on("Tracing.dataCollected", ({ value }) => traceEvents.push(...value));
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,blink.user_timing,v8.execute,toplevel,cc,viz,latencyInfo,disabled-by-default-devtools.timeline.frame",
    transferMode: "ReportEvents",
    options: "sampling-frequency=1000",
  });
  await evaluate(cdp, rAFScript);
  const scrollStarted = await evaluate(cdp, "performance.now()");
  const height = await evaluate(cdp, "Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)");
  const gestureCount = Number.parseInt(settings.gestures, 10) || 12;
  try {
    for (let gesture = 0; gesture < gestureCount; gesture++) {
      await dispatchTouchScroll(cdp, 640, 420);
      await delay(35);
    }
  } finally {
    await delay(1000);
    const complete = cdp.once("Tracing.tracingComplete", 60000);
    await cdp.send("Tracing.end");
    await complete;
    traceOff();
  }
  const scrollEnded = await evaluate(cdp, "performance.now()");

  const values = await evaluate(cdp, `({
    probe: window.__beokProbe,
    raf: window.__beokRaf
  })`);
  requestOff();
  loadingOff();
  await cdp.send("LayerTree.disable");
  await delay(50);
  await cdp.send("LayerTree.enable");
  await delay(100);
  layerOff();

  const mainThread = { scriptingMs: 0, styleMs: 0, layoutMs: 0, paintMs: 0, compositeMs: 0 };
  const scripting = /^(FunctionCall|EvaluateScript|V8Execute|V8\.Execute|RunMicrotasks|TimerFire|EventDispatch)$/;
  for (const event of traceEvents) {
    const duration = event.dur ? event.dur / 1000 : 0;
    if (!duration) continue;
    if (scripting.test(event.name)) mainThread.scriptingMs += duration;
    else if (/^(UpdateLayoutTree|RecalculateStyles)$/.test(event.name)) mainThread.styleMs += duration;
    else if (event.name === "Layout") mainThread.layoutMs += duration;
    else if (/^(Paint|PaintImage|PaintArtifactCompositor)$/.test(event.name)) mainThread.paintMs += duration;
    else if (/^(CompositeLayers|CompositorCommit|Commit|SubmitCompositorFrame|DrawFrame)$/.test(event.name)) mainThread.compositeMs += duration;
  }
  for (const key of Object.keys(mainThread)) mainThread[key] = round(mainThread[key]);
  const traceSummary = {};
  for (const event of traceEvents) {
    if (!/(Composite|Commit|DrawFrame|BeginFrame|Paint|Raster|Tile)/.test(event.name)) continue;
    const current = traceSummary[event.name] || { count: 0, durationMs: 0 };
    current.count++;
    current.durationMs += event.dur ? event.dur / 1000 : 0;
    traceSummary[event.name] = current;
  }
  for (const value of Object.values(traceSummary)) value.durationMs = round(value.durationMs);
  const traceCompositeNames = [
    "Surface::CommitFrame",
    "ProxyImpl::Commit",
    "LayerTreeHostImpl::BeginCommit",
    "LayerTreeHostImpl::FinishCommit",
  ];
  const traceCompositeMs = round(
    traceCompositeNames.reduce((sum, name) =>
      sum + (traceSummary[name]?.durationMs || 0), 0),
  );

  const deltas = values.raf?.deltas || [];
  const frameEventNames = [
    "BeginFrame",
    "DrawFrame",
    "FramePresented",
    "DroppedFrame",
    "DisplayItemList",
  ];
  const frameEvents = Object.fromEntries(
    frameEventNames.map((name) => [
      name,
      traceEvents.filter((event) => event.name === name).length,
    ]),
  );
  const tracePresented = frameEvents.FramePresented || frameEvents.DrawFrame;
  const traceDropped = frameEvents.DroppedFrame;
  const opportunityFrames = tracePresented + traceDropped;
  const layers = [];
  for (const layer of layerSnapshots) {
    let name = `layer-${layer.layerId}`;
    if (layer.backendNodeId) {
      try {
        const described = await cdp.send("DOM.describeNode", { backendNodeId: layer.backendNodeId });
        const node = described.node;
        name = node.nodeName?.toLowerCase() || name;
        const attributes = node.attributes || [];
        for (let index = 0; index < attributes.length; index += 2) {
          const attr = attributes[index];
          const value = attributes[index + 1];
          if (value && (attr === "class" || attr === "id")) {
            name += `${attr === "id" ? "#" : "."}${value.split(/\s+/).join(".")}`;
          }
        }
      } catch {}
    }
    const width = layer.width || 0;
    const height = layer.height || 0;
    layers.push({
      id: layer.layerId,
      name,
      width,
      height,
      estimatedBytes: Math.round(width * height * 4),
      compositingReasons: layer.compositingReasons || [],
    });
  }
  return {
    run: runNumber,
    lcpMs: round(values.probe?.lcp || 0),
    lcpElement: values.probe?.lcpElement || "unknown",
    cls: round(values.probe?.cls || 0, 6),
    longTaskMs: round(values.probe?.longTaskMs || 0),
    transfer: Object.fromEntries(Object.entries(transfer).map(([key, value]) => [key, Math.round(value)])),
    mainThread,
    traceCompositeMs,
    traceSummary,
    scroll: {
      durationMs: round(scrollEnded - scrollStarted),
      rafP50Ms: round(percentile(deltas, 0.5)),
      rafP95Ms: round(percentile(deltas, 0.95)),
      framesOver16_7: round(deltas.length ? (deltas.filter((value) => value > 16.7).length / deltas.length) * 100 : 0),
      framesOver33: round(deltas.length ? (deltas.filter((value) => value > 33).length / deltas.length) * 100 : 0),
      frames: deltas.length,
      scrollPixels: Math.max(0, Math.round((values.raf?.afterY || 0) - (values.raf?.beforeY || 0))),
      pageHeight: height,
      gestureCount,
      gestureDistance: 640,
      presentedFrames: tracePresented,
      droppedFrames: traceDropped,
      droppedShare: opportunityFrames ? round((traceDropped / opportunityFrames) * 100) : 0,
      frameMethod: "cc/viz trace",
      frameEvents,
    },
    layers: {
      count: layers.length,
      estimatedBytes: layers.reduce((sum, layer) => sum + layer.estimatedBytes, 0),
      items: layers,
    },
  };
}

function numericPaths(run) {
  return {
    "lcpMs": run.lcpMs,
    "cls": run.cls,
    "longTaskMs": run.longTaskMs,
    "transfer.js": run.transfer.js,
    "transfer.html": run.transfer.html,
    "transfer.css": run.transfer.css,
    "transfer.fonts": run.transfer.fonts,
    "transfer.images": run.transfer.images,
    "transfer.total": run.transfer.total,
    "mainThread.scriptingMs": run.mainThread.scriptingMs,
    "mainThread.styleMs": run.mainThread.styleMs,
    "mainThread.layoutMs": run.mainThread.layoutMs,
    "mainThread.paintMs": run.mainThread.paintMs,
    "mainThread.compositeMs": run.mainThread.compositeMs,
    "scroll.rafP50Ms": run.scroll.rafP50Ms,
    "scroll.rafP95Ms": run.scroll.rafP95Ms,
    "scroll.framesOver16_7": run.scroll.framesOver16_7,
    "scroll.framesOver33": run.scroll.framesOver33,
    "scroll.durationMs": run.scroll.durationMs,
    "scroll.frames": run.scroll.frames,
    "scroll.presentedFrames": run.scroll.presentedFrames,
    "scroll.droppedFrames": run.scroll.droppedFrames,
    "scroll.droppedShare": run.scroll.droppedShare,
  };
}

function summarize(runs) {
  const paths = Object.keys(numericPaths(runs[0]));
  const medianValues = {};
  const stdDev = {};
  for (const key of paths) {
    const values = runs.map((run) => numericPaths(run)[key]);
    medianValues[key] = median(values);
    stdDev[key] = standardDeviation(values);
  }
  const medianRun = {
    lcpMs: round(medianValues.lcpMs),
    lcpElement: runs.map((run) => run.lcpElement).sort((a, b) =>
      runs.filter((item) => item.lcpElement === b).length -
      runs.filter((item) => item.lcpElement === a).length,
    )[0],
    cls: round(medianValues.cls, 6),
    longTaskMs: round(medianValues.longTaskMs),
    transfer: {
      js: Math.round(medianValues["transfer.js"]),
      html: Math.round(medianValues["transfer.html"]),
      css: Math.round(medianValues["transfer.css"]),
      fonts: Math.round(medianValues["transfer.fonts"]),
      images: Math.round(medianValues["transfer.images"]),
      other: Math.round(medianValues["transfer.other"] || 0),
      total: Math.round(medianValues["transfer.total"]),
    },
    mainThread: {
      scriptingMs: round(medianValues["mainThread.scriptingMs"]),
      styleMs: round(medianValues["mainThread.styleMs"]),
      layoutMs: round(medianValues["mainThread.layoutMs"]),
      paintMs: round(medianValues["mainThread.paintMs"]),
      compositeMs: round(medianValues["mainThread.compositeMs"]),
    },
    scroll: {
      rafP50Ms: round(medianValues["scroll.rafP50Ms"]),
      rafP95Ms: round(medianValues["scroll.rafP95Ms"]),
      framesOver16_7: round(medianValues["scroll.framesOver16_7"]),
      framesOver33: round(medianValues["scroll.framesOver33"]),
      durationMs: round(medianValues["scroll.durationMs"]),
      frames: Math.round(medianValues["scroll.frames"]),
      presentedFrames: Math.round(medianValues["scroll.presentedFrames"]),
      droppedFrames: Math.round(medianValues["scroll.droppedFrames"]),
      droppedShare: round(medianValues["scroll.droppedShare"]),
    },
  };
  return { median: medianRun, stdDev: Object.fromEntries(Object.entries(stdDev).map(([key, value]) => [key, round(value, 6)])) };
}

function comparisonValue(report, key) {
  const parts = key.split(".");
  let value = report.median;
  for (const part of parts) value = value?.[part];
  return value;
}

function printComparison(before, after) {
  const rows = [
    ["LCP", "lcpMs", "ms"],
    ["CLS", "cls", ""],
    ["long tasks", "longTaskMs", "ms"],
    ["transfer total", "transfer.total", "B"],
    ["JS transfer", "transfer.js", "B"],
    ["HTML transfer", "transfer.html", "B"],
    ["CSS transfer", "transfer.css", "B"],
    ["font transfer", "transfer.fonts", "B"],
    ["image transfer", "transfer.images", "B"],
    ["scripting", "mainThread.scriptingMs", "ms"],
    ["style recalc", "mainThread.styleMs", "ms"],
    ["layout", "mainThread.layoutMs", "ms"],
    ["paint", "mainThread.paintMs", "ms"],
    ["composite", "mainThread.compositeMs", "ms"],
    ["rAF p50", "scroll.rafP50Ms", "ms"],
    ["rAF p95", "scroll.rafP95Ms", "ms"],
    ["frames >16.7", "scroll.framesOver16_7", "pp"],
    ["frames >33", "scroll.framesOver33", "pp"],
    ["scroll duration", "scroll.durationMs", "ms"],
    ["presented frames", "scroll.presentedFrames", ""],
    ["dropped frames", "scroll.droppedFrames", ""],
  ];
  console.log("metric | before | after | delta");
  for (const [label, key, unit] of rows) {
    const a = comparisonValue(before, key);
    const b = comparisonValue(after, key);
    const delta = b - a;
    const sign = delta > 0 ? "+" : "";
    console.log(`${label} | ${a}${unit} | ${b}${unit} | ${sign}${round(delta, 6)}${unit}`);
  }
}

function printSummary(report) {
  const value = report.median;
  console.log(
    `LCP ${value.lcpMs}ms (${value.lcpElement}); CLS ${value.cls}; transfer ${value.transfer.total}B ` +
    `(JS ${value.transfer.js}, HTML ${value.transfer.html}, CSS ${value.transfer.css}, fonts ${value.transfer.fonts}, images ${value.transfer.images}); ` +
    `scroll ${value.scroll.durationMs}ms, rAF diagnostic p95 ${value.scroll.rafP95Ms}ms/${value.scroll.frames} frames, ` +
    `presented ${value.scroll.presentedFrames}, dropped ${value.scroll.droppedFrames}; long tasks ${value.longTaskMs}ms`,
  );
}

async function compare(files) {
  const [before, after] = await Promise.all(files.map(async (file) =>
    JSON.parse(await readFile(path.resolve(file), "utf8")),
  ));
  printComparison(before, after);
}

async function run(options) {
  const runCount = Number.parseInt(options.runs, 10);
  if (!Number.isInteger(runCount) || runCount < 1) throw new Error("--runs must be a positive integer");
  const server = await createCompressedServer(path.resolve(options.build));
  const browser = await launchBrowser(Object.hasOwn(options, "headed"));
  const settings = {
    fixedHeight: Number.parseInt(options["fixed-height"], 10) || 0,
    gestures: options.gestures,
    css: options["css-file"] ? await readFile(path.resolve(options["css-file"]), "utf8") : "",
  };
  try {
    const runs = [];
    for (let index = 1; index <= runCount; index++) {
      console.error(`Run ${index}/${runCount}`);
      runs.push(await runOnce(browser.cdp, server.baseUrl, options.url, index, settings));
    }
    const summary = summarize(runs);
    const report = {
      version: 1,
      createdAt: new Date().toISOString(),
      browser: await evaluate(browser.cdp, "navigator.userAgent"),
      build: path.resolve(options.build),
      url: options.url,
      runs: runs.length,
      scrollMethod: {
        headed: Object.hasOwn(options, "headed"),
        fixedHeightPx: settings.fixedHeight,
        gestureCount: Number.parseInt(settings.gestures, 10) || 12,
        gestureDistancePx: 640,
        cpuThrottle: 4,
      },
      ...summary,
      rawRuns: runs,
    };
    if (options.out) {
      const output = path.resolve(options.out);
      await mkdir(path.dirname(output), { recursive: true });
      await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
      await access(output);
    }
    printSummary(report);
    return report;
  } finally {
    await browser.close();
    await server.close();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.compare) await compare(options.compare);
  else await run(options);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
