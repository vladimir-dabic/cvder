#!/usr/bin/env node
// Screenshots the CV in every theme (or the given ones) with headless Chrome, so a human or Claude can look at the layout.
//   npm run shots -- [theme...] [--font=syne] [--variant=v_x] [--out=dir]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderCv } from "../src/render.ts";
import * as S from "../src/store.ts";
import { screenshot } from "../src/chrome.ts";

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const themes = args.filter((a) => !a.startsWith("--"));
const out = path.resolve(opt("out") || path.join(os.tmpdir(), "cvder-shots"));
fs.mkdirSync(out, { recursive: true });

const cv = S.resolve(S.load(), opt("variant"));
for (const theme of themes.length ? themes : S.THEMES) {
  const html = path.join(out, `${theme}.html`);
  fs.writeFileSync(html, renderCv({ ...cv, theme, font: opt("font") || cv.font }, { paged: "inline" }));
  const png = html.replace(/\.html$/, ".png");
  await screenshot(`file://${html}`, png);
  console.log(png);
}
