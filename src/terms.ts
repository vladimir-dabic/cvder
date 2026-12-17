// Terms: roles and skills with aliases and categories, for autocomplete, consistent spelling and job-ad matching.
// Built-in list in data/terms.json; your additions in the working folder's terms.json (same shape).
import fs from "node:fs";
import path from "node:path";
import { dataDir, root } from "./workspace.ts";
import type { ResolvedCv } from "./types.ts";

export interface Skill {
  name: string;
  category?: string;
  aliases?: string[];
  /** Match case-sensitively and only as a whole token (short or common words, e.g. "Go"). */
  strict?: boolean;
  strictAliases?: string[];
}
interface TermsFile {
  roles?: string[];
  skills?: Skill[];
}

const BUILTIN = path.join(root, "data", "terms.json");
const userFile = () => path.join(dataDir(), "terms.json");
const read = (f: string): TermsFile => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return {};
  }
};

export function terms(): { roles: string[]; skills: Skill[] } {
  const base = read(BUILTIN), user = read(userFile());
  const skills = new Map<string, Skill>();
  for (const s of [...(base.skills || []), ...(user.skills || [])]) {
    const prev = skills.get(s.name.toLowerCase());
    skills.set(s.name.toLowerCase(), prev ? { ...prev, ...s, aliases: [...new Set([...(prev.aliases || []), ...(s.aliases || [])])] } : { ...s });
  }
  const roles = [...new Set([...(base.roles || []), ...(user.roles || [])])];
  return { roles, skills: [...skills.values()] };
}

export function addTerm({ kind = "skill", name, aliases = [], category = "Other" }: { kind?: string; name?: string; aliases?: string[]; category?: string }) {
  if (!name?.trim()) throw new Error("Name is required");
  const user = read(userFile());
  if (kind === "role") {
    user.roles = [...new Set([...(user.roles || []), name.trim()])];
  } else {
    user.skills = (user.skills || []).filter((s) => s.name.toLowerCase() !== name.trim().toLowerCase());
    user.skills.push({ name: name.trim(), category, ...(aliases.length ? { aliases } : {}) });
  }
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(userFile(), JSON.stringify(user, null, 1));
  return { ok: true };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matchers() {
  const out: { name: string; category?: string; pats: RegExp[] }[] = [];
  for (const s of terms().skills) {
    const loose = [s.name, ...(s.aliases || [])];
    const strict = s.strict ? loose : s.strictAliases || [];
    const pats: RegExp[] = [];
    if (!s.strict) pats.push(new RegExp(`(?<![\\w+#.])(?:${loose.map(esc).join("|")})(?![\\w+#])`, "i"));
    if (strict.length) pats.push(new RegExp(`(?<![\\w+#.\\-])(?:${strict.map(esc).join("|")})(?![\\w+#&\\-])`));
    out.push({ name: s.name, category: s.category, pats });
  }
  return out;
}

/** Canonical skill names mentioned in a text. */
export function extract(text: string): { name: string; category?: string }[] {
  const found: { name: string; category?: string }[] = [];
  for (const m of matchers()) if (m.pats.some((p) => p.test(text))) found.push({ name: m.name, category: m.category });
  return found;
}

/** "nextjs" -> "Next.js"; unknown words come back as they were. */
export function normalize(token: string): string {
  const t = token.trim();
  const low = t.toLowerCase();
  for (const s of terms().skills) {
    if (s.name.toLowerCase() === low) return s.name;
    if ((s.aliases || []).some((a) => a.toLowerCase() === low)) return s.name;
    if ((s.strictAliases || []).includes(t)) return s.name;
  }
  return t;
}

function cvText(cv: ResolvedCv): string {
  const p = cv.profile || {};
  const parts: (string | undefined)[] = [p.title, p.summary, ...(p.links || [])];
  for (const s of cv.sections || []) for (const i of s.items) parts.push(i.title, i.org, i.text, ...(i.bullets || []));
  return parts.filter(Boolean).join("\n");
}

/** Which skills a job ad asks for, and which of them the (resolved) CV shows. */
export function matchJob(resolvedCv: ResolvedCv, jobAd?: string) {
  const inAd = extract(jobAd || "");
  const inCv = new Set(extract(cvText(resolvedCv)).map((x) => x.name));
  const have = inAd.filter((x) => inCv.has(x.name)).map((x) => x.name);
  const missing = inAd.filter((x) => !inCv.has(x.name)).map((x) => x.name);
  return { total: inAd.length, have, missing, score: inAd.length ? Math.round((have.length / inAd.length) * 100) : null };
}
