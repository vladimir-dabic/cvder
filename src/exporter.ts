// Saves the CV as a PDF into <workspace>/exports/ with headless Chrome (same renderer as the preview).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as S from "./store.ts";
import { renderCv } from "./render.ts";
import { dataDir } from "./workspace.ts";
import { findBrowser, printToPdf } from "./chrome.ts";
import { recordExport, compareNow } from "./compare.ts";

const safe = (s: unknown) => String(s || "").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();

export async function exportPdf({ variant, compare }: { variant?: string; compare?: string } = {}): Promise<{ file: string; name: string; pages: number }> {
  const browser = findBrowser();
  if (!browser) throw new Error("No Chrome/Chromium/Edge/Brave found for PDF export. Use the print dialog instead.");
  const cv = S.load();
  // A compare PDF (with change marks) is for you; it isn't recorded as a sent export.
  const diff = compare ? compareNow(compare, variant) : null;
  const resolved = diff ? diff.annotated : S.resolve(cv, variant);
  const label = (variant ? S.findVariant(cv, variant).name : "Master") + (diff ? " (changes)" : "");
  const date = new Date().toISOString().slice(0, 10);
  const dir = path.join(dataDir(), "exports");
  fs.mkdirSync(dir, { recursive: true });
  const custom = safe((variant ? S.findVariant(cv, variant) : cv).fileName);
  let file = path.join(dir, `${custom && !diff ? custom : `${date} ${safe(typeof resolved.profile.name === "string" ? resolved.profile.name : cv.profile.name) || "CV"} – ${safe(label)}`}.pdf`);
  // A document with its own file name is "your file": exporting again updates it. Default names never overwrite.
  if (!(custom && !diff)) for (let n = 2; fs.existsSync(file); n++) file = file.replace(/( \(\d+\))?\.pdf$/, ` (${n}).pdf`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cvder-pdf-"));
  const html = path.join(tmp, "cv.html");
  fs.writeFileSync(html, renderCv(resolved, { paged: "inline", diff: !!diff }));
  // Wait for Paged.js to lay out the pages, then print: the PDF has exactly the pages the preview shows.
  let pages = 0;
  try {
    ({ pages } = await printToPdf(`file://${html}`, file));
  } catch (e) {
    throw new Error("PDF export failed: " + (e as Error).message);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  if (!fs.existsSync(file)) throw new Error("PDF export failed: no file was written.");
  const name = path.basename(file);
  if (!diff) recordExport({ name, variant, pages });
  return { file, name, pages };
}
