// cvder editor. Every edit is a call to the same tools Claude uses (POST /api/tool).
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};

const TYPE_LABEL = { experience: "Experience", education: "Education", skills: "Skills", text: "Text" };
const state = {
  cv: null, rev: 0, themes: [], fonts: [], sectionTypes: [],
  variant: store.get("cvder.variant") || "",
  focus: null, // { id, label }
  pendingReload: false,
};

// ---------- data ----------
async function api(name, input = {}) {
  const r = await fetch("/api/tool", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, input }) });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data.result;
}

async function loadCv() {
  const data = await (await fetch("/api/cv")).json();
  Object.assign(state, { cv: data.cv, rev: data.rev, themes: data.themes, fonts: data.fonts, sectionTypes: data.sectionTypes });
  if (state.variant && !variantObj()) setVariant("");
}

const variantObj = () => (state.cv.variants || []).find((v) => v.id === state.variant);

function resolved() {
  const cv = state.cv, v = variantObj();
  if (!v) return { profile: cv.profile, theme: cv.theme, font: cv.font || "theme", sections: cv.sections };
  const hidden = new Set(v.hidden || []), ov = v.overrides || {};
  return {
    profile: { ...cv.profile, ...(ov.profile || {}) },
    theme: v.theme || cv.theme,
    font: v.font || cv.font || "theme",
    sections: cv.sections.map((s) => ({ ...s, ...(ov[s.id] || {}), _hidden: hidden.has(s.id),
      items: s.items.map((i) => ({ ...i, ...(ov[i.id] || {}), _hidden: hidden.has(i.id) })) })),
  };
}
const overridden = (id, field) => !!variantObj()?.overrides?.[id] && field in variantObj().overrides[id];

/** After any change: reload data, refresh preview; re-render the editor only when asked. */
async function refresh({ editor = true } = {}) {
  await loadCv();
  if (editor) renderEditor();
  renderTopbar();
  reloadPreview();
}

async function act(name, input, opts) {
  try {
    await api(name, input);
    await refresh(opts);
  } catch (e) {
    toast(e.message);
  }
}

function toast(msg) {
  addMsg("err", msg);
  $("#chat").hidden = false;
}

// ---------- topbar ----------
function setVariant(id) {
  state.variant = id || "";
  store.set("cvder.variant", state.variant || null);
}

function renderTopbar() {
  const sel = $("#variant");
  sel.innerHTML = `<option value="">Master CV (everything)</option>` +
    (state.cv.variants || []).map((v) => `<option value="${esc(v.id)}">For job: ${esc(v.name)}</option>`).join("");
  sel.value = state.variant;
  $("#editVariant").hidden = !state.variant;
  const theme = resolved().theme;
  $("#themes").innerHTML = state.themes.map((t) => `<option value="${t}">${t}</option>`).join("");
  $("#themes").value = theme;
  $("#font").innerHTML = state.fonts.map((f) => `<option value="${f.key}">${esc(f.label)}</option>`).join("");
  $("#font").value = resolved().font;
  $("#chatScope").textContent = variantObj() ? `· ${variantObj().name}` : "· master CV";
}

$("#variant").onchange = (e) => { setVariant(e.target.value); refresh(); };
$("#themes").onchange = (e) => act("set_theme", { theme: e.target.value, variant: state.variant || undefined }, { editor: false });
$("#font").onchange = (e) => act("set_font", { font: e.target.value, variant: state.variant || undefined }, { editor: false });

// ---------- editor ----------
function field(label, scope, id, name, value, { area = false, full = false, rows = 3, placeholder = "" } = {}) {
  const cls = ["f", full && "full", scope !== "section" && overridden(scope === "profile" ? "profile" : id, name) && "overridden"].filter(Boolean).join(" ");
  const attrs = `data-scope="${scope}" data-id="${esc(id)}" data-field="${name}" placeholder="${esc(placeholder)}"`;
  const control = area ? `<textarea ${attrs} rows="${rows}">${esc(value)}</textarea>` : `<input ${attrs} value="${esc(value)}">`;
  return `<label class="${cls}">${label}${control}</label>`;
}

