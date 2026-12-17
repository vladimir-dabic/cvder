// Opens a terminal with a Claude Code session in this project that listens to the in-app chat.
// iTerm first (a new "cvder" tab if it's already open, otherwise a new window); Terminal.app as a fallback.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { status } from "./chatbus.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TITLE = "cvder";
const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const appleQuote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

// `-n cvder` names the Claude session, which also sets the tab/window title.
const command = `cd ${shellQuote(root)} && claude -n ${TITLE} ${shellQuote("/cv-listen")}`;

function hasITerm() {
  return ["/Applications/iTerm.app", path.join(os.homedir(), "Applications/iTerm.app")].some((p) => fs.existsSync(p));
}

const itermScript = `
set wasRunning to application id "com.googlecode.iterm2" is running
tell application id "com.googlecode.iterm2"
  activate
  if not wasRunning then delay 0.6
  if (count of windows) = 0 then
    set w to (create window with default profile)
  else if wasRunning then
    set w to current window
    tell w to create tab with default profile
  else
    set w to current window
  end if
  tell current session of current tab of w
    set name to ${appleQuote(TITLE)}
    write text ${appleQuote(command)}
  end tell
end tell`;

const terminalScript = `
tell application "Terminal"
  activate
  set t to do script ${appleQuote(command)}
  set custom title of t to ${appleQuote(TITLE)}
end tell`;

const run = (script: string) =>
  new Promise<void>((resolve, reject) => execFile("osascript", ["-e", script], (err, _out, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve())));

export async function openTerminal() {
  if (process.platform !== "darwin") {
    throw new Error(`Opening a terminal only works on macOS. Run it by hand: ${command}`);
  }
  if (status().connected) return { ok: true, already: true };
  if (hasITerm()) {
    try {
      await run(itermScript);
      return { ok: true, app: "iTerm" };
    } catch {
      // fall through to Terminal.app
    }
  }
  try {
    await run(terminalScript);
    return { ok: true, app: "Terminal" };
  } catch (e) {
    throw new Error("Terminal did not open: " + (e as Error).message);
  }
}
