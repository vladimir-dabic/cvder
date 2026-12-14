// Saves the CV as a PDF into <workspace>/exports/ with headless Chrome (same renderer as the preview).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as S from "./store.js";
import { renderCv } from "./render.js";
import { dataDir } from "./workspace.js";
import { findBrowser, printToPdf } from "./chrome.js";

const safe = (s) => String(s || "").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();

export async function exportPdf({ variant } = {}) {
  const browser = findBrowser();
  if (!browser) throw new Error("No Chrome/Chromium/Edge/Brave found for PDF export. Use the print dialog instead.");
  const cv = S.load();
  const resolved = S.resolve(cv, variant);
  const label = variant ? S.findVariant(cv, variant).name : "Master";
  const date = new Date().toISOString().slice(0, 10);
  const dir = path.join(dataDir(), "exports");
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `${date} ${safe(resolved.profile.name) || "CV"} – ${safe(label)}.pdf`);
  for (let n = 2; fs.existsSync(file); n++) file = file.replace(/( \(\d+\))?\.pdf$/, ` (${n}).pdf`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cvder-pdf-"));
  const html = path.join(tmp, "cv.html");
  fs.writeFileSync(html, renderCv(resolved, { paged: "inline" }));
  // Wait for Paged.js to lay out the pages, then print: the PDF has exactly the pages the preview shows.
  let pages;
  try {
    ({ pages } = await printToPdf(`file://${html}`, file));
  } catch (e) {
    throw new Error("PDF export failed: " + e.message);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  if (!fs.existsSync(file)) throw new Error("PDF export failed: no file was written.");
  return { file, name: path.basename(file), pages };
}