function itemCard(sec, it) {
  const v = !!state.variant;
  const buttons = `
    ${v ? `<button class="icon" data-act="toggle-hide" data-id="${it.id}" title="${it._hidden ? "Show in this version" : "Hide in this version"}">${it._hidden ? "◌" : "◉"}</button>` : ""}
    ${v && variantObj().overrides?.[it.id] ? `<button class="icon" data-act="reset" data-id="${it.id}" title="Restore the master CV text">↺</button>` : ""}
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
  $("#editor").innerHTML = welcomeCard() + note + profile + sections + addSection;
}

const parseValue = (field, value) =>
  field === "bullets" ? value.split("\n").map((s) => s.trim()).filter(Boolean)
  : field === "links" ? value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
  : value;

$("#editor").addEventListener("change", async (e) => {
  const el = e.target, { scope, id, field } = el.dataset;
  if (!scope) return;
  const value = parseValue(field, el.value);
  const variant = state.variant || undefined;
  if (scope === "profile") await act("update_profile", { fields: { [field]: value }, variant }, { editor: false });
  else if (scope === "item") await act("update_item", { item: id, fields: { [field]: value }, variant }, { editor: false });
  else if (scope === "section") await act("update_section", { section: id, title: value, variant }, { editor: false });
  if (variant) el.closest("label")?.classList.add("overridden");
});

$("#editor").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const id = b.dataset.id, variant = state.variant || undefined;
  switch (b.dataset.act) {
    case "focus": return setFocus(id);
    case "add-item": return act("add_item", { section: id, fields: { title: "", bullets: [] }, index: 0 });
    case "del-item": if (confirmDelete(b)) return act("delete_item", { item: id }); return;
    case "del-section": if (confirmDelete(b)) return act("delete_section", { section: id }); return;
    case "add-section": {
      const type = $("#newSectionType").value;
      return act("add_section", { type, title: TYPE_LABEL[type] || "New section" });
    }
    case "sec-up": return act("move", { id, index: Number(b.dataset.index) - 1 });
    case "sec-down": return act("move", { id, index: Number(b.dataset.index) + 1 });
    case "toggle-hide": return act("set_hidden", { variant, ids: [id], hidden: !(variantObj().hidden || []).includes(id) });
    case "reset": return act("reset_override", { variant, id });
    case "tailor": return tailor();
    case "ws-default": return chooseWorkspace({ useDefault: true });
    case "ws-choose": return chooseWorkspace();
    case "del-variant":
      if (confirmDelete(b)) { await api("delete_variant", { variant }); setVariant(""); return refresh(); }
      return;
  }
});

// Two-click delete instead of a blocking confirm() dialog.
function confirmDelete(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1";
  const old = btn.textContent;
  btn.textContent = btn.classList.contains("icon") ? "✕?" : "Sure?";
  btn.style.color = "var(--warn)";
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = old; btn.style.color = ""; }, 2500);
  return false;
}

// Drag and drop items (also between sections).
let dragId = null;
$("#editor").addEventListener("dragstart", (e) => {
  const card = e.target.closest(".item-card");
  if (!card) return;
  dragId = card.dataset.item;
  card.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setDragImage(card, 10, 10);
});
$("#editor").addEventListener("dragend", () => {
  dragId = null;
  document.querySelectorAll(".dragging,.drop-before").forEach((el) => el.classList.remove("dragging", "drop-before"));
});
$("#editor").addEventListener("dragover", (e) => {
  if (!dragId) return;
  const list = e.target.closest("[data-items]");
  if (!list) return;
  e.preventDefault();
  document.querySelectorAll(".drop-before").forEach((el) => el.classList.remove("drop-before"));
  const before = dropTarget(list, e.clientY);
  if (before) before.classList.add("drop-before");
});
$("#editor").addEventListener("drop", (e) => {
  const list = e.target.closest("[data-items]");
  if (!dragId || !list) return;
  e.preventDefault();
  const cards = [...list.querySelectorAll(".item-card")].filter((c) => c.dataset.item !== dragId);
  const before = dropTarget(list, e.clientY);
  const index = before ? cards.indexOf(before) : cards.length;
  act("move", { id: dragId, index, section: list.dataset.items });
});
function dropTarget(list, y) {
  return [...list.querySelectorAll(".item-card:not(.dragging)")].find((c) => {
    const r = c.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
}

// ---------- preview ----------
const preview = $("#preview");
function reloadPreview() {
  let scroll = 0;
  try { scroll = preview.contentWindow.scrollY; } catch {}
  preview.onload = () => {
    const doc = preview.contentDocument;
    preview.contentWindow.scrollTo(0, scroll);
    const st = doc.createElement("style");
    st.textContent = "@media screen{[data-id]{cursor:pointer}[data-id]:hover{outline:1px dashed #d9502f;outline-offset:3px}.cvder-focus{outline:2px solid #d9502f!important;outline-offset:2px}}";
    doc.head.appendChild(st);
    fitPreview();
    markPreviewFocus();
    doc.addEventListener("click", (e) => {
      const el = e.target.closest("[data-id]");
      if (el) setFocus(el.dataset.id);
    });
  };
  const q = state.variant ? `?variant=${encodeURIComponent(state.variant)}` : "";
  preview.src = "/render" + q;
}
// Scale the A4 page down to fit the preview column (screen only; print is untouched).
function fitPreview() {
  const doc = preview.contentDocument, page = doc?.querySelector(".page");
  if (!page) return;
  let st = doc.getElementById("cvder-fit");
  if (!st) { st = doc.createElement("style"); st.id = "cvder-fit"; doc.head.appendChild(st); }
  const pageW = 794 + 48; // 210mm at 96dpi + breathing room
  const z = Math.min(1, preview.clientWidth / pageW);
  st.textContent = `@media screen { .page { zoom: ${z.toFixed(3)}; } }`;
}
new ResizeObserver(() => fitPreview()).observe(preview);
function markPreviewFocus() {
  const doc = preview.contentDocument;
  if (!doc) return;
  doc.querySelectorAll(".cvder-focus").forEach((el) => el.classList.remove("cvder-focus"));
  if (state.focus) doc.querySelector(`[data-id="${CSS.escape(state.focus.id)}"]`)?.classList.add("cvder-focus");
}
$("#pdfBtn").onclick = async () => {
  const btn = $("#pdfBtn");
  btn.disabled = true;
  btn.textContent = "Exporting…";
  try {
    const r = await fetch("/api/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ variant: state.variant || undefined }) });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    showToast(`Saved ${data.name}`, "Show in Finder", () => reveal(data.file));
  } catch (e) {
    showToast(e.message + " Opening the print dialog instead.");
    preview.contentWindow.print();
  } finally {
    btn.disabled = false;
    btn.textContent = "Export PDF";
  }
};

let toastTimer;
function showToast(text, action, onAction) {
  $("#toastText").textContent = text;
  $("#toastAction").hidden = !action;
  $("#toastAction").textContent = action || "";
  $("#toastAction").onclick = () => { onAction?.(); $("#toast").hidden = true; };
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").hidden = true), 8000);
}
$("#toastClose").onclick = () => ($("#toast").hidden = true);
const reveal = (file) => fetch("/api/reveal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file }) });

// ---------- focus (selection as chat topic) ----------
function labelFor(id) {
  if (id === "profile") return "Header";
  for (const s of resolved().sections) {
    if (s.id === id) return `Section: ${s.title}`;
    const it = s.items.find((i) => i.id === id);
    if (it) return [it.title, it.org].filter(Boolean).join(" · ") || s.title;
  }
  return id;
}
function setFocus(id) {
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
function addMsg(kind, text, focusLabel) {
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
let statusLine = null;

async function sendChat(message) {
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
    addMsg("err", e.message);
  }
}

function focusLabelOf(m) {
  return m.focus?.label || (m.variant ? "" : "");
}

async function pollChat() {
  const r = await fetch(`/api/chat?after=${chatState.lastId}`);
  const { messages, status } = await r.json();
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
    addMsg("err", e.message);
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
    $("#chatForm").requestSubmit();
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
const svg = (body) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
const MODE_ICON = {
  system: svg('<circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor" stroke="none"/>'),
  light: svg('<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>'),
  dark: svg('<path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1z"/>'),
};
function applyMode(mode) {
  if (mode === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = mode;
  $("#modeToggle").innerHTML = MODE_ICON[mode];
  $("#modeToggle").title = `Appearance: ${mode} (click to change)`;
  store.set("cvder.mode", mode === "system" ? null : mode);
}
const urlMode = new URLSearchParams(location.search).get("mode");
applyMode(MODES.includes(urlMode) ? urlMode : store.get("cvder.mode") || "system");
$("#modeToggle").onclick = () => {
  const cur = document.documentElement.dataset.theme || "system";
  applyMode(MODES[(MODES.indexOf(cur) + 1) % MODES.length]);
};
$("#chatToggle").onclick = () => { $("#chat").hidden = !$("#chat").hidden; };

function tailor() {
  $("#chat").hidden = false;
  sendChat("Tailor this CV version to the job ad saved with it: hide irrelevant blocks, rewrite the headline, summary and achievements toward the ad's key requirements. Don't invent facts; if something important is missing, ask me.");
}

// ---------- variants ----------
const vDialog = $("#variantDialog"), vForm = $("#variantForm");
let editingVariant = null;
function openVariantDialog(v) {
  editingVariant = v || null;
  $("#variantDialogTitle").textContent = v ? "Job version" : "New version for a job ad";
  vForm.name.value = v?.name || "";
  vForm.jobAd.value = v?.jobAd || "";
  vDialog.showModal();
}
$("#newVariant").onclick = () => openVariantDialog();
$("#editVariant").onclick = () => openVariantDialog(variantObj());
vDialog.addEventListener("close", async () => {
  const how = vDialog.returnValue;
  if (how !== "save" && how !== "tailor") return;
  const name = vForm.name.value.trim() || "New version", jobAd = vForm.jobAd.value;
  try {
    if (editingVariant) await api("update_variant", { variant: editingVariant.id, name, jobAd });
    else setVariant((await api("create_variant", { name, jobAd })).id);
    await refresh();
    if (how === "tailor") tailor();
  } catch (e) { toast(e.message); }
});

// ---------- import ----------
const iDialog = $("#importDialog"), iForm = $("#importForm");
let importFile = null;
function setImportFile(f) {
  importFile = f || null;
  $("#dropLabel").textContent = f ? `📄 ${f.name} (${Math.round(f.size / 1024)} KB)` : "Drop a file here or choose one";
  $("#dropZone").classList.toggle("has-file", !!f);
}
$("#importBtn").onclick = () => { setImportFile(null); iForm.text.value = ""; iDialog.showModal(); };
iForm.file.onchange = () => setImportFile(iForm.file.files[0]);
$("#dropZone").addEventListener("dragover", (e) => { e.preventDefault(); $("#dropZone").classList.add("over"); });
$("#dropZone").addEventListener("dragleave", () => $("#dropZone").classList.remove("over"));
$("#dropZone").addEventListener("drop", (e) => {
  e.preventDefault();
  $("#dropZone").classList.remove("over");
  setImportFile(e.dataTransfer.files[0]);
});
const fileToBase64 = (f) => new Promise((resolve, reject) => {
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
    const body = { mode: iForm.mode.value, text: iForm.text.value };
    if (importFile && !body.text.trim()) Object.assign(body, { name: importFile.name, data: await fileToBase64(importFile) });
    const r = await fetch("/api/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json();
    wait.remove();
    if (!r.ok) return addMsg("err", data.error);
    await pollChat();
  } catch (e) {
    wait.remove();
    addMsg("err", e.message);
  }
});

// ---------- AI guides ----------
const gDialog = $("#guidesDialog");
let guides = [], guideName = null;
async function loadGuides(select) {
  guides = await (await fetch("/api/guides")).json();
  $("#guideSelect").innerHTML = guides.map((g) => `<option value="${esc(g.name)}">${esc(g.title)}</option>`).join("");
  await openGuide(select || guideName || guides[0]?.name);
}
async function openGuide(name) {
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
$("#guideSelect").onchange = (e) => openGuide(e.target.value);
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
let workspace = null;
async function loadWorkspace() {
  workspace = await (await fetch("/api/workspace")).json();
  $("#folderPath").textContent = workspace.dir;
  $("#folderBtn").title = "Working folder: " + workspace.dir;
}
async function chooseWorkspace(body) {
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
$("#folderBtn").onclick = async () => { await loadWorkspace(); $("#folderDialog").showModal(); };
$("#folderReveal").onclick = () => reveal();
$("#folderChange").onclick = async () => { $("#folderDialog").close(); await chooseWorkspace(); };

function welcomeCard() {
  if (!workspace || workspace.chosen) return "";
  return `<div class="card welcome"><h4>Where should cvder keep your CVs?</h4>
    <p>Pick a working folder for your CV, its history, your AI guides and exported PDFs. You can change it later (Folder).</p>
    <div class="row"><button class="primary" data-act="ws-default">Use ${esc(workspace.defaultDir.replace(/^\/Users\/[^/]+/, "~"))}</button>
    <button data-act="ws-choose">Choose folder…</button></div></div>`;
}

// ---------- history ----------
function versionTime(id) {
  const iso = id.slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/, "T$1:$2:$3.$4Z");
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleString("en-GB");
}
$("#historyBtn").onclick = async () => {
  const list = await api("list_versions", { limit: 100 });
  $("#historyList").innerHTML = list.length
    ? list.map((v) => `<li><time>${versionTime(v.id)}</time><span>before: ${esc(v.message)}</span><button data-version="${esc(v.id)}">Restore</button></li>`).join("")
    : `<li class="muted">No changes yet.</li>`;
  $("#historyDialog").showModal();
};
$("#historyList").onclick = async (e) => {
  const id = e.target.dataset.version;
  if (!id) return;
  $("#historyDialog").close();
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
await refresh();
await pollChat();
setInterval(() => pollChat().catch(() => {}), 1500);
