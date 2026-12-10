// macOS helpers: native folder picker and "Show in Finder".
import { execFile } from "node:child_process";

const osa = (script) =>
  new Promise((resolve, reject) =>
    execFile("osascript", ["-e", script], { timeout: 10 * 60_000 }, (err, out, stderr) =>
      err ? reject(Object.assign(new Error(stderr || err.message), { cancelled: /-128/.test(stderr || "") })) : resolve(out.trim()),
    ),
  );

/** Opens the macOS "choose folder" dialog. Resolves to a path, or null if cancelled. */
export async function chooseFolder(prompt = "Choose the folder where cvder keeps your CVs") {
  if (process.platform !== "darwin") throw new Error("The folder picker only works on macOS. Type the path instead.");
  try {
    return await osa(`tell application "System Events"\nactivate\nset f to choose folder with prompt ${JSON.stringify(prompt)}\nend tell\nPOSIX path of f`);
  } catch (e) {
    if (e.cancelled) return null;
    throw e;
  }
}

export function reveal(file) {
  if (process.platform !== "darwin") return Promise.resolve();
  return new Promise((resolve) => execFile("open", ["-R", file], () => resolve()));
}
