// cvder editor. Every edit is a call to the same tools Claude uses (POST /api/tool).
// Served to the browser with the types stripped (src/server.ts), so only erasable TypeScript here.
import type { Cv, CustomTheme, Item, OptionDef, Options, Palette, Section, Variant } from "../src/types.ts";

/**
 * The element for a selector. The editor's markup is fixed, so a missing element is a bug, not a state.
 * Typed as an input by default (a superset of HTMLElement), since most lookups read or set a value.
 */
const $ = <T extends HTMLElement = HTMLInputElement>(s: string, el: ParentNode = document): T => el.querySelector(s) as T;
/** An event's target, as the element it is in this editor. */
const tgt = (e: Event): HTMLInputElement => e.target as HTMLInputElement;
const ENT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ENT[c]);
const store = {
  get: (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

const TYPE_LABEL: Record<string, string> = { experience: "Experience", education: "Education", skills: "Skills", text: "Text" };

interface Focus { id: string; label: string }
interface State {
  cv: Cv;
  rev: number;
  themes: string[];
  customThemes: CustomTheme[];
  options: Record<string, OptionDef>;
  palettes: Record<string, Palette>;
  density: Record<string, Options>;
  minContrast: Record<string, number>;
  fonts: { key: string; label: string }[];
  sectionTypes: string[];
  variant: string;
  focus: Focus | null;
  pendingReload: boolean;
  compare?: string;
  [key: string]: unknown;
}
const state: State = {
  cv: null as unknown as Cv, rev: 0, themes: [], customThemes: [], options: {}, palettes: {}, density: {}, minContrast: {}, fonts: [], sectionTypes: [],
  variant: new URLSearchParams(location.search).get("variant") || store.get("cvder.variant") || "",
  focus: null, // { id, label }
  pendingReload: false,
};

// ---------- data ----------
async function api(name: string, input: Record<string, unknown> = {}): Promise<any> {
  const r = await fetch("/api/tool", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, input }) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data.result;
}

async function loadCv() {
  const data = await (await fetch("/api/cv")).json();
  Object.assign(state, { cv: data.cv, rev: data.rev, themes: data.themes, customThemes: data.customThemes, options: data.options, palettes: data.palettes || {}, density: data.density || {}, minContrast: data.minContrast || {}, fonts: data.fonts, sectionTypes: data.sectionTypes });
  if (state.variant && !variantObj()) setVariant("");
}

const variantObj = (): Variant | undefined => (state.cv.variants || []).find((v) => v.id === state.variant);

/** A block as the current document shows it: variant overrides applied, hidden blocks flagged. */
type ShownItem = Item & { _hidden?: boolean };
type ShownSection = Omit<Section, "items"> & { items: ShownItem[]; _hidden?: boolean };
interface Shown { profile: Cv["profile"]; theme: string; font: string; options: Options; sections: ShownSection[] }

function resolved(): Shown {
  const cv = state.cv, v = variantObj();
  if (!v) return { profile: cv.profile, theme: cv.theme, font: cv.font || "theme", options: cv.options || {}, sections: cv.sections };
  const hidden = new Set(v.hidden || []), ov = v.overrides || {};
  return {
    profile: { ...cv.profile, ...(ov.profile || {}) },
    theme: v.theme || cv.theme,
    font: v.font || cv.font || "theme",
    options: v.options || cv.options || {},
    sections: cv.sections.map((s) => ({ ...s, ...(ov[s.id] || {}), _hidden: hidden.has(s.id),
      items: s.items.map((i) => ({ ...i, ...(ov[i.id] || {}), _hidden: hidden.has(i.id) })) })),
  };
}
const overridden = (id: string, field: string) => { const o = variantObj()?.overrides?.[id]; return !!o && field in o; };

/** After any change: reload data, refresh preview; re-render the editor only when asked. */
async function refresh({ editor = true } = {}) {
  await loadCv();
  if (editor) renderEditor();
  renderTopbar();
  reloadPreview();
  updateSaveState();
  if (state.variant && !editor) renderMatch();
}

async function act(name: string, input: Record<string, unknown>, opts?: { editor?: boolean }) {
  try {
    await api(name, input);
    await refresh(opts);
  } catch (e) {
    toast((e as Error).message);
  }
}

function toast(msg: string) {
  addMsg("err", msg);
  $("#chat").hidden = false;
}

// ---------- topbar ----------
function setVariant(id: string) {
  state.variant = id || "";
  store.set("cvder.variant", state.variant || null);
}

function renderTopbar() {
  const v = variantObj();
  $("#docName").textContent = v ? v.name : "Master CV";
  const fileName = (v ? v.fileName : state.cv.fileName) || "";
  $("#docFile").textContent = "→ " + (fileName ? fileName + ".pdf" : "default name (date, name, version).pdf");
  const theme = resolved().theme;
  $("#themes").innerHTML = `<optgroup label="Built-in">${state.themes.map((t) => `<option value="${t}">${t}</option>`).join("")}</optgroup>` +
    (state.customThemes.length ? `<optgroup label="Yours">${state.customThemes.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</optgroup>` : "");
  $("#themes").value = theme;
  $("#font").innerHTML = state.fonts.map((f) => `<option value="${f.key}">${esc(f.label)}</option>`).join("");
  $("#font").value = resolved().font;
  const tweaks = Object.keys(resolved().options).length;
  $("#styleBtn").textContent = tweaks ? `Style · ${tweaks}` : "Style";
  if (!$("#stylePanel").hidden) renderStyle();
  $("#chatScope").textContent = `· ${variantObj()?.name ?? "master CV"}`;
}


$("#themes").onchange = (e) => act("set_theme", { theme: tgt(e).value, variant: state.variant || undefined }, { editor: false });
$("#font").onchange = (e) => act("set_font", { font: tgt(e).value, variant: state.variant || undefined }, { editor: false });

// ---------- style sidebar ----------
const OPT_LABEL: Record<string, string> = { theme: "Theme", s: "S", m: "M", l: "L", xl: "XL" };
// WCAG contrast of a #rrggbb color on white paper (same formula as the server).
function contrastOnWhite(hex: string): number {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}
const baseThemeOf = (id: string) => (state.themes.includes(id) ? id : state.customThemes.find((t) => t.id === id)?.base || "classic");

// What the theme does for each slider, read from the rendered preview (so a dimmed slider shows the real value).
const SLIDER_FALLBACK: Record<string, number> = { size: 10.5, leading: 1.45, nameSize: 2.1, h2Size: 1.05, secGap: 16, titleGap: 6, itemGap: 10, bulletGap: 1, marginY: 15, marginX: 17 };
function themeValues(): Record<string, number> {
  const out = { ...SLIDER_FALLBACK };
  try {
    const doc = preview.contentDocument!, win = preview.contentWindow!;
    const cs = (sel: string) => { const el = doc.querySelector(sel); return el && win.getComputedStyle(el); };
    const px = (v: string) => parseFloat(v) || 0;
    const body = cs("body")!, bodyPx = px(body.fontSize);
    out.size = +(bodyPx * 0.75).toFixed(1);
    if (body.lineHeight !== "normal") out.leading = +(px(body.lineHeight) / bodyPx).toFixed(2);
    const h1 = cs("h1"), h1Parent = doc.querySelector("h1")?.parentElement;
    if (h1 && h1Parent) out.nameSize = +(px(h1.fontSize) / px(win.getComputedStyle(h1Parent).fontSize)).toFixed(2);
    const h2el = doc.querySelector(".col-main h2, .sec h2");
    if (h2el) {
      const h2 = win.getComputedStyle(h2el);
      out.h2Size = +(px(h2.fontSize) / px(win.getComputedStyle(h2el.parentElement!).fontSize)).toFixed(2);
      out.titleGap = Math.round(px(h2.marginBottom));
    }
    const secs = doc.querySelectorAll(".sec");
    if (secs[1]) out.secGap = Math.round(px(win.getComputedStyle(secs[1]).marginTop));
    const item = cs(".sec-experience .item") || cs(".item"); if (item) out.itemGap = Math.round(px(item.marginBottom));
    const li = cs("li"); if (li) out.bulletGap = px(li.marginTop);
    const page = cs(".pagedjs_page");
    const mm = (v: string) => (v.trim().endsWith("px") ? px(v) / 3.7795 : px(v));
    if (page) {
      const t = page.getPropertyValue("--pagedjs-margin-top"), rgt = page.getPropertyValue("--pagedjs-margin-right");
      if (t) out.marginY = Math.round(mm(t));
      if (rgt) out.marginX = Math.round(mm(rgt));
    }
  } catch {}
  return out;
}
const fmt = (o: OptionDef, v: string | number) => { const step = o.step ?? 1; return `${+(+v).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)}${o.unit ?? ""}`; };

function renderStyle() {
  if (!state.cv) return;
  const r = resolved(), opts: Options = r.options || {};
  const palette: Partial<Palette> = state.palettes[baseThemeOf(r.theme)] || {};
  const themeVals = themeValues();
  $("#styleScope").textContent = `· ${variantObj()?.name ?? "master CV"}`;
  const control = (k: string, o: OptionDef) => {
    if (o.values === "color") {
      const swatches: string[] = palette[k as keyof Palette] || [];
      const val = typeof opts[k] === "string" ? (opts[k] as string) : "";
      const cur = val || swatches[0] || "#1d1d1f";
      const min = state.minContrast[k], ratio = val ? contrastOnWhite(val) : null;
      const warn = min && ratio && ratio < min
        ? `<div class="contrast-warn">Too light for print: ${ratio.toFixed(1)}:1, aim for ${min}:1</div>` : "";
      return `<div class="opt"><span>${o.label}</span><div class="color-row">
        <input type="color" data-color="${k}" value="${esc(cur)}">
        <div class="swatches">${swatches.map((c, i) => `<button data-opt="${k}" data-val="${c}" style="background:${c}" class="${opts[k] === c ? "on" : ""}" title="${i ? c : `${c} (theme)`}"></button>`).join("")}</div>
        <div class="seg"><button data-opt="${k}" data-val="theme" class="${opts[k] ? "" : "on"}">Theme</button></div></div>${warn}</div>`;
    }
    if (o.values === "number") {
      const lo = o.min ?? 0, hi = o.max ?? 100;
      const set = opts[k] != null, v = set ? opts[k] : Math.min(hi, Math.max(lo, themeVals[k] ?? lo));
      return `<div class="opt slider${set ? "" : " theme"}" title="${set ? "" : "Theme value: drag to change"}"><span>${o.label}</span>
        <input type="range" data-range="${k}" min="${o.min}" max="${o.max}" step="${o.step}" value="${v}">
        <output>${fmt(o, v)}</output>
        <button class="ghost reset" data-opt="${k}" data-val="theme" title="Back to the theme's value">Theme</button></div>`;
    }
    const cur = opts[k] || "theme";
    return `<div class="opt"><span>${o.label}</span><div class="seg">${(o.values as string[]).map((v) =>
      `<button data-opt="${k}" data-val="${v}" class="${v === cur ? "on" : ""}">${OPT_LABEL[v] || v}</button>`).join("")}</div></div>`;
  };
  const groups: Record<string, [string, OptionDef][]> = {};
  for (const [k, o] of Object.entries(state.options)) if (o.ui !== false) (groups[o.group || "Other"] ||= []).push([k, o]);
  // Density: presets that set the spacing sliders at once.
  const densityOn = (d: string) => Object.entries(state.density[d] || {}).every(([k, v]) => opts[k] === v);
  const presets = Object.keys(state.density || {});
  const densitySeg = presets.length
    ? `<div class="seg" title="Presets for size, spacing and margins">${["theme", ...presets].map((d) =>
        `<button data-density="${d}" class="${(d === "theme" ? !presets.some(densityOn) : densityOn(d)) ? "on" : ""}">${d === "theme" ? "Theme" : d[0].toUpperCase() + d.slice(1)}</button>`).join("")}</div>` : "";
  $("#styleOptions").innerHTML = Object.entries(groups).map(([g, list]) =>
    `<div class="opt-group"><h4>${esc(g)}${g === "Spacing" ? densitySeg : ""}</h4>${list.map(([k, o]) => control(k, o)).join("")}</div>`).join("");
  const custom = state.customThemes.find((t) => t.id === r.theme);
  $("#themeDelete").hidden = !custom;
  $("#themeSave").textContent = custom ? `Update “${custom.name}”` : "Save as theme…";
}
const setStyle = (options: Record<string, string | number>, extra: Record<string, unknown> = {}) => act("set_style", { options, variant: state.variant || undefined, ...extra }, { editor: false });

// While a slider moves, the preview updates at once (CSS only); on release the value is saved and the
// CV re-rendered, so page breaks are recalculated. Margins only show after release.
function liveCss(k: string, v: string): string {
  const B = "body:not(#_)";
  const rules: Record<string, string> = {
    size: `${B} { --size: ${v}pt !important; } ${B} .col-side { font-size: ${v}pt !important; }`,
    leading: `${B}, ${B} .col-side { line-height: ${v} !important; }`,
    nameSize: `${B} h1 { font-size: ${v}em !important; }`,
    h2Size: `${B} h2 { font-size: ${v}em !important; }`,
    secGap: `${B} { --sec-gap: ${v}px !important; }`,
    itemGap: `${B} { --item-gap: ${v}px !important; }`,
    titleGap: `${B} h2 { margin-bottom: ${v}px !important; }`,
    bulletGap: `${B} li { margin-top: ${v}px !important; margin-bottom: ${v}px !important; }`,
  };
  return rules[k] || "";
}
const liveVals: Record<string, string> = {};
$("#styleOptions").addEventListener("input", (e) => {
  const k = tgt(e).dataset.range;
  if (!k) return;
  const o = state.options[k];
  tgt(e).closest<HTMLElement>(".slider")?.classList.remove("theme");
  tgt(e).nextElementSibling!.textContent = fmt(o, tgt(e).value);
  liveVals[k] = tgt(e).value;
  const doc = preview.contentDocument;
  if (!doc) return;
  let st = doc.getElementById("cvder-live");
  if (!st) { st = doc.createElement("style"); st.id = "cvder-live"; doc.head.appendChild(st); }
  st.textContent = Object.entries(liveVals).map(([kk, vv]) => liveCss(kk, vv)).join("\n");
});
$("#styleOptions").addEventListener("change", (e) => {
  const color = tgt(e).dataset.color;
  if (color) setStyle({ [color]: tgt(e).value });
  if (tgt(e).dataset.range) {
    const k = tgt(e).dataset.range!;
    delete liveVals[k];
    setStyle({ [k]: Number(tgt(e).value) });
  }
});
$("#styleOptions").addEventListener("click", (e) => {
  const d = tgt(e).closest<HTMLElement>("[data-density]");
  if (d) {
    const keys = [...new Set(Object.values(state.density).flatMap(Object.keys))];
    const preset = state.density[d.dataset.density!] || {};
    return setStyle({ density: "theme", ...Object.fromEntries(keys.map((k) => [k, preset[k] ?? "theme"])) });
  }
  const b = tgt(e).closest<HTMLElement>("[data-opt]");
  if (b) setStyle({ [b.dataset.opt!]: b.dataset.val! });
});
$("#styleReset").onclick = () => setStyle({}, { reset: true });

// The Style sidebar takes the chat's place on the right; closing it brings the chat back if it was open.
let chatWasOpen = false;
function openStyle(open: boolean) {
  const panel = $("#stylePanel"), chat = $("#chat");
  if (open === !panel.hidden) return;
  if (open) { chatWasOpen = !chat.hidden; chat.hidden = true; panel.hidden = false; renderStyle(); }
  else { panel.hidden = true; if (chatWasOpen) chat.hidden = false; }
  $("#styleBtn").classList.toggle("on", open);
  try { localStorage.setItem("cvder.style", open ? "1" : ""); } catch {}
  setTimeout(fitPreview, 0);
}
$("#styleBtn").onclick = () => openStyle($("#stylePanel").hidden === true);
$("#styleClose").onclick = () => openStyle(false);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#stylePanel").hidden && !tgt(e).closest<HTMLElement>("input, textarea, select, dialog")) openStyle(false);
});
const themeSaveBtn = $("#themeSave");
themeSaveBtn.onclick = async () => {
  const custom = state.customThemes.find((t) => t.id === resolved().theme);
  if (custom) return saveTheme(custom.name);
  const input = document.createElement("input");
  input.placeholder = "Theme name (Enter)";
  themeSaveBtn.replaceWith(input);
  input.focus();
  input.onkeydown = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); input.replaceWith(themeSaveBtn); }
    if (e.key === "Enter" && input.value.trim()) { input.replaceWith(themeSaveBtn); saveTheme(input.value.trim()); }
  };
};
async function saveTheme(name: string) {
  await act("save_theme", { name, variant: state.variant || undefined }, { editor: false });
  showToast(`Saved theme “${name}”. It's in the Theme list under “Yours”.`);
}
$("#themeDelete").onclick = async () => {
  if (!confirmDelete($("#themeDelete"))) return;
  await act("delete_theme", { theme: resolved().theme }, { editor: false });
};

