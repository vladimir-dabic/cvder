// Terms: roles and skills with aliases and categories, for autocomplete, consistent spelling and job-ad matching.
// Built-in list in data/terms.json; your additions in the working folder's terms.json (same shape).
import fs from "node:fs";
import path from "node:path";
import { dataDir, root } from "./workspace.js";

const BUILTIN = path.join(root, "data", "terms.json");
const userFile = () => path.join(dataDir(), "terms.json");
const read = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, "utf8"));
  } catch {
    return {};
  }
};

export function terms() {
  const base = read(BUILTIN), user = read(userFile());
  const skills = new Map();
  for (const s of [...(base.skills || []), ...(user.skills || [])]) {
    const prev = skills.get(s.name.toLowerCase());
    skills.set(s.name.toLowerCase(), prev ? { ...prev, ...s, aliases: [...new Set([...(prev.aliases || []), ...(s.aliases || [])])] } : { ...s });
  }
  const roles = [...new Set([...(base.roles || []), ...(user.roles || [])])];
  return { roles, skills: [...skills.values()] };
}

export function addTerm({ kind = "skill", name, aliases = [], category = "Other" }) {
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

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matchers() {
  const out = [];
  for (const s of terms().skills) {
    const loose = [s.name, ...(s.aliases || [])];
    const strict = s.strict ? loose : s.strictAliases || [];
    const pats = [];
    if (!s.strict) pats.push(new RegExp(`(?<![\\w+#.])(?:${loose.map(esc).join("|")})(?![\\w+#])`, "i"));
    if (strict.length) pats.push(new RegExp(`(?<![\\w+#.\\-])(?:${strict.map(esc).join("|")})(?![\\w+#&\\-])`));
    out.push({ name: s.name, category: s.category, pats });
  }
  return out;
}

/** Canonical skill names mentioned in a text. */
export function extract(text) {
  const found = [];
  for (const m of matchers()) if (m.pats.some((p) => p.test(text))) found.push({ name: m.name, category: m.category });
  return found;
}

/** "nextjs" -> "Next.js"; unknown words come back as they were. */
export function normalize(token) {
  const t = token.trim();
  const low = t.toLowerCase();
  for (const s of terms().skills) {
    if (s.name.toLowerCase() === low) return s.name;
    if ((s.aliases || []).some((a) => a.toLowerCase() === low)) return s.name;
    if ((s.strictAliases || []).includes(t)) return s.name;
  }
  return t;
}

function cvText(cv) {
  const p = cv.profile || {};
  const parts = [p.title, p.summary, ...(p.links || [])];
  for (const s of cv.sections || []) for (const i of s.items) parts.push(i.title, i.org, i.text, ...(i.bullets || []));
  return parts.filter(Boolean).join("\n");
}

/** Which skills a job ad asks for, and which of them the (resolved) CV shows. */
export function matchJob(resolvedCv, jobAd) {
  const inAd = extract(jobAd || "");
  const inCv = new Set(extract(cvText(resolvedCv)).map((x) => x.name));
  const have = inAd.filter((x) => inCv.has(x.name)).map((x) => x.name);
  const missing = inAd.filter((x) => !inCv.has(x.name)).map((x) => x.name);
  return { total: inAd.length, have, missing, score: inAd.length ? Math.round((have.length / inAd.length) * 100) : null };
}
