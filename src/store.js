// CV data store: one JSON file (the "master" CV + its variants) and a snapshot per change.
// Every edit goes through mutate(), so the editor, the MCP server and the in-app chat
// all change the same data the same way, and every change can be undone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { dataDir, root } from "./workspace.js";

// Resolved on every call: the workspace folder can change while the app runs.
const cvFile = () => path.join(dataDir(), "cv.json");
const historyDir = () => path.join(dataDir(), "history");
const SAMPLE_FILE = path.join(root, "data", "sample.json");
const MAX_HISTORY = 300;

export const THEMES = ["classic", "modern", "compact", "sidebar", "timeline", "editorial", "terminal"];

// Style options: tweaks on top of any theme (themes/options.css). "theme" = keep what the theme does.
export const OPTIONS = {
  header: { label: "Header", values: ["theme", "left", "center", "right"] },
  density: { label: "Density", values: ["theme", "compact", "airy"] },
  name: { label: "Name size", values: ["theme", "s", "m", "l", "xl"] },
  h2: { label: "Section titles", values: ["theme", "underline", "caps", "plain", "bar", "pill"] },
  dates: { label: "Dates", values: ["theme", "right", "below", "above"] },
  bullets: { label: "Bullets", values: ["theme", "dot", "dash", "arrow", "square", "none"] },
  accent: { label: "Accent color", values: "color" }, // "#rrggbb" or absent
};

/** Keep only valid options; drop "theme"/empty values (= no override). */
export function cleanOptions(opts = {}) {
  const out = {};
  for (const [k, v] of Object.entries(opts || {})) {
    const def = OPTIONS[k];
    if (!def || v == null || v === "" || v === "theme") continue;
    if (def.values === "color") {
      if (/^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toLowerCase();
    } else if (def.values.includes(v)) out[k] = v;
  }
  return out;
}

// Your own themes: a named base theme + font + options, saved in the workspace (themes.json).
const customFile = () => path.join(dataDir(), "themes.json");
export function customThemes() {
  try {
    return JSON.parse(fs.readFileSync(customFile(), "utf8"));
  } catch {
    return [];
  }
}
export function saveCustomThemes(list) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(customFile(), JSON.stringify(list, null, 2));
}
export function allThemeIds() {
  return [...THEMES, ...customThemes().map((t) => t.id)];
}
/** The built-in CSS theme behind a theme id (a custom theme points at its base). */
export function baseTheme(id) {
  if (THEMES.includes(id)) return id;
  return customThemes().find((t) => t.id === id)?.base || "classic";
}

// Font pairs (Google Fonts). "theme" keeps the theme's own fonts.
export const FONTS = {
  theme: { label: "Theme default" },
  inter: { label: "Inter", families: ["Inter:wght@400;600;700"], body: "'Inter'", head: "'Inter'" },
  plex: { label: "IBM Plex", families: ["IBM+Plex+Sans:wght@400;600", "IBM+Plex+Mono:wght@400"], body: "'IBM Plex Sans'", head: "'IBM Plex Sans'", dates: "'IBM Plex Mono'" },
  grotesk: { label: "Space Grotesk + Inter", families: ["Space+Grotesk:wght@500;700", "Inter:wght@400;600"], body: "'Inter'", head: "'Space Grotesk'" },
  syne: { label: "Syne + Manrope", families: ["Syne:wght@600;800", "Manrope:wght@400;600"], body: "'Manrope'", head: "'Syne'" },
  editorial: { label: "Fraunces + Source Serif", families: ["Fraunces:wght@400;700", "Source+Serif+4:wght@400;600"], body: "'Source Serif 4'", head: "'Fraunces'" },
  elegant: { label: "Playfair + Lato", families: ["Playfair+Display:wght@400;700", "Lato:wght@400;700"], body: "'Lato'", head: "'Playfair Display'" },
  humanist: { label: "DM Serif + DM Sans", families: ["DM+Serif+Display", "DM+Sans:wght@400;600"], body: "'DM Sans'", head: "'DM Serif Display'" },
  mono: { label: "JetBrains Mono", families: ["JetBrains+Mono:wght@400;700"], body: "'JetBrains Mono'", head: "'JetBrains Mono'" },
};
export const SECTION_TYPES = ["experience", "education", "skills", "text"];
export const ITEM_FIELDS = ["title", "org", "location", "from", "to", "bullets", "text"];
export const PROFILE_FIELDS = ["name", "title", "email", "phone", "location", "links", "summary"];