// ---------- terms: autocomplete, spelling, job match ----------
interface Skill { name: string; category?: string; aliases?: string[]; strictAliases?: string[] }
let TERMS: { roles: string[]; skills: Skill[] } = { roles: [], skills: [] };
fetch("/api/terms").then((r) => r.json()).then((t) => (TERMS = t)).catch(() => {});

function acKind(scope: string, id: string, field: string): string {
  if (scope === "profile" && field === "title") return "roles";
  if (scope !== "item") return "";
  const sec = state.cv.sections.find((s) => s.items.some((i) => i.id === id));
  if (sec?.type === "experience" && field === "title") return "roles";
  if (sec?.type === "skills" && field === "text") return "skills";
  return "";
}
function canonical(token: string): string {
  const t = token.trim(), low = t.toLowerCase();
  const s = TERMS.skills.find((s) => s.name.toLowerCase() === low || (s.aliases || []).some((a) => a.toLowerCase() === low) || (s.strictAliases || []).includes(t));
  return s ? s.name : t;
}
const normalizeList = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean).map(canonical).join(", ");

const acBox = document.createElement("div");
acBox.className = "ac";
acBox.hidden = true;
document.body.appendChild(acBox);
interface Suggestion { label: string; hint?: string; keys: string[] }
let acInput: HTMLInputElement | null = null, acItems: Suggestion[] = [], acIndex = 0;

