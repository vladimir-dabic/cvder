// Renders a resolved CV to a standalone, printable HTML page. Themes are pure CSS over the same markup.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FONTS, OPTIONS, baseTheme, cleanOptions } from "./store.ts";
import { TRUSTED } from "./diff.ts";
import type { Options, RenderCv, RenderItem, RenderSection, SectionType, Text } from "./types.ts";

const themesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "themes");

const ENT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ENT[c]);

// Text value: a string (escaped) or {__html} produced by the diff engine (built from escaped text).
const t = (v: Text | undefined): string => (v && typeof v === "object" ? (TRUSTED.has(v) ? v.__html : "") : esc(v));
const has = (v: Text | undefined): boolean => (v && typeof v === "object" ? TRUSTED.has(v) && !!v.__html : !!v);
const diffCls = (x: { _diff?: string } | undefined) => (x?._diff ? ` diff-${x._diff}` : "");

function roman(n: number): string {
  const r: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, sym] of r) while (n >= v) { out += sym; n -= v; }
  return out;
}

// data-f names the field a piece of text comes from ("item:<id>:title", "profile:name", "section:<id>",
// "item:<id>:bullets:<n>"), so the preview can edit it in place.
const F = (...parts: (string | number)[]) => ` data-f="${esc(parts.join(":"))}"`;

function dates(i: RenderItem): string {
  if (!has(i.from) && !has(i.to)) return "";
  const from = has(i.from) ? `<span${F("item", i.id, "from")}>${t(i.from)}</span>` : "";
  const to = has(i.to) ? `<span${F("item", i.id, "to")}>${t(i.to)}</span>` : "";
  return `<span class="dates">${from}${from && to ? " – " : ""}${to}</span>`;
}

function item(i: RenderItem, type: SectionType): string {
  const cls = diffCls(i);
  if (type === "skills") {
    return `<div class="item skill${cls}" data-id="${esc(i.id)}"><span class="skill-name"${F("item", i.id, "title")}>${t(i.title)}</span><span class="skill-text"${F("item", i.id, "text")}>${t(i.text)}</span></div>`;
  }
  if (type === "text") {
    return `<div class="item text${cls}" data-id="${esc(i.id)}">${has(i.title) ? `<h3${F("item", i.id, "title")}>${t(i.title)}</h3>` : ""}<p${F("item", i.id, "text")}>${t(i.text)}</p></div>`;
  }
  const bullets = (i.bullets || []).map((b, n): [Text, number] => [b, n]).filter(([b]) => has(b));
  const sub = ([["org", i.org], ["location", i.location]] as [string, Text | undefined][]).filter(([, v]) => has(v));
  return `<div class="item${cls}" data-id="${esc(i.id)}">
  <div class="item-head"><h3${F("item", i.id, "title")}>${t(i.title)}</h3>${dates(i)}</div>
  <div class="item-sub">${sub.map(([k, v]) => `<span${F("item", i.id, k)}>${t(v)}</span>`).join(" · ")}</div>
  ${has(i.text) ? `<p${F("item", i.id, "text")}>${t(i.text)}</p>` : ""}
  ${bullets.length ? `<ul>${bullets.map(([b, n]) => `<li${F("item", i.id, "bullets", n)}>${t(b)}</li>`).join("")}</ul>` : ""}
</div>`;
}

function fontCss(key: string): { link: string; css: string } {
  const f = FONTS[key];
  if (!f?.families) return { link: "", css: "" };
  const href = `https://fonts.googleapis.com/css2?${f.families.map((x) => "family=" + x).join("&")}&display=swap`;
  const vars = [`--font: ${f.body}, sans-serif`, `--head-font: ${f.head}, sans-serif`, f.dates && `--date-font: ${f.dates}, monospace`].filter(Boolean);
  return { link: `<link rel="stylesheet" href="${href}">`, css: `:root { ${vars.join("; ")}; }` };
}

// Two-column themes put these sections in the side column; every other theme keeps one flow in CV order.
const SIDE_TYPES = new Set(["skills"]);
const TWO_COLUMN = new Set(["sidebar"]);
const PAGED_FILE = path.join(themesDir, "..", "node_modules", "pagedjs", "dist", "paged.polyfill.min.js");

