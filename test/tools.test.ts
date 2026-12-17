import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RenderCv, ResolvedCv, Section, Variant } from "../src/types.ts";

type Version = { id: string; message: string; scope: string };

process.env.CVDER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cvder-"));
const { runTool } = await import("../src/tools.ts");
const S = await import("../src/store.ts");
const { renderCv } = await import("../src/render.ts");

test("master edits, variants, overrides, hide, move, history", () => {
  const cv = runTool("get_cv");
  assert.equal(cv.sections[0].id, "s_exp");

  runTool("update_item", { item: "i_job1", fields: { title: "Frontend Engineer" } });
  assert.equal(S.findItem(S.load(), "i_job1").item.title, "Frontend Engineer");

  const { id: v } = runTool("create_variant", { name: "Firma X", jobAd: "Tražimo React developera" });
  runTool("update_item", { item: "i_job2", fields: { bullets: ["Samo za X"] }, variant: v });
  runTool("set_hidden", { variant: v, ids: ["s_edu"], hidden: true });
  runTool("update_profile", { fields: { title: "React Developer" }, variant: v });

  const r = runTool("get_cv", { variant: v }).resolved;
  assert.deepEqual(r.sections.find((s: Section) => s.id === "s_exp").items[0].bullets, ["Samo za X"]);
  assert.ok(!r.sections.some((s: Section) => s.id === "s_edu"));
  assert.equal(r.profile.title, "React Developer");
  assert.equal(S.load().profile.title, "Frontend Developer", "master untouched");

  runTool("move", { id: "i_job1", index: 0 });
  assert.equal(S.load().sections[0].items[0].id, "i_job1");
  runTool("move", { id: "i_sk1", index: 0, section: "s_exp" });
  assert.equal(S.load().sections[0].items[0].id, "i_sk1");

  const versions = runTool("list_versions");
  assert.ok(versions.length >= 6);
  const beforeMove = versions.find((x: Version) => x.message === "Move i_sk1");
  runTool("restore_version", { version: beforeMove.id });
  assert.equal(S.load().sections[0].items[0].id, "i_job1");

  runTool("set_theme", { theme: "modern", variant: v });
  const html = renderCv(S.resolve(S.load(), v));
  assert.match(html, /theme-modern/);
  assert.match(html, /Samo za X/);
  assert.throws(() => runTool("update_item", { item: "nope", fields: {} }), /not found/);
  assert.throws(() => runTool("add_item", {}), /Missing/);
});

test("import_cv replace + append, guides", async () => {
  const { runTool } = await import("../src/tools.ts");
  const S = await import("../src/store.ts");
  runTool("import_cv", {
    profile: { name: "Ana Test", title: "Designer" },
    sections: [{ type: "experience", title: "Work", items: [{ title: "Designer", org: "X", from: "2020", to: "present", bullets: ["Did things."] }] }],
  });
  let cv = S.load();
  assert.equal(cv.profile.name, "Ana Test");
  assert.equal(cv.sections.length, 1);
  assert.ok((cv.variants || []).every((v: Variant) => Object.keys(v.overrides || {}).every((id) => id === "profile" || cv.sections.some((s) => s.id === id || s.items.some((i) => i.id === id)))));
  runTool("import_cv", { mode: "append", profile: { name: "Other", email: "a@b.c" }, sections: [{ type: "skills", title: "Skills", items: [{ title: "Design", text: "Figma" }] }] });
  cv = S.load();
  assert.equal(cv.profile.name, "Ana Test", "append keeps existing fields");
  assert.equal(cv.profile.email, "a@b.c", "append fills empty fields");
  assert.equal(cv.sections.length, 2);

  const guides = runTool("list_guides");
  assert.ok(guides.some((g: { name: string }) => g.name === "import"));
  assert.match(runTool("get_guide", { name: "tailor" }), /variant/);
  assert.throws(() => runTool("get_guide", { name: "../x" }), /Bad guide/);
});