function acSuggest(el: HTMLInputElement): Suggestion[] {
  const list = el.dataset.ac === "skills";
  const token = ((list ? el.value.split(",").pop() : el.value) || "").trim().toLowerCase();
  if (token.length < 1) return [];
  const pool: Suggestion[] = list
    ? TERMS.skills.map((s) => ({ label: s.name, hint: s.category, keys: [s.name, ...(s.aliases || []), ...(s.strictAliases || [])] }))
    : TERMS.roles.map((r) => ({ label: r, keys: [r] }));
  const taken = new Set(list ? el.value.split(",").slice(0, -1).map((x) => x.trim().toLowerCase()) : []);
  const score = (o: Suggestion) => {
    if (taken.has(o.label.toLowerCase())) return -1;
    const ks = o.keys.map((k) => k.toLowerCase());
    if (ks.some((k) => k === token)) return 3;
    if (ks.some((k) => k.startsWith(token))) return 2;
    if (ks.some((k) => k.split(/[\s./-]+/).some((w) => w.startsWith(token)))) return 1;
    return -1;
  };
  return pool.map((o): [number, Suggestion] => [score(o), o]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0] || a[1].label.length - b[1].label.length).slice(0, 8).map(([, o]) => o);
}
function acShow(el: HTMLInputElement) {
  acInput = el;
  acItems = acSuggest(el);
  acIndex = 0;
  if (!acItems.length || (acItems.length === 1 && acItems[0].label === (el.value.split(",").pop() || "").trim())) return acHide();
  acBox.innerHTML = acItems.map((o, i) => `<div class="ac-item ${i === 0 ? "on" : ""}" data-i="${i}">${esc(o.label)}${o.hint ? `<span>${esc(o.hint)}</span>` : ""}</div>`).join("");
  const r = el.getBoundingClientRect();
  Object.assign(acBox.style, { left: r.left + "px", top: r.bottom + 4 + "px", minWidth: Math.max(200, r.width) + "px" });
  acBox.hidden = false;
}
function acHide() { acBox.hidden = true; acItems = []; }
function acPick(i: number) {
  const o = acItems[i], el = acInput;
  if (!o || !el) return;
  if (el.dataset.ac === "skills") {
    const parts = el.value.split(",");
    parts[parts.length - 1] = " " + o.label;
    el.value = parts.join(",").replace(/^\s+/, "") + ", ";
  } else el.value = o.label;
  acHide();
  el.focus();
}
$("#editor").addEventListener("input", (e) => { if (tgt(e).dataset.ac) acShow(tgt(e)); });
$("#editor").addEventListener("keydown", (e) => {
  if (acBox.hidden || tgt(e) !== acInput) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    acIndex = (acIndex + (e.key === "ArrowDown" ? 1 : acItems.length - 1)) % acItems.length;
    acBox.querySelectorAll(".ac-item").forEach((n, i) => n.classList.toggle("on", i === acIndex));
  } else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); acPick(acIndex); }
  else if (e.key === "Escape") acHide();
}, true);
$("#editor").addEventListener("focusout", (e) => {
  if (tgt(e) === acInput) setTimeout(acHide, 150);
  if (tgt(e).dataset?.ac === "skills") tgt(e).value = normalizeList(tgt(e).value.replace(/,\s*$/, ""));
});
acBox.addEventListener("mousedown", (e) => {
  const it = tgt(e).closest<HTMLElement>(".ac-item");
  if (it) { e.preventDefault(); acPick(Number(it.dataset.i)); }
});
$("#editor").addEventListener("scroll", acHide);

async function renderMatch() {
  const box = $("#jobMatch");
  if (!box || !state.variant) return;
  try {
    const m = await (await fetch(`/api/match?variant=${encodeURIComponent(state.variant)}`)).json();
    if (m.error) return;
    if (!variantObj()?.jobAd) { box.innerHTML = `<span class="muted">Add the job ad (Job ad button) to see the job match.</span>`; return; }
    if (!m.total) { box.innerHTML = `<span class="muted">Job match: no known skills found in the ad.</span>`; return; }
    const chips = (list: string[], cls: string) => list.map((n) => `<span class="chip ${cls}">${esc(n)}</span>`).join("");
    box.innerHTML = `<div class="match-head"><strong>Job match ${m.score}%</strong><span class="muted">${m.have.length} of ${m.total} skills from the ad</span></div>
      <div class="bar"><i style="width:${m.score}%"></i></div>
      ${m.missing.length ? `<div class="chips"><span class="muted">Missing:</span>${chips(m.missing, "miss")}</div>` : ""}
      ${m.have.length ? `<div class="chips"><span class="muted">Have:</span>${chips(m.have, "have")}</div>` : ""}`;
  } catch {}
}

// ---------- editor ----------
function field(label: string, scope: string, id: string, name: string, value: unknown, { area = false, full = false, rows = 3, placeholder = "" } = {}): string {
  const cls = ["f", full && "full", scope !== "section" && overridden(scope === "profile" ? "profile" : id, name) && "overridden"].filter(Boolean).join(" ");
  const ac = acKind(scope, id, name);
  const attrs = `data-scope="${scope}" data-id="${esc(id)}" data-field="${name}" placeholder="${esc(placeholder)}"${ac ? ` data-ac="${ac}" autocomplete="off"` : ""}`;
  const control = area ? `<textarea ${attrs} rows="${rows}">${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`;
  return `<label class="${cls}">${label}${control}</label>`;
}

function itemCard(sec: ShownSection, it: ShownItem): string {
  const v = !!state.variant;
  const buttons = `
    ${v ? `<button class="icon" data-act="toggle-hide" data-id="${it.id}" title="${it._hidden ? "Show in this version" : "Hide in this version"}">${it._hidden ? "◌" : "◉"}</button>` : ""}
    ${v && variantObj()?.overrides?.[it.id] ? `<button class="icon" data-act="reset" data-id="${it.id}" title="Restore the master CV text">↺</button>` : ""}
    <button class="icon" data-act="focus" data-id="${it.id}" title="Make it the AI chat topic">✦</button>
    ${v ? "" : `<button class="icon" data-act="del-item" data-id="${it.id}" title="Delete">✕</button>`}`;
  let body;
  if (sec.type === "skills") {
    body = `<div class="grid2">${field("Group", "item", it.id, "title", it.title)}${field("Skills", "item", it.id, "text", it.text)}</div>`;
  } else if (sec.type === "text") {
    body = `<div class="grid2">${field("Heading (optional)", "item", it.id, "title", it.title, { full: true })}${field("Text", "item", it.id, "text", it.text, { area: true, full: true })}</div>`;
  } else {
    const edu = sec.type === "education";
    body = `<div class="grid2">
      ${field(edu ? "Degree / field" : "Position", "item", it.id, "title", it.title, { full: true })}
      ${field(edu ? "School" : "Company", "item", it.id, "org", it.org)}
      ${field("Location", "item", it.id, "location", it.location)}
      ${field("From", "item", it.id, "from", it.from)}
      ${field("To", "item", it.id, "to", it.to, { placeholder: "present" })}
      ${field("Achievements (one per line)", "item", it.id, "bullets", (it.bullets || []).join("\n"), { area: true, full: true, rows: Math.max(2, (it.bullets || []).length + 1) })}
    </div>`;
  }
  return `<div class="item-card ${it._hidden ? "hidden-in-variant" : ""} ${state.focus?.id === it.id ? "focused" : ""}" data-item="${it.id}" data-section="${sec.id}">
    <div class="card-head"><span class="handle" draggable="true" title="Drag">⠿</span><span class="tag">${esc(it.title || "(new)")}</span><span class="spacer"></span>${buttons}</div>
    ${body}</div>`;
}

