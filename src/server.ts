// Local web app: editor UI, live preview, tool API and the in-app chat.
import http from "node:http";
import * as nodeModule from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as S from "./store.ts";
import { runTool, toolDefs, documents } from "./tools.ts";
import { renderCv } from "./render.ts";
import * as chat from "./chatbus.ts";
import { openTerminal } from "./terminal.ts";
import { toText } from "./importer.ts";
import * as G from "./guides.ts";
import * as T from "./terms.ts";
import * as W from "./workspace.ts";
import { exportPdf } from "./exporter.ts";
import { compareNow, listExports } from "./compare.ts";
import * as CP from "./checkpoints.ts";
import { chooseFolder, reveal } from "./finder.ts";

const PORT = Number(process.env.CVDER_PORT || 4747);
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
let appCache: { mtime: number; code: string } | null = null;
function appJs(): string {
  const file = path.join(publicDir, "app.ts");
  const mtime = fs.statSync(file).mtimeMs;
  if (appCache?.mtime !== mtime) {
    const strip = (nodeModule as { stripTypeScriptTypes?: (code: string, o: { mode: "strip" }) => string }).stripTypeScriptTypes;
    if (typeof strip !== "function") throw new Error("The editor needs Node 24 or newer (node:module stripTypeScriptTypes).");
    appCache = { mtime, code: strip(fs.readFileSync(file, "utf8"), { mode: "strip" }) };
  }
  return appCache.code;
}
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

