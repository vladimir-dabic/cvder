// Local web app: editor UI, live preview, tool API and the in-app chat.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "./store.js";
import { runTool, toolDefs } from "./tools.js";
import { renderCv } from "./render.js";
import * as chat from "./chatbus.js";
import { openTerminal } from "./terminal.js";

const PORT = Number(process.env.PORT || 4747);
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 2_000_000) throw new Error("Body too large");
  }
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    // Only this app's own pages may call the API (blocks other sites from posting to localhost).
    const origin = req.headers.origin;
    if (req.method !== "GET" && origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { error: "Forbidden origin" });
    }
    if (req.method === "GET" && url.pathname === "/api/cv") {
      return send(res, 200, { cv: S.load(), rev: S.revision(), themes: S.THEMES, fonts: Object.entries(S.FONTS).map(([key, f]) => ({ key, label: f.label })), sectionTypes: S.SECTION_TYPES });
    }
    if (req.method === "GET" && url.pathname === "/api/rev") return send(res, 200, { rev: S.revision() });
    if (req.method === "GET" && url.pathname === "/api/tools") return send(res, 200, toolDefs);
    if (req.method === "POST" && url.pathname === "/api/tool") {
      const { name, input } = await readJson(req);
      return send(res, 200, { result: runTool(name, input), rev: S.revision() });
    }
    // --- chat proxy: browser <-> your Claude Code terminal session ---
    if (req.method === "GET" && url.pathname === "/api/chat") {
      return send(res, 200, { messages: chat.messages(Number(url.searchParams.get("after") || 0)), status: chat.status() });
    }
    if (req.method === "POST" && url.pathname === "/api/chat") return send(res, 200, chat.post(await readJson(req)));
    if (req.method === "POST" && url.pathname === "/api/chat/clear") return send(res, 200, (chat.clear(), { ok: true }));
    if (req.method === "POST" && url.pathname === "/api/chat/reply") return send(res, 200, chat.reply(await readJson(req)));
    if (req.method === "GET" && url.pathname === "/api/chat/next") {
      const ac = new AbortController();
      res.on("close", () => ac.abort());
      const wait = Math.min(Number(url.searchParams.get("wait") || 25), 55) * 1000;
      return send(res, 200, { messages: await chat.next(wait, ac.signal) });
    }
    if (req.method === "POST" && url.pathname === "/api/terminal") return send(res, 200, await openTerminal());
    if (req.method === "GET" && url.pathname === "/render") {
      const cv = S.load();
      const variant = url.searchParams.get("variant") || undefined;
      const resolved = S.resolve(cv, variant);
      const theme = url.searchParams.get("theme");
      if (theme && S.THEMES.includes(theme)) resolved.theme = theme;
      return send(res, 200, renderCv(resolved), TYPES[".html"]);
    }
    if (req.method === "GET") {
      const file = path.join(publicDir, url.pathname === "/" ? "index.html" : url.pathname);
      if (file.startsWith(publicDir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || "application/octet-stream");
      }
    }
    send(res, 404, { error: "Not found" });
  } catch (e) {
    send(res, 400, { error: String(e.message || e) });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`cvder: http://localhost:${PORT}`));
