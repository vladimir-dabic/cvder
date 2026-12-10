// Opens a Terminal window with a Claude Code session in this project that listens to the in-app chat.
import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { status } from "./chatbus.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shellQuote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
const appleQuote = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function openTerminal() {
  if (process.platform !== "darwin") {
    throw new Error(`Opening a terminal only works on macOS. Run it by hand: cd ${root} && claude "/cv-listen"`);
  }
  if (status().connected) return { ok: true, already: true };
  const command = `cd ${shellQuote(root)} && claude ${shellQuote("/cv-listen")}`;
  const script = `tell application "Terminal"\nactivate\ndo script ${appleQuote(command)}\nend tell`;
  return new Promise((resolve, reject) =>
    execFile("osascript", ["-e", script], (err) => (err ? reject(new Error("Terminal did not open: " + err.message)) : resolve({ ok: true }))),
  );
}