function renderEditor() {
  const r = resolved(), v = variantObj(), p = r.profile;
  const note = v ? `<div class="variant-note"><strong>Job version: ${esc(v.name)}</strong><br>
      Edits here apply only to this version (yellow = changed). ◉ hides a block, ↺ restores the master CV text.
      <div id="jobMatch" class="match"></div>
      <div class="row" style="margin-top:6px"><button data-act="tailor" class="primary">Tailor to the ad with AI</button><span class="spacer"></span><button data-act="del-variant" class="ghost">Delete version</button></div></div>` : "";
  const profile = `<div class="card ${state.focus?.id === "profile" ? "focused" : ""}">
    <div class="card-head"><strong>Header</strong><span class="spacer"></span><button class="icon" data-act="focus" data-id="profile" title="Make it the AI chat topic">✦</button></div>
    <div class="grid2">
      ${field("Name", "profile", "profile", "name", p.name)}
      ${field("Headline", "profile", "profile", "title", p.title)}
      ${field("Email", "profile", "profile", "email", p.email)}
      ${field("Phone", "profile", "profile", "phone", p.phone)}
      ${field("Location", "profile", "profile", "location", p.location)}
      ${field("Links (comma)", "profile", "profile", "links", (p.links || []).join(", "))}
      ${field("Summary", "profile", "profile", "summary", p.summary, { area: true, full: true, rows: 4 })}
    </div></div>`;
  const sections = r.sections.map((s, si) => `<div class="card ${s._hidden ? "hidden-in-variant" : ""} ${state.focus?.id === s.id ? "focused" : ""}" data-section-card="${s.id}">
    <div class="card-head">
      <input data-scope="section" data-id="${s.id}" data-field="title" value="${esc(s.title)}">
      <span class="tag">${TYPE_LABEL[s.type] || s.type}</span>
      ${v ? `<button class="icon" data-act="toggle-hide" data-id="${s.id}" title="${s._hidden ? "Show" : "Hide"} in this version">${s._hidden ? "◌" : "◉"}</button>` : ""}
      <button class="icon" data-act="sec-up" data-id="${s.id}" data-index="${si}" title="Up" ${si === 0 ? "disabled" : ""}>↑</button>
      <button class="icon" data-act="sec-down" data-id="${s.id}" data-index="${si}" title="Down">↓</button>
      <button class="icon" data-act="focus" data-id="${s.id}" title="Make it the AI chat topic">✦</button>
      ${v ? "" : `<button class="icon" data-act="del-section" data-id="${s.id}" title="Delete section">✕</button>`}
    </div>
    <div class="items" data-items="${s.id}">${s.items.map((it) => itemCard(s, it)).join("")}</div>
    ${v ? "" : `<button class="add" data-act="add-item" data-id="${s.id}">+ Add</button>`}
  </div>`).join("");
  const addSection = v ? "" : `<div class="card row"><select id="newSectionType">${state.sectionTypes.map((t) => `<option value="${t}">${TYPE_LABEL[t] || t}</option>`).join("")}</select><button data-act="add-section">+ Section</button></div>`;
  $("#editor").innerHTML = welcomeCard() + `<div class="card docs" id="docs"></div>` + note + profile + sections + addSection;
  renderDocs();
  if (v) renderMatch();
}

const parseValue = (field: string, value: string): string | string[] =>
  field === "bullets" ? value.split("\n").map((s) => s.trim()).filter(Boolean)
  : field === "links" ? value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
  : value;

$("#editor").addEventListener("change", async (e) => {
  const el = tgt(e), { scope, id, field } = el.dataset;
  if (!scope || !field) return;
  if (el.dataset.ac === "skills") el.value = normalizeList(el.value);
  const value = parseValue(field, el.value);
  const variant = state.variant || undefined;
  if (scope === "profile") await act("update_profile", { fields: { [field]: value }, variant }, { editor: false });
  else if (scope === "item") await act("update_item", { item: id, fields: { [field]: value }, variant }, { editor: false });
  else if (scope === "section") await act("update_section", { section: id, title: value, variant }, { editor: false });
  if (variant) el.closest("label")?.classList.add("overridden");
});

$("#editor").addEventListener("click", async (e) => {
  const b = tgt(e).closest<HTMLElement>("[data-act]");
  if (!b) return;
  const id = b.dataset.id, variant = state.variant || undefined;
  switch (b.dataset.act) {
    case "focus": return setFocus(id!);
    case "add-item": return act("add_item", { section: id, fields: { title: "", bullets: [] }, index: 0 });
    case "del-item": if (confirmDelete(b)) return act("delete_item", { item: id }); return;
    case "del-section": if (confirmDelete(b)) return act("delete_section", { section: id }); return;
    case "add-section": {
      const type = $("#newSectionType").value;
      return act("add_section", { type, title: TYPE_LABEL[type] || "New section" });
    }
    case "sec-up": return act("move", { id, index: Number(b.dataset.index) - 1 });
    case "sec-down": return act("move", { id, index: Number(b.dataset.index) + 1 });
    case "toggle-hide": return act("set_hidden", { variant, ids: [id], hidden: !(variantObj()?.hidden || []).includes(id!) });
    case "reset": return act("reset_override", { variant, id });
    case "tailor": return tailor();
    case "doc-new": return openVariantDialog();
    case "doc-dup": return duplicateDoc();
    case "doc-ad": case "doc-rename": return openVariantDialog(variantObj());
    case "ws-default": return chooseWorkspace({ useDefault: true });
    case "ws-choose": return chooseWorkspace();
    case "del-variant":
      if (confirmDelete(b)) { await api("delete_variant", { variant }); setVariant(""); return refresh(); }
      return;
  }
});

// Two-click delete instead of a blocking confirm() dialog.
function confirmDelete(btn: HTMLElement): boolean {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1";
  const old = btn.textContent;
  btn.textContent = btn.classList.contains("icon") ? "✕?" : "Sure?";
  btn.style.color = "var(--warn)";
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = old; btn.style.color = ""; }, 2500);
  return false;
}

