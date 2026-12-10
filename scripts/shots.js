#!/usr/bin/env node
// Screenshots the CV in every theme (or the given ones) with headless Chrome, so a human or Claude can look at the layout.
//   node scripts/shots.js [theme...] [--font=syne] [--variant=v_x] [--out=dir]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { renderCv } from "../src/render.js";
import * as S from "../src/store.js";

const args = process.argv.slice(2);
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const themes = args.filter((a) => !a.startsWith("--"));
const out = path.resolve(opt("out") || path.join(os.tmpdir(), "cvder-shots"));
const chrome = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
fs.mkdirSync(out, { recursive: true });

const cv = S.resolve(S.load(), opt("variant"));
for (const theme of themes.length ? themes : S.THEMES) {
  const html = path.join(out, `${theme}.html`);
  fs.writeFileSync(html, renderCv({ ...cv, theme, font: opt("font") || cv.font }));
  const png = html.replace(/\.html$/, ".png");
  execFileSync(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=840,1160", "--virtual-time-budget=4000", `--screenshot=${png}`, `file://${html}`], { stdio: "ignore" });
  console.log(png);
}