/**
 * Render a resolved CV to HTML.
 * paged: lay it out in real A4 pages with Paged.js (preview and PDF): "url" loads the script from the
 * app server, "inline" embeds it (for files opened from disk, e.g. PDF export).
 */
// Color overrides as CSS variables (themes define --accent, --ink and --muted).
function colorCss(opts: Options): string {
  const vars = [];
  if (opts.accent) vars.push(`--accent: ${opts.accent}`);
  if (opts.ink) vars.push(`--ink: ${opts.ink}`);
  if (opts.muted) vars.push(`--muted: ${opts.muted}`);
  return vars.length ? `\n:root, body { ${vars.join("; ")}; }` : "";
}

// Slider values as CSS. "body:not(#_)" outranks the theme and the preset options (data-* attributes).
// Page margins go to @page (paged preview + PDF) and --pad (plain fallback); a two-column theme keeps
// its left margin, which holds the side column.
function sliderCss(opts: Options, theme: string): string {
  const B = "body:not(#_)";
  const rules = [];
  const vars = [];
  if (opts.size != null) vars.push(`--size: ${opts.size}pt !important`);
  if (opts.secGap != null) vars.push(`--sec-gap: ${opts.secGap}px !important`);
  if (opts.itemGap != null) vars.push(`--item-gap: ${opts.itemGap}px !important`);
  if (vars.length) rules.push(`${B} { ${vars.join("; ")}; }`);
  if (opts.size != null) rules.push(`${B} .col-side { font-size: ${opts.size}pt !important; }`);
  if (opts.leading != null) rules.push(`${B}, ${B} .col-side { line-height: ${opts.leading} !important; }`);
  if (opts.nameSize != null) rules.push(`${B} h1 { font-size: ${opts.nameSize}em !important; }`);
  if (opts.h2Size != null) rules.push(`${B} h2 { font-size: ${opts.h2Size}em !important; }`);
  if (opts.titleGap != null) rules.push(`${B} h2 { margin-bottom: ${opts.titleGap}px !important; }`);
  if (opts.bulletGap != null) rules.push(`${B} li { margin-top: ${opts.bulletGap}px !important; margin-bottom: ${opts.bulletGap}px !important; }`);
  const y = opts.marginY, x = opts.marginX;
  if (y != null || x != null) {
    const m = [];
    if (y != null) m.push(`margin-top: ${y}mm`, `margin-bottom: ${y}mm`);
    if (x != null) m.push(`margin-right: ${x}mm`);
    if (x != null && !TWO_COLUMN.has(theme)) m.push(`margin-left: ${x}mm`);
    rules.push(`@page { ${m.join("; ")}; }`);
    if (!TWO_COLUMN.has(theme)) rules.push(`html:not(.paged) ${B} .page { padding: ${y ?? 15}mm ${x ?? 17}mm !important; }`);
  }
  return rules.length ? "\n" + rules.join("\n") : "";
}