// Drag and drop items (also between sections).
let dragId: string | null = null;
$("#editor").addEventListener("dragstart", (e) => {
  const card = tgt(e).closest<HTMLElement>(".item-card");
  if (!card) return;
  dragId = card.dataset.item || null;
  card.classList.add("dragging");
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setDragImage(card, 10, 10);
});
$("#editor").addEventListener("dragend", () => {
  dragId = null;
  document.querySelectorAll(".dragging,.drop-before").forEach((el) => el.classList.remove("dragging", "drop-before"));
});
$("#editor").addEventListener("dragover", (e) => {
  if (!dragId) return;
  const list = tgt(e).closest<HTMLElement>("[data-items]");
  if (!list) return;
  e.preventDefault();
  document.querySelectorAll(".drop-before").forEach((el) => el.classList.remove("drop-before"));
  const before = dropTarget(list, e.clientY);
  if (before) before.classList.add("drop-before");
});
$("#editor").addEventListener("drop", (e) => {
  const list = tgt(e).closest<HTMLElement>("[data-items]");
  if (!dragId || !list) return;
  e.preventDefault();
  const cards = [...list.querySelectorAll<HTMLElement>(".item-card")].filter((c) => c.dataset.item !== dragId);
  const before = dropTarget(list, e.clientY);
  const index = before ? cards.indexOf(before as HTMLElement) : cards.length;
  act("move", { id: dragId, index, section: list.dataset.items });
});
function dropTarget(list: HTMLElement, y: number): Element | undefined {
  return [...list.querySelectorAll(".item-card:not(.dragging)")].find((c) => {
    const r = c.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
}

// ---------- preview ----------
const preview = $<HTMLIFrameElement>("#preview");
function reloadPreview() {
  let scroll = 0;
  try { scroll = preview.contentWindow?.scrollY ?? 0; } catch {}
  preview.onload = () => {
    const doc = preview.contentDocument!;
    preview.contentWindow!.scrollTo(0, scroll);
    const st = doc.createElement("style");
    st.textContent = "@media screen{[data-id]{cursor:pointer}[data-id]:hover{outline:1px dashed #d9502f;outline-offset:3px}.cvder-focus{outline:2px solid #d9502f!important;outline-offset:2px}" +
      "[data-f]:hover{background:rgba(217,80,47,.08);cursor:text}[contenteditable]{outline:2px solid #d9502f!important;outline-offset:2px;background:#fff8f5!important;cursor:text;-webkit-user-modify:read-write-plaintext-only}}";
    doc.head.appendChild(st);
    fitPreview();
    markPreviewFocus();
    doc.addEventListener("click", (e) => {
      if (tgt(e).closest<HTMLElement>("[contenteditable]")) return;
      const el = tgt(e).closest<HTMLElement>("[data-id]");
      if (el) setFocus(el.dataset.id!);
    });
    doc.addEventListener("dblclick", (e) => {
      const el = tgt(e).closest<HTMLElement>("[data-f]");
      if (el && !state.compare) editInPreview(el);
    });
  };
  const qs = new URLSearchParams();
  if (state.variant) qs.set("variant", state.variant);
  if (state.compare) qs.set("compare", state.compare);
  preview.src = "/render" + (qs.size ? "?" + qs : "");
  if (state.compare) renderChanges();
}
// Edit text right on the page: double-click a piece of text, type, Enter (or click away) saves it through
// the same tools as the form on the left, Esc cancels. In a variant the edit is an override for that variant.
function editInPreview(el: HTMLElement) {
  if (el.isContentEditable) return;
  const [scope, id, field, index] = (el.dataset.f || "").split(":");
  const before = el.textContent;
  el.setAttribute("contenteditable", "plaintext-only");
  el.focus();
  const doc = el.ownerDocument, range = doc.createRange();
  range.selectNodeContents(el);
  doc.getSelection()?.removeAllRanges();
  doc.getSelection()?.addRange(range);
  let done = false;
  const finish = async (save: boolean) => {
    if (done) return;
    done = true;
    el.removeAttribute("contenteditable");
    el.removeEventListener("keydown", onKey);
    const value = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (!save || value === (before || "").trim()) { el.textContent = before; return; }
    const variant = state.variant || undefined;
    const r = resolved();
    if (scope === "section") return act("update_section", { section: id, title: value, variant });
    if (scope === "profile") {
      if (id === "links") {
        const links = [...(r.profile.links || [])];
        links[Number(field)] = value;
        return act("update_profile", { fields: { links: links.filter(Boolean) }, variant });
      }
      return act("update_profile", { fields: { [id]: value }, variant });
    }
    if (scope === "item") {
      if (field === "bullets") {
        const it = r.sections.flatMap((x) => x.items).find((x) => x.id === id);
        const bullets = [...(it?.bullets || [])];
        bullets[Number(index)] = value;
        return act("update_item", { item: id, fields: { bullets: bullets.filter(Boolean) }, variant });
      }
      return act("update_item", { item: id, fields: { [field]: value }, variant });
    }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); el.blur(); }
    if (e.key === "Escape") { e.preventDefault(); finish(false); el.blur(); }
  };
  el.addEventListener("keydown", onKey);
  el.addEventListener("blur", () => finish(true), { once: true });
}

// Scale the A4 pages down to fit the preview column (screen only; print is untouched).
// Applied after Paged.js has laid out the pages, so zoom never affects where pages break.
function fitPreview() {
  const doc = preview.contentDocument, page = doc?.querySelector(".pagedjs_pages") || doc?.querySelector("html:not(.paged) .page");
  if (!page) return;
  let st = doc!.getElementById("cvder-fit");
  if (!st) { st = doc!.createElement("style"); st.id = "cvder-fit"; doc!.head.appendChild(st); }
  const pageW = 794 + 48; // 210mm at 96dpi + breathing room
  const z = Math.min(1, preview.clientWidth / pageW);
  st.textContent = `@media screen { .pagedjs_pages, html:not(.paged) .page { zoom: ${z.toFixed(3)}; } }`;
}
new ResizeObserver(() => fitPreview()).observe(preview);
function markPreviewFocus() {
  const doc = preview.contentDocument;
  if (!doc) return;
  doc.querySelectorAll(".cvder-focus").forEach((el) => el.classList.remove("cvder-focus"));
  if (state.focus) doc.querySelector(`[data-id="${CSS.escape(state.focus.id)}"]`)?.classList.add("cvder-focus");
}
// Paged.js inside the preview reports how many pages the CV has.
window.addEventListener("message", (e) => {
  if (e.source !== preview.contentWindow || typeof e.data?.cvderPages !== "number") return;
  const n = e.data.cvderPages;
  $("#previewHint").innerHTML = `<strong>${n} page${n === 1 ? "" : "s"}</strong> · A4 · Double-click text to edit it · Click a block to make it the AI chat topic.`;
  fitPreview();
  markPreviewFocus();
  // The theme's values for the sliders are known once the pages are laid out.
  if (!$("#stylePanel").hidden && !Object.keys(liveVals).length) renderStyle();
});

$("#pdfBtn").onclick = () => exportPdf({});
async function exportPdf({ compare }: { compare?: string } = {}) {
  const btn = $("#pdfBtn");
  btn.disabled = true;
  btn.textContent = "Exporting…";
  try {
    const r = await fetch("/api/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variant: state.variant || undefined, compare: compare || undefined }) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    showToast(`Saved ${data.name}${data.pages ? ` (${data.pages} page${data.pages === 1 ? "" : "s"})` : ""}`, "Show in Finder", () => reveal(data.file));
  } catch (e) {
    showToast((e as Error).message + " Opening the print dialog instead.");
    preview.contentWindow?.print();
  } finally {
    btn.disabled = false;
    btn.textContent = "Export PDF";
  }
};

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function showToast(text: string, action?: string, onAction?: () => void) {
  $("#toastText").textContent = text;
  $("#toastAction").hidden = !action;
  $("#toastAction").textContent = action || "";
  $("#toastAction").onclick = () => { onAction?.(); $("#toast").hidden = true; };
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 8000);
}
$("#toastClose").onclick = () => ($("#toast").hidden = true);
const reveal = (file?: string) => fetch("/api/reveal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file }) });

// ---------- focus (selection as chat topic) ----------
function labelFor(id: string): string {
  if (id === "profile") return "Header";
  for (const s of resolved().sections) {
    if (s.id === id) return `Section: ${s.title}`;
    const it = s.items.find((i) => i.id === id);
    if (it) return [it.title, it.org].filter(Boolean).join(" · ") || s.title;
  }
  return id;
}
function setFocus(id: string | null) {
  state.focus = id ? { id, label: labelFor(id) } : null;
  $("#focusChip").hidden = !state.focus;
  $("#focusLabel").textContent = state.focus ? "Topic: " + state.focus.label : "";
  document.querySelectorAll(".focused").forEach((el) => el.classList.remove("focused"));
  if (id) {
    const card = document.querySelector(`[data-item="${CSS.escape(id)}"]`) || document.querySelector(`[data-section-card="${CSS.escape(id)}"]`) ||
      (id === "profile" ? $("#editor .card:not(.variant-note)") : null);
    card?.classList.add("focused");
    card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    $("#chat").hidden = false;
    $("#chatInput").focus();
  }
  markPreviewFocus();
}
$("#focusClear").onclick = () => setFocus(null);

// ---------- chat ----------
function addMsg(kind: string, text: string, focusLabel?: string): HTMLElement {
  const div = document.createElement("div");
  div.className = "msg " + kind;
  if (focusLabel) {
    const f = document.createElement("span");
    f.className = "focus-ref";
    f.textContent = "✦ " + focusLabel;
    div.appendChild(f);
  }
  div.appendChild(document.createTextNode(text));
  $("#chatLog").appendChild(div);
  $("#chatLog").scrollTop = $("#chatLog").scrollHeight;
  return div;
}

// The chat is a proxy: messages go to your Claude Code terminal session (/cv-listen),
// which answers with the chat_reply MCP tool. We poll for new messages.
const chatState = { lastId: 0, status: { connected: false, busy: false }, unanswered: false };
let statusLine: HTMLElement | null = null;
interface ChatMsg { id: number; role: "user" | "claude"; text: string; display?: string; variant?: string | null; focus?: { label?: string } | null }

async function sendChat(message: string) {
  if (!message.trim()) return;
  try {
    const r = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message, variant: state.variant || undefined, focus: state.focus || undefined }),
    });
    const data = await r.json();
    if (!r.ok) return addMsg("err", data.error);
    await pollChat();
  } catch (e) {
    addMsg("err", (e as Error).message);
  }
}

function focusLabelOf(m: ChatMsg): string {
  return m.focus?.label || (m.variant ? "" : "");
}

async function pollChat() {
  const r = await fetch(`/api/chat?after=${chatState.lastId}`);
  const { messages, status }: { messages: ChatMsg[]; status: { connected: boolean; busy: boolean } } = await r.json();
  for (const m of messages) {
    statusLine?.remove();
    statusLine = null;
    addMsg(m.role === "user" ? "user" : "ai", m.display || m.text, m.role === "user" ? focusLabelOf(m) : "");
    chatState.lastId = m.id;
    chatState.unanswered = m.role === "user";
  }
  chatState.status = status;
  renderChatStatus();
}

