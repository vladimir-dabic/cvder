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

// Sections that the two-column themes put in the side column.
const SIDE_TYPES = new Set(["skills"]);

export function renderCv(cv) {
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
  // Every block carries its original position (order), so themes can regroup columns without losing order.
  const section = (s, i) => `<section class="sec sec-${esc(s.type)}" data-id="${esc(s.id)}" style="order:${i + 1}"><h2>${esc(s.title)}</h2>
${s.items.map((it) => item(it, s.type)).join("\n")}
</section>`;
  const sections = (cv.sections || []).map((s, i) => ({ s, html: section(s, i) }));
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(p.name || "CV")}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
${font.link}
<style>${css}</style></head>
<body class="theme-${theme}"${dataAttrs}><main class="page">
<div class="col-side">
<header data-id="profile" style="order:0">
  <h1>${esc(p.name)}</h1>
  ${p.title ? `<div class="headline">${esc(p.title)}</div>` : ""}
  ${contact.length ? `<div class="contact">${contact.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
  ${p.summary ? `<p class="summary">${esc(p.summary)}</p>` : ""}
</header>
${sections.filter((x) => SIDE_TYPES.has(x.s.type)).map((x) => x.html).join("\n")}
</div>
<div class="col-main">
${sections.filter((x) => !SIDE_TYPES.has(x.s.type)).map((x) => x.html).join("\n")}
</div>
</main></body></html>`;
}
