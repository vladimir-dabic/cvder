// Checkpoints: named, kept points in the CV's life (Save / ⌘S, plus automatic ones before big steps such as an
// import). Unlike the autosave history (a safety net that gets pruned), checkpoints are never deleted automatically.
import fs from "node:fs";
import path from "node:path";
import * as S from "./store.js";
import { dataDir } from "./workspace.js";
import { diffCv } from "./diff.js";

const dir = () => path.join(dataDir(), "checkpoints");

export function listCheckpoints() {
  if (!fs.existsSync(dir())) return [];
  return fs
    .readdirSync(dir())
    .filter((f) => f.endsWith(".json"))
    .sort()
    .reverse()
    .map((f) => {
      const { id, name, at, kind } = JSON.parse(fs.readFileSync(path.join(dir(), f), "utf8"));
      return { id, name, at, kind };
    });
}

export function readCheckpoint(id) {
  if (!/^c[0-9a-z]+$/.test(id)) throw new Error("Bad checkpoint id");
  const f = path.join(dir(), id + ".json");
  if (!fs.existsSync(f)) throw new Error(`Checkpoint "${id}" not found`);
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

/** Save the whole CV (master + all versions) as it is now, under a name. */
export function saveCheckpoint({ name, kind = "manual" } = {}) {
  fs.mkdirSync(dir(), { recursive: true });
  const at = Date.now();
  const id = "c" + at.toString(36) + Math.random().toString(36).slice(2, 5);
  const label = (name || "").trim() || `Checkpoint ${new Date(at).toLocaleString("en-GB")}`;
  fs.writeFileSync(path.join(dir(), id + ".json"), JSON.stringify({ id, name: label, at, kind, cv: S.load() }));
  return { id, name: label, at, kind };
}

export function deleteCheckpoint(id) {
  readCheckpoint(id);
  fs.unlinkSync(path.join(dir(), id + ".json"));
  return { ok: true };
}

export function restoreCheckpoint(id) {
  const cp = readCheckpoint(id);
  S.mutate(`Restore checkpoint “${cp.name}”`, (cv) => {
    for (const k of Object.keys(cv)) delete cv[k];
    Object.assign(cv, structuredClone(cp.cv));
  });
  return { ok: true, name: cp.name };
}

/** For the indicator: the latest checkpoint and how many changes the current document has since then. */
export function status(variant) {
  const last = listCheckpoints()[0];
  if (!last) return { checkpoint: null, changes: null };
  const cp = readCheckpoint(last.id).cv;
  const inCp = variant && (cp.variants || []).some((v) => v.id === variant);
  const cur = S.load();
  const base = S.resolve(cp, inCp ? variant : undefined);
  const now = S.resolve(cur, variant);
  // A version that didn't exist at the checkpoint counts as one change (it's new).
  const changes = variant && !inCp ? 1 : diffCv(base, now).count;
  return { checkpoint: { id: last.id, name: last.name, at: last.at }, changes, identical: JSON.stringify(cp) === JSON.stringify(cur) };
}