function renderChatStatus() {
  const { connected, busy } = chatState.status;
  $("#termStatus").textContent = connected ? "● terminal connected" : "○ terminal not connected";
  $("#termStatus").className = connected ? "term on" : "term";
  $("#termOpen").hidden = connected;
  const text = !chatState.unanswered ? "" : !connected ? "Waiting for the terminal… (start it with the button above)" : busy ? "Claude is working…" : "Sent to the terminal…";
  if (!text) { statusLine?.remove(); statusLine = null; return; }
  if (!statusLine) statusLine = addMsg("sys", text);
  else statusLine.textContent = text;
  $("#chatLog").appendChild(statusLine);
}

$("#termOpen").onclick = async () => {
  $("#termOpen").disabled = true;
  try {
    const r = await fetch("/api/terminal", { method: "POST" });
    const data = await r.json();
    if (!r.ok) addMsg("err", data.error);
    else if (data.already) addMsg("sys", "A terminal session is already listening.");
    else addMsg("sys", `Opened a "cvder" tab in ${data.app} with a Claude Code session (/cv-listen). The first time, approve the cvder MCP server and the listener command.`);
  } catch (e) {
    addMsg("err", (e as Error).message);
  } finally {
    $("#termOpen").disabled = false;
  }
};

$("#chatForm").onsubmit = (e) => {
  e.preventDefault();
  const msg = $("#chatInput").value;
  $("#chatInput").value = "";
  sendChat(msg);
};
$("#chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $<HTMLFormElement>("#chatForm").requestSubmit();
  }
});
$("#chatReset").onclick = async () => {
  if (!confirmDelete($("#chatReset"))) return;
  await fetch("/api/chat/clear", { method: "POST" });
  $("#chatLog").innerHTML = "";
  statusLine = null;
  chatState.unanswered = false;
  addMsg("sys", "Chat cleared. The terminal session keeps its context until you reset it there (/clear).");
};
// Light / dark / system appearance for the app (the CV itself always stays as printed).
const MODES = ["system", "light", "dark"];
// Same-size SVG icons (text glyphs like ☀ ☾ ◐ have different heights and made the top bar jump).
const svg = (body: string) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
const MODE_ICON: Record<string, string> = {
  system: svg('<circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" stroke="none"/>'),
  light: svg('<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>'),
  dark: svg('<path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z"/>'),
};
function applyMode(mode: string) {
  if (mode === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = mode;
  $("#modeToggle").innerHTML = MODE_ICON[mode];
  $("#modeToggle").title = `Appearance: ${mode} (click to change)`;
  store.set("cvder.mode", mode === "system" ? null : mode);
}
const urlMode = new URLSearchParams(location.search).get("mode");
applyMode(urlMode && MODES.includes(urlMode) ? urlMode : store.get("cvder.mode") || "system");
$("#modeToggle").onclick = () => {
  const cur = document.documentElement.dataset.theme || "system";
  applyMode(MODES[(MODES.indexOf(cur) + 1) % MODES.length]);
};
$("#chatToggle").onclick = () => {
  const open = $("#chat").hidden;
  if (open && !$("#stylePanel").hidden) { chatWasOpen = true; openStyle(false); }
  else $("#chat").hidden = !open;
  setTimeout(fitPreview, 0);
};
try { if (localStorage.getItem("cvder.style")) openStyle(true); } catch {}

function tailor() {
  $("#chat").hidden = false;
  sendChat("Tailor this CV version to the job ad saved with it: hide irrelevant blocks, rewrite the headline, summary and achievements toward the ad's key requirements. Don't invent facts; if something important is missing, ask me.");
}

// ---------- variants ----------
/** A form control by its name (form.elements, since form.name etc. are the form's own properties). */
const fld = (form: HTMLFormElement, name: string) => form.elements.namedItem(name) as HTMLInputElement;
const vDialog = $<HTMLDialogElement>("#variantDialog"), vForm = $<HTMLFormElement>("#variantForm");
let editingVariant: Variant | null = null;
function openVariantDialog(v?: Variant) {
  editingVariant = v || null;
  $("#variantDialogTitle").textContent = v ? "Job version" : "New version for a job ad";
  fld(vForm, "name").value = v?.name || "";
  fld(vForm, "jobAd").value = v?.jobAd || "";
  fld(vForm, "fileName").value = v?.fileName || "";
  vDialog.showModal();
}

vDialog.addEventListener("close", async () => {
  const how = vDialog.returnValue;
  if (how !== "save" && how !== "tailor") return;
  const name = fld(vForm, "name").value.trim() || "New version", jobAd = fld(vForm, "jobAd").value, fileName = fld(vForm, "fileName").value.trim().replace(/\.pdf$/i, "");
  try {
    if (editingVariant) await api("update_variant", { variant: editingVariant.id, name, jobAd, fileName });
    else setVariant((await api("create_variant", { name, jobAd, fileName })).id);
    await refresh();
    if (how === "tailor") tailor();
  } catch (e) { toast((e as Error).message); }
});

// ---------- import ----------
const iDialog = $<HTMLDialogElement>("#importDialog"), iForm = $<HTMLFormElement>("#importForm");
let importFile: File | null = null;
function setImportFile(f: File | null | undefined) {
  importFile = f || null;
  $("#dropLabel").textContent = f ? `📄 ${f.name} (${Math.round(f.size / 1024)} KB)` : "Drop a file here or choose one";
  $("#dropZone").classList.toggle("has-file", !!f);
}
$("#importBtn").onclick = () => { setImportFile(null); fld(iForm, "text").value = ""; iDialog.showModal(); };
fld(iForm, "file").onchange = () => setImportFile(fld(iForm, "file").files?.[0]);
$("#dropZone").addEventListener("dragover", (e) => { e.preventDefault(); $("#dropZone").classList.add("over"); });
$("#dropZone").addEventListener("dragleave", () => $("#dropZone").classList.remove("over"));
$("#dropZone").addEventListener("drop", (e) => {
  e.preventDefault();
  $("#dropZone").classList.remove("over");
  setImportFile(e.dataTransfer?.files[0]);
});
const fileToBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(",")[1]);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(f);
});
iDialog.addEventListener("close", async () => {
  if (iDialog.returnValue !== "import") return;
  $("#chat").hidden = false;
  const wait = addMsg("sys", "Reading the document…");
  try {
    const body: Record<string, string> = { mode: fld(iForm, "mode").value, text: fld(iForm, "text").value };
    if (importFile && !body.text.trim()) Object.assign(body, { name: importFile.name, data: await fileToBase64(importFile) });
    const r = await fetch("/api/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json();
    wait.remove();
    if (!r.ok) return addMsg("err", data.error);
    await pollChat();
  } catch (e) {
    wait.remove();
    addMsg("err", (e as Error).message);
  }
});

// ---------- AI guides ----------
const gDialog = $<HTMLDialogElement>("#guidesDialog");
interface GuideInfo { name: string; title: string; when: string; edited: boolean; hasDefault: boolean }
let guides: GuideInfo[] = [], guideName: string | null = null;
async function loadGuides(select?: string | null) {
  guides = await (await fetch("/api/guides")).json();
  $("#guideSelect").innerHTML = guides.map((g) => `<option value="${esc(g.name)}">${esc(g.title)}</option>`).join("");
  await openGuide(select || guideName || guides[0]?.name);
}
async function openGuide(name?: string | null) {
  if (!name) return;
  guideName = name;
  $("#guideSelect").value = name;
  const { text } = await (await fetch(`/api/guides/${name}`)).json();
  $("#guideText").value = text;
  const g = guides.find((x) => x.name === name);
  $("#guideState").textContent = !g?.hasDefault ? "your guide" : g.edited ? "edited" : "default";
  $("#guideReset").textContent = g?.hasDefault ? "Reset to default" : "Delete guide";
  $("#guideReset").hidden = !g?.edited;
}
$("#guidesBtn").onclick = async () => { await loadGuides(); gDialog.showModal(); };
$("#guideSelect").onchange = (e) => openGuide(tgt(e).value);
$("#guideSave").onclick = async () => {
  await fetch(`/api/guides/${guideName}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: $("#guideText").value }) });
  await loadGuides(guideName);
  $("#guideSave").textContent = "Saved ✓";
  setTimeout(() => ($("#guideSave").textContent = "Save"), 1200);
};
$("#guideReset").onclick = async () => {
  if (!confirmDelete($("#guideReset"))) return;
  await fetch(`/api/guides/${guideName}/reset`, { method: "POST" });
  const g = guides.find((x) => x.name === guideName);
  await loadGuides(g?.hasDefault ? guideName : undefined);
};
const guideNewBtn = $("#guideNew");
guideNewBtn.onclick = async () => {
  const input = document.createElement("input");
  input.placeholder = "name, e.g. cover-letter (Enter)";
  guideNewBtn.replaceWith(input);
  input.focus();
  input.onkeydown = async (e) => {
    if (e.key === "Escape") { e.preventDefault(); input.replaceWith(guideNewBtn); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const name = input.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!name) return;
    await fetch(`/api/guides/${name}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: `# ${name}\n\nUse when: …\n\n- …\n` }) });
    input.replaceWith(guideNewBtn);
    await loadGuides(name);
  };
};