export function renderCv(cv: RenderCv, { paged = false, diff = false }: { paged?: false | "url" | "inline"; diff?: boolean } = {}): string {
  const theme = baseTheme(cv.theme);
  const opts = cleanOptions(cv.options);
  let themeCss = fs.readFileSync(path.join(themesDir, theme + ".css"), "utf8");
  // A theme may load its own web fonts with @import; those must come first in the stylesheet.
  const imports = (themeCss.match(/^@import\s+url\([^)]*\)[^;\n]*;/gm) || []).join("\n");
  themeCss = themeCss.replace(/^@import\s+url\([^)]*\)[^;\n]*;/gm, "");
  const font = fontCss(cv.font);
  const css =
    imports +
    fs.readFileSync(path.join(themesDir, "base.css"), "utf8") +
    themeCss +
    font.css +
    fs.readFileSync(path.join(themesDir, "options.css"), "utf8") +
    colorCss(opts) +
    sliderCss(opts, theme) +
    (diff ? fs.readFileSync(path.join(themesDir, "diff.css"), "utf8") : "");
  const dataAttrs = Object.entries(opts)
    .filter(([k]) => Array.isArray(OPTIONS[k]?.values))
    .map(([k, v]) => ` data-${k}="${esc(v)}"`)
    .join("");
  const p = cv.profile || {};
  const contact = ([["email", p.email], ["phone", p.phone], ["location", p.location]] as [string, Text | undefined][]).concat((p.links || []).map((l, n): [string, Text | undefined] => [`links:${n}`, l]))
    .filter(([, v]) => has(v))
    .map(([k, v]) => `<span${F("profile", k)}>${t(v)}</span>`);
  // Section numbers as attributes: themes number sections with attr() (Paged.js breaks CSS counters).
  const section = (s: RenderSection, i: number) => `<section class="sec sec-${esc(s.type)}${diffCls(s)}" data-id="${esc(s.id)}"><h2 data-n="${i + 1}" data-nn="${String(i + 1).padStart(2, "0")}" data-roman="${roman(i + 1)}"${F("section", s.id)}>${t(s.title)}</h2>
${s.items.map((it: RenderItem) => item(it, s.type)).join("\n")}
</section>`;
  const header = `<header data-id="profile">
  <h1${F("profile", "name")}>${t(p.name)}</h1>
  ${has(p.title) ? `<div class="headline"${F("profile", "title")}>${t(p.title)}</div>` : ""}
  ${contact.length ? `<div class="contact">${contact.join("")}</div>` : ""}
  ${has(p.summary) ? `<p class="summary"${F("profile", "summary")}>${t(p.summary)}</p>` : ""}
</header>`;
  const secs = cv.sections || [];
  // In two-column themes the side column holds name, contact and skills; the summary opens the main column.
  const sideHeader = `<header data-id="profile">
  <h1${F("profile", "name")}>${t(p.name)}</h1>
  ${has(p.title) ? `<div class="headline"${F("profile", "title")}>${t(p.title)}</div>` : ""}
  ${contact.length ? `<div class="contact">${contact.join("")}</div>` : ""}
</header>`;
  const body = TWO_COLUMN.has(theme)
    ? `<div class="col-side">${sideHeader}
${secs.filter((s) => SIDE_TYPES.has(s.type)).map(section).join("\n")}
</div>
<div class="col-main">
${has(p.summary) ? `<p class="summary main-summary" data-id="profile"${F("profile", "summary")}>${t(p.summary)}</p>` : ""}
${secs.filter((s) => !SIDE_TYPES.has(s.type)).map(section).join("\n")}
</div>`
    : `${header}\n${secs.map(section).join("\n")}`;

  let pagedHead = "";
  if (paged) {
    const script = paged === "inline" ? `<script>${fs.readFileSync(PAGED_FILE, "utf8")}</script>` : `<script src="/vendor/paged.polyfill.min.js"></script>`;
    // After layout: report the page count to the editor (preview) and mark the document as ready (PDF export).
    // Preview look (screen only). Paged.js rewrites the page's stylesheets, so these live in a block it ignores.
    const screenCss = `<style data-pagedjs-ignore>@media screen {
  html, body { background: transparent !important; margin: 0; }
  .pagedjs_pages { display: flex !important; flex-direction: column; align-items: center; padding: 20px 0 28px; }
  .pagedjs_page { margin: 0 auto 22px !important; background-color: #fff; box-shadow: 0 1px 3px rgba(40,30,15,.12), 0 12px 40px rgba(40,30,15,.18); }
}</style>`;
    pagedHead = screenCss + `<script>window.PagedConfig = { auto: true, after: (flow) => {
  document.documentElement.dataset.pages = flow.total;
  document.documentElement.classList.add("paged-ready");
  try { window.parent.postMessage({ cvderPages: flow.total }, "*"); } catch (e) {}
} };</script>
${script}`;
  }
  return `<!DOCTYPE html>
<html lang="en"${paged ? ' class="paged"' : ""}><head><meta charset="utf-8"><title>${esc(typeof p.name === "string" ? p.name : "CV")}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
${font.link}
<style>${css}</style>
${pagedHead}</head>
<body class="theme-${theme}"${dataAttrs}><main class="page">
${body}
</main></body></html>`;
}
