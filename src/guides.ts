// AI guides: the rules Claude follows when writing, tailoring, reviewing or importing a CV.
// Defaults live in guides/ (in git); your edits from the app are saved in data/guides/ and win.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { dataDir, root } from "./workspace.ts";

const DEFAULTS = path.join(root, "guides");
const NAME = /^[a-z0-9-]+$/;
const userDir = () => path.join(dataDir(), "guides");

function check(name: string): void {
  if (!NAME.test(name || "")) throw new Error(`Bad guide name "${name}"`);
}

export function listGuides() {
  const USER = userDir();
  const names = new Set<string>();
  for (const dir of [DEFAULTS, USER]) {
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".md")) names.add(f.slice(0, -3));
  }
  return [...names].sort().map((name) => {
    const text = getGuide(name);
    const title = (text.match(/^#\s+(.+)$/m) || [])[1] || name;
    const when = (text.match(/^Use when:\s*(.+)$/im) || [])[1] || "";
    return { name, title, when, edited: fs.existsSync(path.join(userDir(), name + ".md")), hasDefault: fs.existsSync(path.join(DEFAULTS, name + ".md")) };
  });
}

export function getGuide(name: string): string {
  check(name);
  for (const dir of [userDir(), DEFAULTS]) {
    const f = path.join(dir, name + ".md");
    if (fs.existsSync(f)) return fs.readFileSync(f, "utf8");
  }
  throw new Error(`Guide "${name}" not found`);
}

export function saveGuide(name: string, text: string): { ok: true } {
  check(name);
  fs.mkdirSync(userDir(), { recursive: true });
  fs.writeFileSync(path.join(userDir(), name + ".md"), String(text));
  return { ok: true };
}

/** Drop your edits (back to the default), or delete a guide you created. */
export function resetGuide(name: string): { ok: true } {
  check(name);
  const f = path.join(userDir(), name + ".md");
  if (fs.existsSync(f)) fs.unlinkSync(f);
  return { ok: true };
}