export function load() {
  const file = cvFile();
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(SAMPLE_FILE, file);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function revision() {
  try {
    return fs.statSync(cvFile()).mtimeMs;
  } catch {
    return 0;
  }
}

// Which document a change belongs to ("master", a variant id, or "all"), recorded with each history entry.
export const scope = { current: null };
let seq = 0;

function save(cv, message) {
  const HISTORY_DIR = historyDir(), CV_FILE = cvFile();
  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  // Sortable id: time, then a per-process counter (keeps order within one millisecond), then randomness.
  const id = new Date().toISOString().replace(/[:.]/g, "-") + "-" + String(seq++ % 10000).padStart(4, "0") + Math.random().toString(36).slice(2, 6);
  // Snapshot the state *before* the change, labelled with the change about to be made.
  fs.writeFileSync(path.join(HISTORY_DIR, id + ".json"), JSON.stringify({ message, scope: scope.current || "all", at: Date.now(), cv: load() }));
  const tmp = CV_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(cv, null, 2));
  fs.renameSync(tmp, CV_FILE);
  const old = fs.readdirSync(HISTORY_DIR).sort();
  for (const f of old.slice(0, Math.max(0, old.length - MAX_HISTORY))) fs.unlinkSync(path.join(HISTORY_DIR, f));
}

/** Load, apply fn, save with a history entry. fn returns the value to report. */
export function mutate(message, fn) {
  const cv = load();
  const result = fn(cv);
  save(cv, message);
  return result;
}

export function newId(prefix) {
  return prefix + "_" + Math.random().toString(36).slice(2, 8);
}

export function findSection(cv, id) {
  const s = cv.sections.find((x) => x.id === id);
  if (!s) throw new Error(`Section "${id}" not found`);
  return s;
}

export function findItem(cv, id) {
  for (const s of cv.sections) {
    const i = s.items.findIndex((x) => x.id === id);
    if (i >= 0) return { section: s, item: s.items[i], index: i };
  }
  throw new Error(`Item "${id}" not found`);
}

export function findVariant(cv, id) {
  const v = (cv.variants || []).find((x) => x.id === id);
  if (!v) throw new Error(`Variant "${id}" not found`);
  return v;
}

export function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k];
  return out;
}

/** The CV as it should be shown: master, or master + a variant's hidden blocks and overrides. */
export function resolve(cv, variantId) {
  const base = { profile: cv.profile, sections: cv.sections, theme: cv.theme, font: cv.font || "theme", options: cleanOptions(cv.options) };
  if (!variantId) return structuredClone(base);
  const v = findVariant(cv, variantId);
  const hidden = new Set(v.hidden || []);
  const ov = v.overrides || {};
  return {
    profile: { ...cv.profile, ...(ov.profile || {}) },
    theme: v.theme || cv.theme,
    font: v.font || cv.font || "theme",
    options: v.options ? cleanOptions(v.options) : cleanOptions(cv.options),
    sections: cv.sections
      .filter((s) => !hidden.has(s.id))
      .map((s) => ({
        ...s,
        ...(ov[s.id] || {}),
        items: s.items.filter((i) => !hidden.has(i.id)).map((i) => ({ ...i, ...(ov[i.id] || {}) })),
      })),
  };
}

export function listVersions(limit = 50) {
  const HISTORY_DIR = historyDir();
  if (!fs.existsSync(HISTORY_DIR)) return [];
  return fs
    .readdirSync(HISTORY_DIR)
    .sort()
    .reverse()
    .slice(0, limit)
    .map((f) => {
      const { message, scope: sc, at } = JSON.parse(fs.readFileSync(path.join(HISTORY_DIR, f), "utf8"));
      return { id: f.replace(/\.json$/, ""), message, scope: sc || "all", at: at || null };
    });
}

export function readVersion(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error("Bad version id");
  const file = path.join(historyDir(), id + ".json");
  if (!fs.existsSync(file)) throw new Error(`Version "${id}" not found`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function restore(id) {
  const { cv } = readVersion(id);
  scope.current = "all";
  save(cv, `Restore version ${id}`);
  return cv;
}
