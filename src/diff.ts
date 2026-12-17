// Structured CV diff: compares two resolved CVs block by block (profile, sections, items by id) and word by
// word inside changed text. Produces a summary (for lists) and an annotated CV (for rendering with marks).

import type { Change, Html, Item, Profile, RenderCv, RenderItem, RenderProfile, RenderSection, ResolvedCv, Text } from "./types.ts";

const TEXT_FIELDS = ["title", "org", "location", "from", "to", "text"] as const;
const PROFILE_FIELDS = ["name", "title", "email", "phone", "location", "summary"] as const;

const ENT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ENT[c]);

/** Word-level diff: [["=", "same "], ["-", "old "], ["+", "new "]]. */
export type Op = "=" | "-" | "+";
export function wordDiff(a = "", b = ""): [Op, string][] {
  const A = String(a).match(/\s+|[^\s]+/g) || [], B = String(b).match(/\s+|[^\s]+/g) || [];
  const n = A.length, m = B.length;
  // LCS table (CV texts are short, so O(n*m) is fine)
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: [Op, string][] = [];
  const push = (op: Op, t: string) => (out.length && out[out.length - 1][0] === op ? (out[out.length - 1][1] += t) : out.push([op, t]));
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { push("=", A[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push("-", A[i++]);
    else push("+", B[j++]);
  }
  while (i < n) push("-", A[i++]);
  while (j < m) push("+", B[j++]);
  return out;
}

const diffHtml = (a: string, b: string) =>
  wordDiff(a, b).map(([op, t]) => (op === "=" ? esc(t) : op === "+" ? `<ins>${esc(t)}</ins>` : `<del>${esc(t)}</del>`)).join("");
// Only objects created here are rendered as HTML (render.js checks this set), never values from CV data.
export const TRUSTED = new WeakSet<object>();
const html = (h: string): Html => { const o = { __html: h }; TRUSTED.add(o); return o; };
const marked = (a: string, b: string) => html(diffHtml(a, b));
const ghost = (t: string) => html(`<del>${esc(t)}</del>`);
const fresh = (t: string | undefined) => html(`<ins>${esc(t)}</ins>`);

/** Bullets diff: pair bullets by position-insensitive best match (LCS on exact text, then pair leftovers in order). */
type BulletOp = { op: "=" | "~"; from: string; to: string } | { op: "-"; from: string } | { op: "+"; to: string };
function bulletsDiff(a: string[] = [], b: string[] = []): BulletOp[] {
  const res: BulletOp[] = [];
  let i = 0, j = 0;
  const bSet = new Set(b), aSet = new Set(a);
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { res.push({ op: "=", from: a[i], to: b[j] }); i++; j++; }
    else if (i < a.length && !bSet.has(a[i]) && j < b.length && !aSet.has(b[j])) { res.push({ op: "~", from: a[i], to: b[j] }); i++; j++; }
    else if (i < a.length && !bSet.has(a[i])) res.push({ op: "-", from: a[i++] });
    else if (j < b.length && !aSet.has(b[j])) res.push({ op: "+", to: b[j++] });
    else if (i < a.length) { res.push({ op: "-", from: a[i++] }); }
    else res.push({ op: "+", to: b[j++] });
  }
  return res;
}

/**
 * Compare base (before) with cur (now). Returns { changes: [...], count, annotated } where annotated is cur with
 * changed text as {__html} values, removed items/sections kept as ghosts, and _diff flags for styling.
 */
export function diffCv(base: ResolvedCv, cur: ResolvedCv): { changes: Change[]; count: number; annotated: RenderCv } {
  const changes: Change[] = [];
  const annotated: RenderCv = structuredClone(cur);

  // profile
  const bp: Profile = base.profile || {}, cp: Profile = cur.profile || {};
  for (const f of PROFILE_FIELDS) {
    if ((bp[f] || "") !== (cp[f] || "")) {
      changes.push({ id: "profile", kind: "changed", where: "Header", what: f });
      const was = bp[f], now = cp[f];
      (annotated.profile as RenderProfile)[f] = was ? (now ? marked(was, now) : ghost(was)) : fresh(now);
    }
  }
  const bl = (bp.links || []).join(" · "), cl = (cp.links || []).join(" · ");
  if (bl !== cl) changes.push({ id: "profile", kind: "changed", where: "Header", what: "links" });

  // sections and items
  const bSecs = new Map((base.sections || []).map((s, i) => [s.id, { s, i }]));
  const cSecIds = new Set((cur.sections || []).map((s) => s.id));
  const bItemSec = new Map<string, { sec: string; idx: number; it: Item }>();
  for (const s of base.sections || []) s.items.forEach((it, idx) => bItemSec.set(it.id, { sec: s.id, idx, it }));

  annotated.sections = [];
  (cur.sections || []).forEach((cs, ci) => {
    const prev = bSecs.get(cs.id)?.s;
    const out: RenderSection = { ...cs, items: [] };
    if (!prev) {
      out._diff = "added";
      out.title = fresh(cs.title);
      changes.push({ id: cs.id, kind: "added", where: cs.title, what: "section" });
    } else if (prev.title !== cs.title) {
      out.title = marked(prev.title, cs.title);
      changes.push({ id: cs.id, kind: "changed", where: cs.title, what: "section title" });
    }
    const curIds = new Set(cs.items.map((i) => i.id));
    // removed items of this section, kept as ghosts at their old position
    const ghosts = prev ? prev.items.map((it, idx) => ({ it, idx })).filter(({ it }) => !curIds.has(it.id) && !cur.sections.some((s) => s.items.some((x) => x.id === it.id))) : [];
    cs.items.forEach((it, idx) => {
      for (const g of ghosts.filter((g) => g.idx === idx)) out.items.push(ghostItem(g.it, changes, cs.title));
      const was = bItemSec.get(it.id);
      if (!was) {
        out.items.push({ ...it, _diff: "added" });
        changes.push({ id: it.id, kind: "added", where: cs.title, what: it.title || "item" });
        return;
      }
      const b = was.it, a: RenderItem = { ...it };
      let changed = false;
      for (const f of TEXT_FIELDS) {
        const bf = b[f], cf = it[f];
        if ((bf || "") !== (cf || "")) {
          changed = true;
          a[f] = bf ? (cf ? marked(bf, cf) : ghost(bf)) : fresh(cf);
        }
      }
      const bd = bulletsDiff(b.bullets || [], it.bullets || []);
      if (bd.some((x) => x.op !== "=")) {
        changed = true;
        a.bullets = bd.map((x): Text => (x.op === "=" ? x.to : x.op === "~" ? marked(x.from, x.to) : x.op === "+" ? fresh(x.to) : ghost(x.from)));
      }
      if (changed) {
        a._diff = "changed";
        changes.push({ id: it.id, kind: "changed", where: cs.title, what: it.title || "item" });
      } else if (was.sec !== cs.id) {
        a._diff = "moved";
        changes.push({ id: it.id, kind: "moved", where: cs.title, what: it.title || "item" });
      }
      out.items.push(a);
    });
    for (const g of ghosts.filter((g) => g.idx >= cs.items.length)) out.items.push(ghostItem(g.it, changes, cs.title));
    annotated.sections.push(out);
  });
  // whole sections that were removed: ghosts after the section that preceded them
  (base.sections || []).forEach((bs, bi) => {
    if (cSecIds.has(bs.id)) return;
    changes.push({ id: bs.id, kind: "removed", where: bs.title, what: "section" });
    const ghostSec: RenderSection = { ...bs, _diff: "removed", title: ghost(bs.title), items: bs.items.map((it) => ({ ...ghostFields(it), _diff: "removed" })) };
    const before = (base.sections || []).slice(0, bi).reverse().find((s) => cSecIds.has(s.id));
    const at = before ? annotated.sections.findIndex((s) => s.id === before.id) + 1 : 0;
    annotated.sections.splice(at, 0, ghostSec);
  });

  // section order changes (same sections, different order)
  const bOrder = (base.sections || []).map((s) => s.id).filter((id) => cSecIds.has(id));
  const cOrder = (cur.sections || []).map((s) => s.id).filter((id) => bSecs.has(id));
  if (bOrder.join() !== cOrder.join()) changes.push({ id: cOrder[0], kind: "moved", where: "Sections", what: "section order" });

  if ((base.theme || "") !== (cur.theme || "") || (base.font || "") !== (cur.font || "") || JSON.stringify(base.options || {}) !== JSON.stringify(cur.options || {})) {
    changes.push({ id: "profile", kind: "style", where: "Look", what: "theme, font or style" });
  }
  return { changes, count: changes.length, annotated };
}

function ghostFields(it: Item): RenderItem {
  const g: RenderItem = { ...it };
  for (const f of TEXT_FIELDS) { const v = it[f]; if (v) g[f] = ghost(v); }
  g.bullets = (it.bullets || []).map(ghost);
  return g;
}
function ghostItem(it: Item, changes: Change[], where: string): RenderItem {
  changes.push({ id: it.id, kind: "removed", where, what: it.title || "item" });
  return { ...ghostFields(it), _diff: "removed" };
}