// ---------- working folder ----------
interface Workspace { dir: string; chosen: boolean; defaultDir: string; exports: string }
let workspace: Workspace | null = null;
async function loadWorkspace() {
  workspace = await (await fetch("/api/workspace")).json();
  $("#folderPath").textContent = workspace!.dir;
  $("#folderBtn").title = "Working folder: " + workspace!.dir;
}
async function chooseWorkspace(body?: { useDefault?: boolean }) {
  const r = await fetch("/api/workspace", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) });
  const data = await r.json();
  if (!r.ok) return showToast(data.error);
  if (data.cancelled) return;
  await loadWorkspace();
  $("#chatLog").innerHTML = "";
  chatState.lastId = 0;
  statusLine = null;
  await refresh();
  await pollChat();
  showToast(data.copied ? `Moved your data to ${data.dir} (the old copy stays in the app's data/ folder)` : `Using ${data.dir}`, "Show in Finder", () => reveal());
}
$("#folderBtn").onclick = async () => {
  await loadWorkspace();
  const list = await (await fetch("/api/exports")).json();
  $("#exportsList").innerHTML = list.length
    ? list.map((x: { id: string; name: string; date: string; pages: number; file: string }) => `<li><time>${new Date(x.date).toLocaleDateString("en-GB")}</time><span>${esc(x.name)}${x.pages ? ` <span class="muted">· ${x.pages}p</span>` : ""}</span>
        <button class="ghost" data-reveal="${esc(x.file)}">Show</button><button data-compare="x:${esc(x.id)}" title="What changed since this PDF">Compare with now</button></li>`).join("")
    : `<li class="muted">No exports yet. “Export PDF” saves them here and remembers the CV as it was.</li>`;
  $<HTMLDialogElement>("#folderDialog").showModal();
};
$("#exportsList").onclick = (e) => {
  if (tgt(e).dataset.reveal) return reveal(tgt(e).dataset.reveal);
  const cmp = tgt(e).dataset.compare;
  if (cmp) { $<HTMLDialogElement>("#folderDialog").close(); setCompare(cmp); }
};
$("#folderReveal").onclick = () => reveal();
$("#folderChange").onclick = async () => { $<HTMLDialogElement>("#folderDialog").close(); await chooseWorkspace(); };

function welcomeCard() {
  if (!workspace || workspace.chosen) return "";
  return `<div class="card welcome"><h4>Where should cvder keep your CVs?</h4>
    <p>Pick a working folder for your CV, its history, your AI guides and exported PDFs. You can change it later (Folder).</p>
    <div class="row"><button class="primary" data-act="ws-default">Use ${esc(workspace.defaultDir.replace(/^\/Users\/[^/]+/, "~"))}</button>
    <button data-act="ws-choose">Choose folder…</button></div></div>`;
}

// ---------- documents (master + job versions) ----------
const ago = (t: number | null) => {
  if (!t) return "";
  const s = (Date.now() - t) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString("en-GB");
};
async function renderDocs() {
  const box = $("#docs");
  if (!box) return;
  interface Doc { id: string; name: string; fileName: string; defaultFileName: string; changed: number | null; exported: { date: string } | null; master?: boolean; overrides?: number; hidden?: number }
  let docs: Doc[];
  try { docs = await (await fetch("/api/documents")).json(); } catch { return; }
  const cur = state.variant || "master";
  box.innerHTML = `<div class="docs-head"><strong>Documents</strong><span class="spacer"></span><button class="ghost" data-act="doc-new">+ New version</button></div>` +
    docs.map((d) => {
      const on = d.id === cur;
      const meta = [d.master ? "everything you've done" : `${d.overrides} change${d.overrides === 1 ? "" : "s"}, ${d.hidden} hidden · inherits from Master`,
        d.exported ? `exported ${new Date(d.exported.date).toLocaleDateString("en-GB")}` : "not exported yet"].join(" · ");
      return `<div class="doc ${on ? "on" : ""}" data-doc="${esc(d.id)}">
        <div class="doc-row"><span class="n">${esc(d.name)}</span><span class="when">${d.changed ? "edited " + ago(d.changed) : ""}</span></div>
        <div class="meta">${esc(meta)}</div>
        ${on ? `<div class="file"><input data-filename="${esc(d.id)}" value="${esc(d.fileName)}" placeholder="${esc(d.defaultFileName)}" title="PDF file name (Export PDF writes and updates this file)"><span>.pdf</span></div>
        <div class="acts"><button data-act="doc-dup">Duplicate</button>${d.master ? "" : `<button data-act="doc-ad">Job ad</button><button data-act="doc-rename">Rename</button><button class="ghost" data-act="del-variant">Delete</button>`}</div>` : ""}
      </div>`;
    }).join("");
}
$("#editor").addEventListener("click", (e) => {
  const doc = tgt(e).closest<HTMLElement>("[data-doc]");
  if (!doc || tgt(e).closest<HTMLElement>("button, input") || doc.classList.contains("on")) return;
  setVariant(doc.dataset.doc === "master" ? "" : doc.dataset.doc || "");
  refresh();
});
$("#editor").addEventListener("change", async (e) => {
  const id = tgt(e).dataset?.filename;
  if (id === undefined) return;
  e.stopPropagation();
  await act("set_file_name", { fileName: tgt(e).value.replace(/\.pdf$/i, ""), variant: id === "master" ? undefined : id }, { editor: false });
  renderDocs();
}, true);
async function duplicateDoc() {
  const v = variantObj();
  const name = (v ? v.name : "New version") + " (copy)";
  const r = await api("create_variant", v ? { name, copyFrom: v.id } : { name: "New version" });
  setVariant(r.id);
  await refresh();
  showToast(v ? `Duplicated as “${name}”.` : "New version created from the Master CV. Rename it and paste the job ad.", v ? "" : "Job ad", () => openVariantDialog(variantObj()));
}

// ---------- save (checkpoints) ----------
async function updateSaveState() {
  try {
    const s = await (await fetch("/api/status" + (state.variant ? `?variant=${encodeURIComponent(state.variant)}` : ""))).json();
    const el = $("#saveState");
    if (!s.checkpoint) { el.textContent = "no checkpoint yet"; el.className = "save-state"; return; }
    const dirty = s.changes > 0 || !s.identical;
    el.textContent = s.changes > 0 ? `● ${s.changes} change${s.changes === 1 ? "" : "s"} since “${s.checkpoint.name}”`
      : s.identical ? `✓ saved as “${s.checkpoint.name}”` : `● other documents changed since “${s.checkpoint.name}”`;
    el.className = "save-state " + (dirty ? "dirty" : "clean");
    el.title = `Last checkpoint: ${new Date(s.checkpoint.at).toLocaleString("en-GB")}. Click to see what changed.`;
    el.dataset.cp = s.checkpoint.id;
  } catch {}
}
$("#saveState").onclick = () => { const id = $("#saveState").dataset.cp; if (id) setCompare("c:" + id); };
function openSave() {
  fld($<HTMLFormElement>("#saveForm"), "name").value = "";
  $<HTMLDialogElement>("#saveDialog").showModal();
  fld($<HTMLFormElement>("#saveForm"), "name").focus();
}
$("#saveBtn").onclick = openSave;
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!$<HTMLDialogElement>("#saveDialog").open) openSave(); }
});
$<HTMLDialogElement>("#saveDialog").addEventListener("close", async () => {
  if ($<HTMLDialogElement>("#saveDialog").returnValue !== "save") return;
  // Leave any field being edited first, so its change is part of the checkpoint.
  (document.activeElement as HTMLElement | null)?.blur?.();
  await new Promise((r) => setTimeout(r, 300));
  const r = await fetch("/api/checkpoints", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: fld($<HTMLFormElement>("#saveForm"), "name").value }) });
  const cp = await r.json();
  if (!r.ok) return showToast(cp.error);
  showToast(`Saved checkpoint “${cp.name}”.`);
  updateSaveState();
});

