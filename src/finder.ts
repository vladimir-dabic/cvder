// macOS helpers: native folder picker and "Show in Finder".
import { execFile } from "node:child_process";

const osa = (script: string) =>
  new Promise<string>((resolve, reject) =>
    execFile("osascript", ["-e", script], { timeout: 10 * 60_000 }, (err, out, stderr) =>
      err ? reject(Object.assign(new Error(stderr || err.message), { cancelled: /-128/.test(stderr || "") })) : resolve(out.trim()),
    ),
  );

/** Opens the macOS "choose folder" dialog. Resolves to a path, or null if cancelled. */
export async function chooseFolder(prompt = "Choose the folder where cvder keeps your CVs"): Promise<string | null> {
  if (process.platform !== "darwin") throw new Error("The folder picker only works on macOS. Type the path instead.");
  try {
    return await osa(`tell application "System Events"\nactivate\nset f to choose folder with prompt ${JSON.stringify(prompt)}\nend tell\nPOSIX path of f`);
  } catch (e) {
    if ((e as { cancelled?: boolean }).cancelled) return null;
    throw e;
  }
}

export function reveal(file: string): Promise<void> {
  if (process.platform !== "darwin") return Promise.resolve();
  return new Promise<void>((resolve) => execFile("open", ["-R", file], () => resolve()));
}