function send(res: http.ServerResponse, status: number, body: unknown, type = "application/json; charset=utf-8"): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<any> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 25_000_000) throw new Error("Body too large");
  }
  return raw ? JSON.parse(raw) : {};
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  try {
    // Only this app's own pages may call the API (blocks other sites from posting to localhost).
    const origin = req.headers.origin;
    if (req.method !== "GET" && origin && origin !== `http://localhost:${PORT}` && origin !== `http://127.0.0.1:${PORT}`) {
      return send(res, 403, { error: "Forbidden origin" });
    }
    if (req.method === "GET" && url.pathname === "/api/cv") {
      return send(res, 200, { cv: S.load(), rev: S.revision(), themes: S.THEMES, customThemes: S.customThemes(), options: S.OPTIONS, palettes: S.PALETTES, density: S.DENSITY, minContrast: S.MIN_CONTRAST, fonts: Object.entries(S.FONTS).map(([key, f]) => ({ key, label: f.label })), sectionTypes: S.SECTION_TYPES });
    }
    if (req.method === "GET" && url.pathname === "/api/rev") return send(res, 200, { rev: S.revision() });
    if (req.method === "GET" && url.pathname === "/api/tools") return send(res, 200, toolDefs);
    if (req.method === "POST" && url.pathname === "/api/tool") {
      const { name, input } = await readJson(req);
      return send(res, 200, { result: await runTool(name, input), rev: S.revision() });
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
    // --- compare + exports log ---
    if (req.method === "GET" && url.pathname === "/api/compare") {
      const { label, changes, count } = compareNow(url.searchParams.get("compare") || "", url.searchParams.get("variant") || undefined);
      return send(res, 200, { label, changes, count });
    }
    if (req.method === "GET" && url.pathname === "/api/exports") return send(res, 200, listExports());
    if (req.method === "GET" && url.pathname === "/api/documents") return send(res, 200, documents());
    if (req.method === "GET" && url.pathname === "/api/status") return send(res, 200, CP.status(url.searchParams.get("variant") || undefined));
    if (req.method === "GET" && url.pathname === "/api/checkpoints") return send(res, 200, CP.listCheckpoints());
    if (req.method === "POST" && url.pathname === "/api/checkpoints") return send(res, 200, CP.saveCheckpoint(await readJson(req)));
    if (req.method === "POST" && url.pathname === "/api/checkpoints/delete") return send(res, 200, CP.deleteCheckpoint((await readJson(req)).id));
    // --- terms (autocomplete) + job match ---
    if (req.method === "GET" && url.pathname === "/api/terms") return send(res, 200, T.terms());
    if (req.method === "GET" && url.pathname === "/api/match") {
      const cv = S.load();
      const variant = url.searchParams.get("variant") || "";
      const v = S.findVariant(cv, variant);
      return send(res, 200, T.matchJob(S.resolve(cv, variant), v.jobAd || ""));
    }
    // --- workspace folder + PDF export ---
    if (req.method === "GET" && url.pathname === "/api/workspace") return send(res, 200, W.info());
    if (req.method === "POST" && url.pathname === "/api/workspace") {
      const body = await readJson(req);
      const dir = body.useDefault ? W.DEFAULT_DIR : body.path || (await chooseFolder());
      if (!dir) return send(res, 200, { cancelled: true, ...W.info() });
      const result = W.setWorkspace(dir);
      chat.reload();
      return send(res, 200, { ...result, ...W.info() });
    }
    if (req.method === "POST" && url.pathname === "/api/reveal") {
      const { file } = await readJson(req);
      const dir = W.dataDir();
      const target = file && path.resolve(file).startsWith(path.resolve(dir) + path.sep) ? file : dir;
      await reveal(target);
      return send(res, 200, { ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/export") return send(res, 200, await exportPdf(await readJson(req)));
    // --- import: file/text -> plain text -> a chat message for the terminal session ---
    if (req.method === "POST" && url.pathname === "/api/import") {
      const body = await readJson(req);
      const text = await toText(body);
      const mode = body.mode === "append" ? "append" : "replace";
      const source = body.name || "pasted text";
      const msg = chat.post({
        text:
          `Import this CV into cvder (mode: ${mode}). Read the "import" guide (get_guide) first, then write it with one import_cv call (mode "${mode}"). ` +
          `Source: ${source}.\n\n<cv_text>\n${text}\n</cv_text>`,
        display: `📄 Import ${mode === "append" ? "(append)" : "(replace)"}: ${source}, ${text.length} characters`,
      });
      return send(res, 200, { ok: true, chars: text.length, preview: text.slice(0, 400), message: msg.id });
    }
    // --- AI guides ---
    if (req.method === "GET" && url.pathname === "/api/guides") return send(res, 200, G.listGuides());
    const gm = url.pathname.match(/^\/api\/guides\/([a-z0-9-]+)(\/reset)?$/);
    if (gm && req.method === "GET") return send(res, 200, { name: gm[1], text: G.getGuide(gm[1]) });
    if (gm && req.method === "POST" && gm[2]) return send(res, 200, G.resetGuide(gm[1]));
    if (gm && req.method === "POST") return send(res, 200, G.saveGuide(gm[1], (await readJson(req)).text));
    if (req.method === "POST" && url.pathname === "/api/terminal") return send(res, 200, await openTerminal());
    if (req.method === "GET" && url.pathname === "/render") {
      const cv = S.load();
      const variant = url.searchParams.get("variant") || undefined;
      const compare = url.searchParams.get("compare");
      const diff = compare ? compareNow(compare, variant) : null;
      const resolved = diff ? diff.annotated : S.resolve(cv, variant);
      const theme = url.searchParams.get("theme");
      if (theme && S.THEMES.includes(theme)) resolved.theme = theme;
      return send(res, 200, renderCv(resolved, { paged: url.searchParams.get("paged") === "0" ? false : "url", diff: !!diff }), TYPES[".html"]);
    }
    if (req.method === "GET" && url.pathname === "/vendor/paged.polyfill.min.js") {
      const f = path.join(publicDir, "..", "node_modules", "pagedjs", "dist", "paged.polyfill.min.js");
      return send(res, 200, fs.readFileSync(f), TYPES[".js"]);
    }
    // The editor is written in TypeScript; the browser gets it with the types stripped (Node 24+, no build step).
    if (req.method === "GET" && url.pathname === "/app.js") return send(res, 200, appJs(), TYPES[".js"]);
    if (req.method === "GET") {
      const file = path.join(publicDir, url.pathname === "/" ? "index.html" : url.pathname);
      if (file.startsWith(publicDir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || "application/octet-stream");
      }
    }
    send(res, 404, { error: "Not found" });
  } catch (e) {
    send(res, 400, { error: String((e as Error).message || e) });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`cvder: http://localhost:${PORT}`));
