// What to compare the current CV with, and the log of exported PDFs (each with the CV as it was then).
import fs from "node:fs";
import path from "node:path";
import * as S from "./store.ts";
import { dataDir } from "./workspace.ts";
import { diffCv } from "./diff.ts";
import { readCheckpoint } from "./checkpoints.ts";
import type { Cv, ResolvedCv } from "./types.ts";

export interface ExportEntry {
  id: string;
  name: string;
  variant: string | null;
  variantName: string;
  date: string;
  pages: number;
  file?: string;
}

const exportsDir = () => path.join(dataDir(), "exports");
const metaDir = () => path.join(exportsDir(), ".cvder");
const indexFile = () => path.join(metaDir(), "index.json");

export function listExports(): ExportEntry[] {
  try {
    return JSON.parse(fs.readFileSync(indexFile(), "utf8"))
      .filter((e: ExportEntry) => fs.existsSync(path.join(exportsDir(), e.name)))
      .map((e: ExportEntry) => ({ ...e, file: path.join(exportsDir(), e.name) }));
  } catch {
    return [];
  }
}

/** Remember an export: the PDF's name, which version it was, and the whole CV at that moment. */
export function recordExport({ name, variant, pages }: { name: string; variant?: string; pages: number }): string {
  fs.mkdirSync(metaDir(), { recursive: true });
  const cv = S.load();
  const id = "x" + Date.now().toString(36);
  fs.writeFileSync(path.join(metaDir(), id + ".json"), JSON.stringify(cv));
  let list: ExportEntry[] = [];
  try { list = JSON.parse(fs.readFileSync(indexFile(), "utf8")); } catch {}
  list.unshift({ id, name, variant: variant || null, variantName: variant ? S.findVariant(cv, variant).name : "Master", date: new Date().toISOString(), pages });
  fs.writeFileSync(indexFile(), JSON.stringify(list, null, 1));
  return id;
}

function exportSnapshot(id: string): { entry: ExportEntry; cv: Cv } {
  if (!/^x[0-9a-z]+$/.test(id)) throw new Error("Bad export id");
  const entry = listExports().find((e) => e.id === id);
  if (!entry) throw new Error(`Export "${id}" not found`);
  return { entry, cv: JSON.parse(fs.readFileSync(path.join(metaDir(), id + ".json"), "utf8")) };
}

const resolveIn = (cv: Cv, variant?: string | null) => S.resolve(cv, variant && (cv.variants || []).some((v) => v.id === variant) ? variant : undefined);

/**
 * The "before" side of a comparison. compare: "master" (variant vs master CV), "v:<historyId>" (a point in
 * History), "x:<exportId>" (an exported PDF), "c:<checkpointId>" (a saved checkpoint). Returns { base, label }.
 */
export function baseFor(compare: string, variant?: string): { base: ResolvedCv; label: string } {
  const cv = S.load();
  if (compare === "master") return { base: S.resolve(cv), label: "Master CV" };
  if (compare?.startsWith("v:")) {
    const { cv: snap, message } = S.readVersion(compare.slice(2));
    return { base: resolveIn(snap, variant), label: `Before: ${message}` };
  }
  if (compare?.startsWith("c:")) {
    const cp = readCheckpoint(compare.slice(2));
    return { base: resolveIn(cp.cv, variant), label: `Checkpoint “${cp.name}”` };
  }
  if (compare?.startsWith("x:")) {
    const { entry, cv: snap } = exportSnapshot(compare.slice(2));
    return { base: resolveIn(snap, entry.variant || variant), label: `PDF: ${entry.name}` };
  }
  throw new Error(`Unknown comparison "${compare}"`);
}

export function compareNow(compare: string, variant?: string) {
  const { base, label } = baseFor(compare, variant);
  const cur = S.resolve(S.load(), variant);
  return { label, ...diffCv(base, cur) };
}
