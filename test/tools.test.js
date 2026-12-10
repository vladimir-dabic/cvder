import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.CVDER_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "cvder-"));
const { runTool } = await import("../src/tools.js");
const S = await import("../src/store.js");
const { renderCv } = await import("../src/render.js");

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
  assert.deepEqual(r.sections.find((s) => s.id === "s_exp").items[0].bullets, ["Samo za X"]);
  assert.ok(!r.sections.some((s) => s.id === "s_edu"));
  assert.equal(r.profile.title, "React Developer");
  assert.equal(S.load().profile.title, "Frontend Developer", "master untouched");

  runTool("move", { id: "i_job1", index: 0 });
  assert.equal(S.load().sections[0].items[0].id, "i_job1");
  runTool("move", { id: "i_sk1", index: 0, section: "s_exp" });
  assert.equal(S.load().sections[0].items[0].id, "i_sk1");

  const versions = runTool("list_versions");
  assert.ok(versions.length >= 6);
  const beforeMove = versions.find((x) => x.message === "Move i_sk1");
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
  const { runTool } = await import("../src/tools.js");
  const S = await import("../src/store.js");
  runTool("import_cv", {
    profile: { name: "Ana Test", title: "Designer" },
    sections: [{ type: "experience", title: "Work", items: [{ title: "Designer", org: "X", from: "2020", to: "present", bullets: ["Did things."] }] }],
  });
  let cv = S.load();
  assert.equal(cv.profile.name, "Ana Test");
  assert.equal(cv.sections.length, 1);
  assert.ok(cv.variants.every((v) => Object.keys(v.overrides).every((id) => id === "profile" || cv.sections.some((s) => s.id === id || s.items.some((i) => i.id === id)))));
  runTool("import_cv", { mode: "append", profile: { name: "Other", email: "a@b.c" }, sections: [{ type: "skills", title: "Skills", items: [{ title: "Design", text: "Figma" }] }] });
  cv = S.load();
  assert.equal(cv.profile.name, "Ana Test", "append keeps existing fields");
  assert.equal(cv.profile.email, "a@b.c", "append fills empty fields");
  assert.equal(cv.sections.length, 2);

  const guides = runTool("list_guides");
  assert.ok(guides.some((g) => g.name === "import"));
  assert.match(runTool("get_guide", { name: "tailor" }), /variant/);
  assert.throws(() => runTool("get_guide", { name: "../x" }), /Bad guide/);
});
