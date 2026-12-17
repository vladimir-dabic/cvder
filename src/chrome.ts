// Minimal headless-Chrome driver over the DevTools protocol (no puppeteer): open a page, wait until
// Paged.js has finished laying out the pages, then print it to PDF or take a screenshot.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BROWSERS = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter((p): p is string => !!p);

export const findBrowser = () => BROWSERS.find((p) => fs.existsSync(p));

/** A DevTools command sender: method + params (+ session), resolving with the result. */
export type Send = (method: string, params?: Record<string, unknown>, sessionId?: string) => Promise<any>;
export type PageSend = (method: string, params?: Record<string, unknown>) => Promise<any>;

async function launch(): Promise<{ send: Send; close: () => void }> {
  const bin = findBrowser();
  if (!bin) throw new Error("No Chrome/Chromium/Edge/Brave found.");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "cvder-chrome-"));
  const proc = spawn(bin, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const wsUrl = await new Promise<string>((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("Chrome did not start")), 15000);
    proc.stderr.on("data", (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on("exit", () => reject(new Error("Chrome exited")));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("DevTools connection failed")); });
  let id = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)!;
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };
  const send: Send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      pending.set(i, { resolve, reject });
      ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  const close = () => {
    try { ws.close(); } catch {}
    proc.kill();
    setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 1000);
  };
  return { send, close };
}

/** Open url, wait for Paged.js (html.paged-ready), run fn({ send, sessionId }), close Chrome. */
export async function withPagedPage<T>(url: string, fn: (page: { send: PageSend }) => Promise<T>, { width = 900, height = 1200, timeout = 30000 } = {}): Promise<T> {
  const browser = await launch();
  try {
    const { targetId } = await browser.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    const send: PageSend = (m, p) => browser.send(m, p, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await send("Page.enable");
    await send("Page.navigate", { url });
    const start = Date.now();
    for (;;) {
      const { result } = await send("Runtime.evaluate", {
        expression: `document.documentElement.classList.contains("paged-ready") ? Number(document.documentElement.dataset.pages || 0) : (document.readyState === "complete" && !document.documentElement.classList.contains("paged") ? -1 : 0)`,
        returnByValue: true,
      });
      if (result.value) break;
      if (Date.now() - start > timeout) throw new Error("Timed out waiting for the pages to be laid out");
      await new Promise((r) => setTimeout(r, 150));
    }
    await send("Runtime.evaluate", { expression: "document.fonts.ready", awaitPromise: true });
    return await fn({ send });
  } finally {
    browser.close();
  }
}

export async function printToPdf(url: string, file: string): Promise<{ pages: number }> {
  return withPagedPage(url, async ({ send }) => {
    const { data } = await send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
    const pages = (await send("Runtime.evaluate", { expression: "Number(document.documentElement.dataset.pages||0)", returnByValue: true })).result.value;
    return { pages };
  });
}

export async function screenshot(url: string, file: string, { width = 900 } = {}): Promise<void> {
  return withPagedPage(url, async ({ send }) => {
    const { result } = await send("Runtime.evaluate", { expression: "document.documentElement.scrollHeight", returnByValue: true });
    await send("Emulation.setDeviceMetricsOverride", { width, height: Math.min(result.value, 12000), deviceScaleFactor: 1, mobile: false });
    const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    fs.writeFileSync(file, Buffer.from(data, "base64"));
  });
}
