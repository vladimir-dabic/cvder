// The workspace: the folder where your CV data lives (cv.json, history/, guides/, exports/, chat.json).
// Chosen in the app; remembered in ~/.config/cvder/config.json, so the server and the MCP server agree.
// CVDER_DATA_DIR overrides it (tests). Until a folder is chosen, the repo's data/ folder is used.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LEGACY_DIR = path.join(root, "data");
export const DEFAULT_DIR = path.join(os.homedir(), "Documents", "cvder");
const CONFIG = path.join(os.homedir(), ".config", "cvder", "config.json");
const ITEMS = ["cv.json", "history", "guides", "chat.json", "themes.json", "terms.json", "checkpoints"];

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG, "utf8"));
  } catch {
    return {};
  }
}

/** The folder in use right now. */
export function dataDir() {
  return process.env.CVDER_DATA_DIR || readConfig().workspace || LEGACY_DIR;
}

export function info() {
  const dir = dataDir();
  return { dir, chosen: !!(process.env.CVDER_DATA_DIR || readConfig().workspace), defaultDir: DEFAULT_DIR, exports: path.join(dir, "exports") };
}

/**
 * Switch to a folder. If it has no CV yet, copy the current data into it (the old copy stays where it was).
 * If it already has a cv.json, open it as it is.
 */
export function setWorkspace(dir: string) {
  dir = path.resolve(dir.replace(/^~(?=$|\/)/, os.homedir()));
  const from = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  let copied = false;
  if (!fs.existsSync(path.join(dir, "cv.json")) && path.resolve(from) !== dir) {
    for (const item of ITEMS) {
      const src = path.join(from, item);
      if (fs.existsSync(src)) fs.cpSync(src, path.join(dir, item), { recursive: true });
    }
    copied = true;
  }
  fs.mkdirSync(path.join(dir, "exports"), { recursive: true });
  fs.mkdirSync(path.dirname(CONFIG), { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ ...readConfig(), workspace: dir }, null, 2));
  return { dir, copied, from };
}
