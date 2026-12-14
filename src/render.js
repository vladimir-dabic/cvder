// Renders a resolved CV to a standalone, printable HTML page. Themes are pure CSS over the same markup.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FONTS, baseTheme, cleanOptions } from "./store.js";

const themesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "themes");

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function dates(i) {
  if (!i.from && !i.to) return "";
  return `<span class="dates">${esc(i.from)}${i.from && i.to ? " – " : ""}${esc(i.to)}</span>`;
}

function item(i, type) {
  if (type === "skills") {
    return `<div class="item skill" data-id="${esc(i.id)}"><span class="skill-name">${esc(i.title)}</span><span class="skill-text">${esc(i.text)}</span></div>`;
  }
  if (type === "text") {
    return `<div class="item text" data-id="${esc(i.id)}">${i.title ? `<h3>${esc(i.title)}</h3>` : ""}<p>${esc(i.text)}</p></div>`;
  }
  const bullets = (i.bullets || []).filter(Boolean);
  return `<div class="item" data-id="${esc(i.id)}">
  <div class="item-head"><h3>${esc(i.title)}</h3>${dates(i)}</div>
  <div class="item-sub">${[i.org, i.location].filter(Boolean).map(esc).join(" · ")}</div>
  ${i.text ? `<p>${esc(i.text)}</p>` : ""}
  ${bullets.length ? `<ul>${bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
</div>`;
}

function fontCss(key) {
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
export function renderCv(cv, { paged = false } = {}) {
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
    (opts.accent ? `\n:root, body { --accent: ${opts.accent}; }` : "");
  const dataAttrs = Object.entries(opts)
    .filter(([k]) => k !== "accent")
    .map(([k, v]) => ` data-${k}="${esc(v)}"`)
    .join("");
  const p = cv.profile || {};
  const contact = [p.email, p.phone, p.location, ...(p.links || [])].filter(Boolean);
  const section = (s) => `<section class="sec sec-${esc(s.type)}" data-id="${esc(s.id)}"><h2>${esc(s.title)}</h2>
${s.items.map((it) => item(it, s.type)).join("\n")}
</section>`;
  const header = `<header data-id="profile">
  <h1>${esc(p.name)}</h1>
  ${p.title ? `<div class="headline">${esc(p.title)}</div>` : ""}
  ${contact.length ? `<div class="contact">${contact.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
  ${p.summary ? `<p class="summary">${esc(p.summary)}</p>` : ""}
</header>`;
  const secs = cv.sections || [];
  // In two-column themes the side column holds name, contact and skills; the summary opens the main column.
  const sideHeader = `<header data-id="profile">
  <h1>${esc(p.name)}</h1>
  ${p.title ? `<div class="headline">${esc(p.title)}</div>` : ""}
  ${contact.length ? `<div class="contact">${contact.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
</header>`;
  const body = TWO_COLUMN.has(theme)
    ? `<div class="col-side">${sideHeader}
${secs.filter((s) => SIDE_TYPES.has(s.type)).map(section).join("\n")}
</div>
<div class="col-main">
${p.summary ? `<p class="summary main-summary" data-id="profile">${esc(p.summary)}</p>` : ""}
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
<html lang="en"${paged ? ' class="paged"' : ""}><head><meta charset="utf-8"><title>${esc(p.name || "CV")}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
${font.link}
<style>${css}</style>
${pagedHead}</head>
<body class="theme-${theme}"${dataAttrs}><main class="page">
${body}
</main></body></html>`;
}