test("style options, saved themes", async () => {
  const { runTool } = await import("../src/tools.ts");
  const S = await import("../src/store.ts");
  const { renderCv } = await import("../src/render.ts");
  runTool("set_theme", { theme: "modern" });
  runTool("set_style", { options: { header: "center", accent: "#0F766E", bullets: "bogus" } });
  let cv = S.load();
  assert.deepEqual(cv.options, { header: "center", accent: "#0f766e" }, "invalid values dropped, color normalised");
  let html = renderCv(S.resolve(cv));
  assert.match(html, /data-header="center"/);
  assert.match(html, /--accent: #0f766e/);
  runTool("set_style", { options: { header: "theme" } });
  assert.deepEqual(S.load().options, { accent: "#0f766e" });

  const t = runTool("save_theme", { name: "Mine" });
  assert.equal(t.base, "modern");
  assert.equal(S.load().theme, t.id);
  runTool("set_theme", { theme: "classic" });
  runTool("set_style", { reset: true });
  runTool("set_theme", { theme: t.id });
  cv = S.load();
  assert.deepEqual(cv.options, { accent: "#0f766e" }, "saved theme brings its options back");
  assert.match(renderCv(S.resolve(cv)), /theme-modern/);
  runTool("delete_theme", { theme: t.id });
  assert.equal(S.load().theme, "modern");
  assert.throws(() => runTool("set_theme", { theme: "nope" }), /Unknown theme/);
});

test("sliders: size, spacing and margins", async () => {
  const { runTool } = await import("../src/tools.ts");
  const S = await import("../src/store.ts");
  const { renderCv } = await import("../src/render.ts");
  runTool("set_theme", { theme: "modern" });
  const r = runTool("set_style", { reset: true, options: { size: "9.83", secGap: 99, itemGap: 4, marginY: 12, marginX: 14, leading: "x" } });
  assert.deepEqual(r.options, { size: 9.8, secGap: 40, itemGap: 4, marginY: 12, marginX: 14 }, "stepped, clamped, junk dropped");
  let html = renderCv(S.resolve(S.load()));
  assert.match(html, /--size: 9.8pt !important; --sec-gap: 40px !important; --item-gap: 4px !important/);
  assert.match(html, /@page \{ margin-top: 12mm; margin-bottom: 12mm; margin-right: 14mm; margin-left: 14mm; \}/);
  assert.doesNotMatch(html, /data-size=/);
  runTool("set_theme", { theme: "sidebar" });
  html = renderCv(S.resolve(S.load()));
  assert.doesNotMatch(html, /margin-left: 14mm/, "two-column theme keeps its side column margin");
  runTool("set_style", { options: { secGap: "theme" } });
  assert.equal(S.load().options?.secGap, undefined);
  runTool("set_style", { reset: true });
  runTool("set_theme", { theme: "modern" });
});

test("text colors, palettes and print contrast", async () => {
  const { runTool } = await import("../src/tools.ts");
  const S = await import("../src/store.ts");
  const { renderCv } = await import("../src/render.ts");
  for (const id of S.THEMES) assert.ok(S.PALETTES[id]?.accent.length >= 3, `palette for ${id}`);
  let r = runTool("set_style", { reset: true, options: { ink: "#1F2937", muted: "#6b7280" } });
  assert.deepEqual(r.options, { ink: "#1f2937", muted: "#6b7280" });
  assert.equal(r.warnings, undefined, "dark colors pass");
  const html = renderCv(S.resolve(S.load()));
  assert.match(html, /--ink: #1f2937; --muted: #6b7280/);
  assert.doesNotMatch(html, /data-ink=/, "colors are CSS variables, not attributes");
  r = runTool("set_style", { options: { muted: "#cccccc", accent: "#ffd166" } });
  assert.equal(r.warnings.length, 2, "light colors are flagged");
  assert.match(r.warnings.join(" "), /Secondary text #cccccc is too light/);
  runTool("set_style", { reset: true });
});

test("terms: extract, normalize, match_job", async () => {
  const T = await import("../src/terms.ts");
  const { runTool } = await import("../src/tools.ts");
  const names = T.extract("React, Next.js, TypeScript and REST APIs; k8s. Let us go and rest.").map((x) => x.name);
  for (const n of ["React", "Next.js", "TypeScript", "REST", "Kubernetes"]) assert.ok(names.includes(n), n);
  assert.ok(!names.includes("Go"), "lowercase 'go' is not Go");
  assert.equal(T.normalize("nextjs"), "Next.js");
  assert.equal(T.normalize("unknownthing"), "unknownthing");
  const m = runTool("match_job", { jobAd: "We need Figma and Kubernetes" });
  assert.equal(m.total, 2);
  assert.ok(m.missing.includes("Kubernetes"));
  runTool("add_term", { name: "Zod", aliases: ["zod.js"], category: "Frontend" });
  assert.equal(T.normalize("zod.js"), "Zod");
});

test("diff: blocks, words, ghosts; compare sources; render marks", async () => {
  const { diffCv, wordDiff, TRUSTED } = await import("../src/diff.ts");
  const { renderCv } = await import("../src/render.ts");
  const { runTool } = await import("../src/tools.ts");
  const S = await import("../src/store.ts");
  assert.deepEqual(wordDiff("a b", "a c b").filter(([o]) => o !== "="), [["+", "c "]]);

  const base: ResolvedCv = {
    theme: "classic",
    font: "theme",
    options: {},
    profile: { name: "Ana", title: "Dev", summary: "Builds apps." },
    sections: [
      { id: "s1", type: "experience", title: "Work", items: [
        { id: "i1", title: "Dev", org: "X", bullets: ["Built a dashboard.", "Old bullet."] },
        { id: "i2", title: "Intern", org: "Y", bullets: [] },
      ] },
    ],
  };
  const cur = structuredClone(base);
  cur.profile.title = "Senior Dev";
  cur.sections[0].items[0].bullets = ["Built a trading dashboard.", "New bullet."];
  cur.sections[0].items.splice(1, 1); // i2 removed
  cur.sections[0].items.push({ id: "i3", title: "Lead", org: "Z", bullets: [] });
  cur.sections.push({ id: "s2", type: "skills", title: "Skills", items: [] });
  const d = diffCv(base, cur);
  const kinds = d.changes.map((c) => `${c.kind}:${c.id}`);
  for (const k of ["changed:profile", "changed:i1", "removed:i2", "added:i3", "added:s2"]) assert.ok(kinds.includes(k), k);
  assert.ok(TRUSTED.has(d.annotated.profile.title as object));
  const html = renderCv(d.annotated, { diff: true });
  assert.match(html, /<ins>trading <\/ins>/);
  assert.match(html, /diff-removed/);
  // untrusted look-alike objects never render as HTML
  const evil = renderCv({ ...cur, profile: { ...cur.profile, name: { __html: "<script>x</script>" } } } as RenderCv);
  assert.doesNotMatch(evil, /<script>x<\/script>/);

  // compare with a History point
  runTool("update_profile", { fields: { title: "Before compare" } });
  runTool("update_profile", { fields: { title: "After compare" } });
  const v = runTool("list_versions")[0];
  const c = runTool("compare_cv", { compare: "v:" + v.id });
  assert.ok(c.changes.some((x: { id: string }) => x.id === "profile"));
  assert.ok(Array.isArray(runTool("list_exports")));
  void S;
});

test("documents, file names, history scope", async () => {
  const { runTool, documents } = await import("../src/tools.ts");
  const { id } = runTool("create_variant", { name: "Acme", fileName: "Ana_CV_Acme" });
  runTool("update_profile", { fields: { title: "For Acme" }, variant: id });
  runTool("update_profile", { fields: { title: "Master title" } });
  const vs = runTool("list_versions");
  assert.equal(vs.find((v: Version) => v.message === `Profile: title (variant ${id})`).scope, id);
  assert.equal(vs.find((v: Version) => v.message === "Profile: title").scope, "master");
  assert.ok(vs.some((v: Version) => v.message.startsWith("Create variant") && v.scope === id));
  const d = documents().find((x) => x.id === id)!;
  assert.equal(d.fileName, "Ana_CV_Acme");
  assert.ok(d.changed);
  runTool("set_file_name", { fileName: "Ana_CV" });
  assert.equal(documents()[0].fileName, "Ana_CV");
});

test("history: no-op saves skipped, bursts merged", async () => {
  const { runTool } = await import("../src/tools.ts");
  const n0 = runTool("list_versions", { limit: 300 }).length;
  const cur = (await import("../src/store.ts")).load().profile.name;
  runTool("update_profile", { fields: { name: cur } }); // no change
  assert.equal(runTool("list_versions", { limit: 300 }).length, n0, "no-op adds nothing");
  for (const t of ["classic", "modern", "compact", "editorial"]) runTool("set_theme", { theme: t });
  const vs = runTool("list_versions", { limit: 300 });
  assert.ok(vs.length <= n0 + 1, "theme burst is one entry");
  assert.match(vs[0].message, /^Theme/);
});

test("checkpoints: save, status, compare, restore, auto before import", async () => {
  const { runTool } = await import("../src/tools.ts");
  const CP = await import("../src/checkpoints.ts");
  const S = await import("../src/store.ts");
  const cp = runTool("save_checkpoint", { name: "Sent to Acme" });
  assert.equal(CP.status().changes, 0);
  assert.equal(CP.status().identical, true);
  runTool("update_profile", { fields: { summary: "Changed after checkpoint." } });
  assert.ok((CP.status().changes ?? 0) >= 1);
  const c = runTool("compare_cv", { compare: "c:" + cp.id });
  assert.ok(c.changes.some((x: { id: string }) => x.id === "profile"));
  runTool("restore_checkpoint", { checkpoint: cp.id });
  assert.equal(CP.status().identical, true);
  assert.notEqual(S.load().profile.summary, "Changed after checkpoint.");
  runTool("import_cv", { mode: "append", sections: [{ type: "text", title: "Languages", items: [{ text: "English" }] }] });
  assert.equal(runTool("list_checkpoints")[0].name, "Before import");
});