// ---------- compare ----------
state.compare = new URLSearchParams(location.search).get("compare") || "";
$("#changesPanel").hidden = !state.compare;
async function fillCompare() {
  const sel = $<HTMLSelectElement>("#compare");
  const [exports, versions, cps] = await Promise.all([(await fetch("/api/exports")).json(), api("list_versions", { limit: 40 }), api("list_checkpoints")]);
  const opt = (v: string, label: string) => `<option value="${esc(v)}">${esc(label)}</option>`;
  sel.innerHTML = opt("", "— nothing —") +
    (state.variant ? opt("master", "Master CV") : "") +
    (cps.length ? `<optgroup label="Checkpoints">${cps.map((c: { id: string; name: string; at: number }) => opt("c:" + c.id, `${c.name} · ${new Date(c.at).toLocaleDateString("en-GB")}`)).join("")}</optgroup>` : "") +
    (exports.length ? `<optgroup label="Exported PDFs">${exports.map((x: { id: string; name: string }) => opt("x:" + x.id, `${x.name}`)).join("")}</optgroup>` : "") +
    (versions.length ? `<optgroup label="Autosave steps (before…)">${versions.map((v: { id: string; message: string }) => opt("v:" + v.id, `${versionTime(v.id)} · before: ${readable(v.message)}`)).join("")}</optgroup>` : "");
  if (state.compare && ![...sel.options].some((o) => o.value === state.compare)) sel.insertAdjacentHTML("beforeend", opt(state.compare, state.compare));
  sel.value = state.compare || "";
}
function setCompare(v: string) {
  state.compare = v || "";
  $("#changesPanel").hidden = !state.compare;
  reloadPreview();
  fillCompare();
}
$("#compare").onfocus = fillCompare;
$("#compare").onchange = (e) => setCompare(tgt(e).value);
$("#changesClose").onclick = () => setCompare("");
async function renderChanges() {
  try {
    const qs = new URLSearchParams({ compare: state.compare || "", ...(state.variant ? { variant: state.variant } : {}) });
    const r = await fetch("/api/compare?" + qs);
    const d = await r.json();
    if (!r.ok) {
      $("#changesTitle").textContent = r.status === 404 && d.error === "Not found"
        ? "The server is older than this page: restart it (npm start) and reload."
        : d.error;
      $("#changesList").innerHTML = "";
      return;
    }
    $("#changesTitle").textContent = d.count ? `${d.count} change${d.count === 1 ? "" : "s"} vs ${d.label}` : `No changes vs ${d.label}`;
    $("#changesList").innerHTML = d.changes.map((c: { id: string; kind: string; what: string; where: string }) =>
      `<li data-goto="${esc(c.id)}"><span class="k ${c.kind}">${c.kind}</span><span>${esc(c.what)} <span class="w">· ${esc(c.where)}</span></span></li>`).join("");
  } catch (e) {
    $("#changesTitle").textContent = (e as Error).message;
  }
}
$("#changesList").onclick = (e) => {
  const li = tgt(e).closest<HTMLElement>("[data-goto]");
  const el = li && preview.contentDocument?.querySelector(`[data-id="${CSS.escape(li.dataset.goto || "")}"]`);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.add("cvder-focus");
  setTimeout(() => el.classList.remove("cvder-focus"), 1600);
};
$("#changesPdf").onclick = () => exportPdf({ compare: state.compare });

// ---------- history ----------
function versionTime(id: string): string {
  const iso = id.slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/, "T$1:$2:$3.$4Z");
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleString("en-GB");
}
// Show names instead of internal ids in history messages ("Delete item i_x7" -> "Delete item “Frontend Developer”").
function readable(msg: string): string {
  const label: Record<string, string> = {};
  for (const v of state.cv.variants || []) label[v.id] = v.name;
  for (const sec of state.cv.sections) {
    label[sec.id] = sec.title;
    for (const it of sec.items) label[it.id] = it.title || it.org || "item";
  }
  return msg.replace(/\b([vsi]_[a-z0-9]{4,8})\b/g, (m) => (label[m] ? `“${label[m]}”` : m)).replace(/ \(variant (“[^”]*”)\)/, " in $1");
}

// History: by default the moments that matter (checkpoints and exported PDFs); every autosave step on request.
async function renderHistory() {
  const steps = $("#historySteps").checked;
  $("#historyAllWrap").hidden = !steps;
  if (!steps) {
    const [cps, exps] = await Promise.all([api("list_checkpoints"), (await fetch("/api/exports")).json()]);
    const rows = [
      ...cps.map((c: { id: string; name: string; at: number; kind: string }) => ({ at: c.at, kind: c.kind === "auto" ? "auto" : "manual", label: c.name, compare: "c:" + c.id, restore: c.id })),
      ...exps.map((x: { id: string; name: string; date: string }) => ({ at: Date.parse(x.date), kind: "export", label: `PDF: ${x.name}`, compare: "x:" + x.id })),
    ].sort((a: { at: number }, b: { at: number }) => b.at - a.at);
    $("#historyScope").textContent = "Checkpoints (Save / ⌘S, automatic ones before big steps) and exported PDFs. They are kept until you delete them.";
    $("#historyList").innerHTML = rows.length
      ? rows.map((r: { at: number; kind: string; label: string; compare: string; restore?: string }) => `<li><time>${new Date(r.at).toLocaleString("en-GB")}</time><span><strong>${esc(r.label)}</strong></span>
          <span class="kind ${r.kind}">${r.kind === "manual" ? "checkpoint" : r.kind === "auto" ? "automatic" : "export"}</span>
          <button class="ghost" data-compare="${esc(r.compare)}">Compare</button>${r.restore ? `<button data-checkpoint="${esc(r.restore)}">Restore</button>` : ""}</li>`).join("")
      : `<li class="muted">No checkpoints yet. Press Save (⌘S) when the CV is in a state worth remembering.</li>`;
    return;
  }
  const list = await api("list_versions", { limit: 300 });
  const cur = state.variant || "master", all = $("#historyAll").checked;
  const names: Record<string, string> = Object.fromEntries([["master", "Master"], ...(state.cv.variants || []).map((v) => [v.id, v.name])]);
  type V = { id: string; message: string; scope: string };
  const rows = (list as V[]).filter((v) => all || v.scope === cur || v.scope === "all" || (cur !== "master" && v.scope === "master"));
  $("#historyScope").textContent = all ? "All documents." : cur === "master" ? "Changes to the Master CV." : `Changes to “${names[cur]}”, plus Master changes it inherits (yellow).`;
  $("#historyList").innerHTML = rows.length
    ? rows.slice(0, 120).map((v) => {
        const tag = v.scope === "all" ? "" : `<span class="scope ${cur !== "master" && v.scope === "master" && !all ? "inherited" : ""}">${esc(names[v.scope] || "deleted version")}</span>`;
        return `<li><time>${versionTime(v.id)}</time><span>before: ${esc(readable(v.message))}</span>${tag}<button class="ghost" data-compare="v:${esc(v.id)}">Compare</button><button data-version="${esc(v.id)}">Restore</button></li>`;
      }).join("")
    : `<li class="muted">No changes yet.</li>`;
}
$("#historyBtn").onclick = async () => {
  await renderHistory();
  $<HTMLDialogElement>("#historyDialog").showModal();
};
$("#historyAll").onchange = renderHistory;
$("#historySteps").onchange = renderHistory;
$("#historyList").onclick = async (e) => {
  const cmp = tgt(e).dataset.compare;
  if (cmp) { $<HTMLDialogElement>("#historyDialog").close(); return setCompare(cmp); }
  if (tgt(e).dataset.checkpoint) {
    if (!confirmDelete(tgt(e))) return;
    $<HTMLDialogElement>("#historyDialog").close();
    await act("restore_checkpoint", { checkpoint: tgt(e).dataset.checkpoint });
    return showToast("Restored. The state before is still in the autosave steps, so this can be undone.");
  }
  const id = tgt(e).dataset.version;
  if (!id) return;
  $<HTMLDialogElement>("#historyDialog").close();
  await act("restore_version", { version: id });
};

// ---------- live sync (changes from MCP / Claude Code show up here) ----------
setInterval(async () => {
  try {
    const { rev } = await (await fetch("/api/rev")).json();
    if (rev === state.rev && !state.pendingReload) return;
    const typing = document.activeElement?.closest?.("#editor") && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (typing) { state.pendingReload = true; return; }
    state.pendingReload = false;
    await refresh();
  } catch {}
}, 1500);

await loadWorkspace();
fillCompare().catch(() => {});
await refresh();
await pollChat();
setInterval(() => pollChat().catch(() => {}), 1500);
