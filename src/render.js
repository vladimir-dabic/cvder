// Renders a resolved CV to a standalone, printable HTML page. Themes are pure CSS over the same markup.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES } from "./store.js";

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

export function renderCv(cv) {
  const theme = THEMES.includes(cv.theme) ? cv.theme : "classic";
  const css = fs.readFileSync(path.join(themesDir, "base.css"), "utf8") + fs.readFileSync(path.join(themesDir, theme + ".css"), "utf8");
  const p = cv.profile || {};
  const contact = [p.email, p.phone, p.location, ...(p.links || [])].filter(Boolean);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(p.name || "CV")}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}</style></head>
<body class="theme-${theme}"><main class="page">
<header data-id="profile">
  <h1>${esc(p.name)}</h1>
  ${p.title ? `<div class="headline">${esc(p.title)}</div>` : ""}
  ${contact.length ? `<div class="contact">${contact.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}
  ${p.summary ? `<p class="summary">${esc(p.summary)}</p>` : ""}
</header>
${(cv.sections || [])
  .map(
    (s) => `<section class="sec sec-${esc(s.type)}" data-id="${esc(s.id)}"><h2>${esc(s.title)}</h2>
${s.items.map((i) => item(i, s.type)).join("\n")}
</section>`,
  )
  .join("\n")}
</main></body></html>`;
}
