// Saves the CV as a PDF into <workspace>/exports/ with headless Chrome (same renderer as the preview).
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as S from "./store.js";
import { renderCv } from "./render.js";
import { dataDir } from "./workspace.js";

const BROWSERS = [
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);

export const findBrowser = () => BROWSERS.find((p) => fs.existsSync(p));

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
  fs.writeFileSync(html, renderCv(resolved));
  await new Promise((resolve, reject) =>
    execFile(
      browser,
      ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=5000", `--print-to-pdf=${file}`, `file://${html}`],
      { timeout: 60_000 },
      (err) => (err && !fs.existsSync(file) ? reject(new Error("PDF export failed: " + err.message)) : resolve()),
    ),
  );
  fs.rmSync(tmp, { recursive: true, force: true });
  if (!fs.existsSync(file)) throw new Error("PDF export failed: no file was written.");
  return { file, name: path.basename(file) };
}
