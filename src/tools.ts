// The CV tools: one list, used by the MCP server, the in-app chat and the editor UI.
import * as S from "./store.ts";
import * as G from "./guides.ts";
import { exportPdf } from "./exporter.ts";
import * as T from "./terms.ts";
import { compareNow, listExports } from "./compare.ts";
import * as CP from "./checkpoints.ts";
import type { Cv, CustomTheme, Item, Options, Overrides, Profile, Section, SectionType, Variant } from "./types.ts";

/** A tool: JSON-schema input (for MCP / the Claude API) and a handler. */
export interface Tool {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
  run: (input: any) => unknown;
}

const str = { type: "string" };
const itemFields = {
  type: "object",
  description:
    "Block fields. title = position/degree/skill group, org = company/school, location, from/to = dates as written (e.g. '2021', '03/2021', 'present'), bullets = list of achievements, text = free text (skills list, paragraph).",
  properties: {
    title: str,
    org: str,
    location: str,
    from: str,
    to: str,
    bullets: { type: "array", items: str },
    text: str,
  },
  additionalProperties: false,
};
const variantArg = {
  type: "string",
  description: "Optional variant id. When set, the change applies only to that job-specific variant (as an override); the master CV stays as it is.",
};

function setOverride(cv: Cv, variantId: string, key: string, fields: Overrides[string]): void {
  const v = S.findVariant(cv, variantId);
  v.overrides ||= {};
  v.overrides[key] = { ...(v.overrides[key] || {}), ...fields };
}

function move<T>(list: T[], index: number, to: number): number {
  const target = Math.max(0, Math.min(list.length - 1, to));
  const [x] = list.splice(index, 1);
  list.splice(target, 0, x);
  return target;
}

export const tools: Tool[] = [
  {
    name: "get_cv",
    description:
      "Read the CV. Without variant: the master CV with all sections, items, variants (and their job ads, hidden ids, overrides). With variant: the resolved CV as that variant shows it.",
    input_schema: { type: "object", properties: { variant: variantArg }, additionalProperties: false },
    run: ({ variant }: { variant?: string }) => {
      const cv = S.load();
      return variant ? { variant: S.findVariant(cv, variant), resolved: S.resolve(cv, variant) } : cv;
    },
  },
  {
    name: "update_profile",
    description: "Change header fields: name, title (headline), email, phone, location, links, summary.",
    input_schema: {
      type: "object",
      properties: {
        fields: {
          type: "object",
          properties: { name: str, title: str, email: str, phone: str, location: str, links: { type: "array", items: str }, summary: str },
          additionalProperties: false,
        },
        variant: variantArg,
      },
      required: ["fields"],
      additionalProperties: false,
    },
    run: ({ fields, variant }: { fields: Partial<Profile>; variant?: string }) =>
      S.mutate(`Profile: ${Object.keys(fields).join(", ")}${variant ? ` (variant ${variant})` : ""}`, (cv) => {
        const f = S.pick(fields, S.PROFILE_FIELDS);
        if (variant) setOverride(cv, variant, "profile", f);
        else Object.assign(cv.profile, f);
        return { ok: true };
      }),
  },
  {
    name: "add_section",
    description: `Add a section. type: ${S.SECTION_TYPES.join(", ")}.`,
    input_schema: {
      type: "object",
      properties: { type: { type: "string", enum: S.SECTION_TYPES }, title: str, index: { type: "integer", description: "Position; default at the end." } },
      required: ["type", "title"],
      additionalProperties: false,
    },
    run: ({ type, title, index }: { type: SectionType; title: string; index?: number }) =>
      S.mutate(`Add section "${title}"`, (cv) => {
        const s = { id: S.newId("s"), type, title, items: [] };
        cv.sections.splice(index ?? cv.sections.length, 0, s);
        return { id: s.id };
      }),
  },
  {
    name: "update_section",
    description: "Rename a section (with variant: only in that variant).",
    input_schema: {
      type: "object",
      properties: { section: str, title: str, variant: variantArg },
      required: ["section", "title"],
      additionalProperties: false,
    },
    run: ({ section, title, variant }: { section: string; title: string; variant?: string }) =>
      S.mutate(`Rename section to "${title}"`, (cv) => {
        S.findSection(cv, section);
        if (variant) setOverride(cv, variant, section, { title });
        else S.findSection(cv, section).title = title;
        return { ok: true };
      }),
  },
  {
    name: "delete_section",
    description: "Delete a section and all its items from the master CV (affects every variant).",
    input_schema: { type: "object", properties: { section: str }, required: ["section"], additionalProperties: false },
    run: ({ section }: { section: string }) =>
      S.mutate(`Delete section ${section}`, (cv) => {
        const s = S.findSection(cv, section);
        cv.sections = cv.sections.filter((x) => x !== s);
        return { ok: true };
      }),
  },
  {
    name: "add_item",
    description: "Add a block (job, school, skill group, paragraph) to a section of the master CV.",
    input_schema: {
      type: "object",
      properties: { section: str, fields: itemFields, index: { type: "integer", description: "Position in the section; default at the top." } },
      required: ["section", "fields"],
      additionalProperties: false,
    },
    run: ({ section, fields, index }: { section: string; fields: Partial<Item>; index?: number }) =>
      S.mutate(`Add item "${fields.title || ""}"`, (cv) => {
        const s = S.findSection(cv, section);
        const item = { id: S.newId("i"), ...S.pick(fields, S.ITEM_FIELDS) };
        s.items.splice(index ?? 0, 0, item);
        return { id: item.id };
      }),
  },
  {
    name: "update_item",
    description:
      "Change fields of a block. Only the given fields change. With variant, the change is an override in that variant only (use this to tailor wording to a job ad).",
    input_schema: {
      type: "object",
      properties: { item: str, fields: itemFields, variant: variantArg },
      required: ["item", "fields"],
      additionalProperties: false,
    },
    run: ({ item, fields, variant }: { item: string; fields: Partial<Item>; variant?: string }) =>
      S.mutate(`Edit item ${item}${variant ? ` (variant ${variant})` : ""}`, (cv) => {
        const f = S.pick(fields, S.ITEM_FIELDS);
        const found = S.findItem(cv, item);
        if (variant) setOverride(cv, variant, item, f);
        else Object.assign(found.item, f);
        return { ok: true };
      }),
  },
  {
    name: "delete_item",
    description: "Delete a block from the master CV (affects every variant). To leave it out of one variant, use set_hidden.",
    input_schema: { type: "object", properties: { item: str }, required: ["item"], additionalProperties: false },
    run: ({ item }: { item: string }) =>
      S.mutate(`Delete item ${item}`, (cv) => {
        const { section, index } = S.findItem(cv, item);
        section.items.splice(index, 1);
        return { ok: true };
      }),
  },
  {
    name: "move",
    description: "Move a section or an item to a new position (0 = first). An item can also move to another section.",
    input_schema: {
      type: "object",
      properties: { id: str, index: { type: "integer" }, section: { type: "string", description: "Target section, for moving an item between sections." } },
      required: ["id", "index"],
      additionalProperties: false,
    },
    run: ({ id, index, section }: { id: string; index: number; section?: string }) =>
      S.mutate(`Move ${id}`, (cv) => {
        const si = cv.sections.findIndex((s) => s.id === id);
        if (si >= 0) return { index: move(cv.sections, si, index) };
        const found = S.findItem(cv, id);
        if (section && section !== found.section.id) {
          const target = S.findSection(cv, section);
          found.section.items.splice(found.index, 1);
          const to = Math.max(0, Math.min(target.items.length, index));
          target.items.splice(to, 0, found.item);
          return { index: to };
        }
        return { index: move(found.section.items, found.index, index) };
      }),
  },
  {
    name: "list_themes",
    description: "List built-in themes, your saved themes (with their font and options) and the style options you can set with set_style.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: () => ({ builtIn: S.THEMES, yours: S.customThemes(), options: S.OPTIONS, palettes: S.PALETTES, fonts: Object.keys(S.FONTS) }),
  },
  {
    name: "set_theme",
    description:
      `Switch the theme: a built-in one (${S.THEMES.join(", ")}) or a saved one (id from list_themes). A built-in theme keeps your current font and style options; a saved theme applies its own font and options. With variant: only for that variant.`,
    input_schema: {
      type: "object",
      properties: { theme: str, variant: variantArg },
      required: ["theme"],
      additionalProperties: false,
    },
    run: ({ theme, variant }: { theme: string; variant?: string }) =>
      S.mutate(`Theme ${theme}`, (cv) => {
        if (!S.allThemeIds().includes(theme)) throw new Error(`Unknown theme ${theme}. Use list_themes.`);
        const target = variant ? S.findVariant(cv, variant) : cv;
        target.theme = theme;
        const custom = S.customThemes().find((t) => t.id === theme);
        if (custom) {
          target.font = custom.font || "theme";
          target.options = { ...custom.options };
        }
        return { ok: true };
      }),
  },
  {
    name: "set_style",
    description: `Tweak the look on top of the current theme, without changing theme. Only the given options change; "theme" resets one to the theme's default. Options: ${Object.entries(S.OPTIONS)
      .map(([k, o]) => `${k} (${o.values === "color" ? "#rrggbb" : o.values === "number" ? `${o.min}–${o.max}${o.unit}` : o.values.join("|")})`)
      .join(", ")}. Number options are sliders for size and spacing (secGap between sections, itemGap between jobs in a section, titleGap below a section title, bulletGap, page margins in mm). Colors: list_themes gives each theme's palette (its default first); warnings flag colors too light for print. reset: true clears all tweaks first. With variant: only for that variant.`,
    input_schema: {
      type: "object",
      properties: {
        options: {
          type: "object",
          properties: Object.fromEntries(
            Object.entries(S.OPTIONS).map(([k, o]) => [
              k,
              o.values === "color"
                ? { type: "string", description: "#rrggbb, or 'theme'" }
                : o.values === "number"
                  ? { type: ["number", "string"], description: `${o.label}: ${o.min}–${o.max}${o.unit}, or 'theme'` }
                  : { type: "string", enum: o.values },
            ]),
          ),
          additionalProperties: false,
        },
        reset: { type: "boolean" },
        variant: variantArg,
      },
      additionalProperties: false,
    },
    run: ({ options = {}, reset, variant }: { options?: Options; reset?: boolean; variant?: string }) =>
      S.mutate(`Style ${reset ? "reset" : Object.entries(options).map(([k, v]) => `${k}=${v}`).join(", ")}`, (cv) => {
        const target = variant ? S.findVariant(cv, variant) : cv;
        const merged = { ...(reset ? {} : variant ? (target.options ?? cv.options) : target.options), ...options };
        for (const [k, v] of Object.entries(options)) if (v === "theme" || v === "") delete merged[k];
        target.options = S.cleanOptions(merged);
        const warnings = S.contrastWarnings(target.options);
        return warnings.length ? { options: target.options, warnings } : { options: target.options };
      }),
  },
  {
    name: "save_theme",
    description: "Save the current look (theme + font + style options, of the master CV or a variant) as your own named theme. Saving with an existing name updates it.",
    input_schema: { type: "object", properties: { name: str, variant: variantArg }, required: ["name"], additionalProperties: false },
    run: ({ name, variant }: { name: string; variant?: string }) => {
      const cv = S.load();
      const r = S.resolve(cv, variant);
      const list = S.customThemes();
      const existing = list.find((t) => t.name.toLowerCase() === name.trim().toLowerCase());
      const theme: CustomTheme = Object.assign(existing || { id: "my-" + S.newId("t").slice(2) }, { name: name.trim(), base: S.baseTheme(r.theme), font: r.font, options: r.options });
      if (!existing) list.push(theme);
      S.saveCustomThemes(list);
      S.mutate(`Save theme "${theme.name}"`, (c) => {
        const target = variant ? S.findVariant(c, variant) : c;
        target.theme = theme.id;
      });
      return theme;
    },
  },
  {
    name: "delete_theme",
    description: "Delete one of your saved themes. CVs using it fall back to its base theme (their font and options stay).",
    input_schema: { type: "object", properties: { theme: str }, required: ["theme"], additionalProperties: false },
    run: ({ theme }: { theme: string }) => {
      const list = S.customThemes();
      const t = list.find((x) => x.id === theme);
      if (!t) throw new Error(`Saved theme "${theme}" not found`);
      S.saveCustomThemes(list.filter((x) => x !== t));
      S.mutate(`Delete theme "${t.name}"`, (cv) => {
        if (cv.theme === t.id) cv.theme = t.base;
        for (const v of cv.variants || []) if (v.theme === t.id) v.theme = t.base;
      });
      return { ok: true };
    },
  },
  {
    name: "set_font",
    description: `Set the font pair, independent of the theme: ${Object.entries(S.FONTS).map(([k, f]) => `${k} (${f.label})`).join(", ")}. "theme" = the theme's own fonts. With variant: only for that variant.`,
    input_schema: {
      type: "object",
      properties: { font: { type: "string", enum: Object.keys(S.FONTS) }, variant: variantArg },
      required: ["font"],
      additionalProperties: false,
    },
    run: ({ font, variant }: { font: string; variant?: string }) =>
      S.mutate(`Font ${font}`, (cv) => {
        if (!S.FONTS[font]) throw new Error(`Unknown font ${font}`);
        if (variant) S.findVariant(cv, variant).font = font;
        else cv.font = font;
        return { ok: true };
      }),
  },
  {
    name: "create_variant",
    description:
      "Create a job-specific variant of the CV. It starts as the full master CV; then tailor it with set_hidden and update_item/update_profile with this variant id. Paste the job ad into jobAd.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "e.g. company + role" },
        jobAd: str,
        copyFrom: { type: "string", description: "Optional variant id to copy (duplicate)." },
        fileName: { type: "string", description: "PDF file name without .pdf, e.g. Name_CV_Company" },
      },
      required: ["name"],
      additionalProperties: false,
    },
    run: ({ name, jobAd, copyFrom, fileName }: { name: string; jobAd?: string; copyFrom?: string; fileName?: string }) =>
      S.mutate(`Create variant "${name}"`, (cv) => {
        cv.variants ||= [];
        const src: Partial<Variant> = copyFrom ? structuredClone(S.findVariant(cv, copyFrom)) : { hidden: [], overrides: {} };
        const v: Variant = { ...src, id: S.newId("v"), name, jobAd: jobAd ?? src.jobAd ?? "", fileName: fileName ?? "" };
        S.scope.current = v.id;
        cv.variants.push(v);
        return { id: v.id };
      }),
  },
  {
    name: "update_variant",
    description: "Rename a variant, change its stored job ad, or its PDF file name.",
    input_schema: {
      type: "object",
      properties: { variant: str, name: str, jobAd: str, fileName: { type: "string", description: "PDF file name without .pdf" } },
      required: ["variant"],
      additionalProperties: false,
    },
    run: ({ variant, name, jobAd, fileName }: { variant: string; name?: string; jobAd?: string; fileName?: string }) =>
      S.mutate(`Edit version ${variant}`, (cv) => {
        const v = S.findVariant(cv, variant);
        if (name !== undefined) v.name = name;
        if (jobAd !== undefined) v.jobAd = jobAd;
        if (fileName !== undefined) v.fileName = fileName;
        return { ok: true };
      }),
  },
  {
    name: "delete_variant",
    description: "Delete a variant (the master CV is not touched).",
    input_schema: { type: "object", properties: { variant: str }, required: ["variant"], additionalProperties: false },
    run: ({ variant }: { variant: string }) =>
      S.mutate(`Delete variant ${variant}`, (cv) => {
        S.findVariant(cv, variant);
        cv.variants = (cv.variants || []).filter((v) => v.id !== variant);
        return { ok: true };
      }),
  },
  {
    name: "set_hidden",
    description: "Show or hide sections/items in one variant (e.g. hide jobs that are irrelevant to the ad).",
    input_schema: {
      type: "object",
      properties: { variant: str, ids: { type: "array", items: str }, hidden: { type: "boolean" } },
      required: ["variant", "ids", "hidden"],
      additionalProperties: false,
    },
    run: ({ variant, ids, hidden }: { variant: string; ids: string[]; hidden: boolean }) =>
      S.mutate(`${hidden ? "Hide" : "Show"} ${ids.join(", ")} in ${variant}`, (cv) => {
        const v = S.findVariant(cv, variant);
        const set = new Set(v.hidden || []);
        for (const id of ids) hidden ? set.add(id) : set.delete(id);
        v.hidden = [...set];
        return { ok: true };
      }),
  },
  {
    name: "reset_override",
    description: "Drop a variant's overrides for one item, section or 'profile', so it shows the master text again.",
    input_schema: {
      type: "object",
      properties: { variant: str, id: { type: "string", description: "item id, section id or 'profile'" } },
      required: ["variant", "id"],
      additionalProperties: false,
    },
    run: ({ variant, id }: { variant: string; id: string }) =>
      S.mutate(`Reset ${id} in ${variant}`, (cv) => {
        const v = S.findVariant(cv, variant);
        if (v.overrides) delete v.overrides[id];
        return { ok: true };
      }),
  },
  {
    name: "import_cv",
    description:
      "Write a whole CV at once (used for importing an existing CV). mode 'replace' (default) replaces the master profile and sections (the previous state is kept in history; variants keep only overrides for ids that still exist); 'append' adds the sections after the current ones and fills only empty profile fields. Read the 'import' guide first.",
    input_schema: {
      type: "object",
      properties: {
        profile: {
          type: "object",
          properties: { name: str, title: str, email: str, phone: str, location: str, links: { type: "array", items: str }, summary: str },
          additionalProperties: false,
        },
        sections: {
          type: "array",
          items: {
            type: "object",
            properties: { type: { type: "string", enum: S.SECTION_TYPES }, title: str, items: { type: "array", items: itemFields } },
            required: ["type", "title", "items"],
            additionalProperties: false,
          },
        },
        mode: { type: "string", enum: ["replace", "append"] },
      },
      required: ["sections"],
      additionalProperties: false,
    },
    run: ({ profile = {}, sections, mode = "replace" }: { profile?: Partial<Profile>; sections: { type: string; title: string; items?: Partial<Item>[] }[]; mode?: "replace" | "append" }) =>
      (CP.saveCheckpoint({ name: "Before import", kind: "auto" }),
      S.mutate(`Import CV (${mode})`, (cv) => {
        const fresh = sections.map((s): Section => ({
          id: S.newId("s"),
          type: (S.SECTION_TYPES as string[]).includes(s.type) ? (s.type as SectionType) : "text",
          title: s.title,
          items: (s.items || []).map((i) => ({ id: S.newId("i"), ...S.pick(i, S.ITEM_FIELDS) })),
        }));
        const p = S.pick(profile, S.PROFILE_FIELDS);
        if (mode === "append") {
          const prof = cv.profile as Record<string, unknown>;
          for (const [k, v] of Object.entries(p)) {
            const cur = prof[k];
            if (!cur || (Array.isArray(cur) && !cur.length)) prof[k] = v;
          }
          cv.sections.push(...fresh);
        } else {
          cv.profile = { name: "", title: "", email: "", phone: "", location: "", links: [], summary: "", ...p };
          cv.sections = fresh;
          const ids = new Set(["profile", ...fresh.flatMap((s) => [s.id, ...s.items.map((i) => i.id)])]);
          for (const v of cv.variants || []) {
            v.hidden = (v.hidden || []).filter((id) => ids.has(id));
            v.overrides = Object.fromEntries(Object.entries(v.overrides || {}).filter(([id]) => ids.has(id)));
          }
        }
        return { sections: fresh.map((s) => ({ id: s.id, title: s.title, items: s.items.length })) };
      })),
  },
  {
    name: "list_guides",
    description: "List the AI guides: the user's rules for writing, tailoring, reviewing and importing a CV (editable in the app).",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: () => G.listGuides(),
  },
  {
    name: "get_guide",
    description: "Read one AI guide. Read the matching guide before writing, tailoring, reviewing or importing, and follow it: the user maintains these rules.",
    input_schema: { type: "object", properties: { name: str }, required: ["name"], additionalProperties: false },
    run: ({ name }: { name: string }) => G.getGuide(name),
  },
  {
    name: "export_pdf",
    description: "Save the CV (or a variant) as a PDF into the workspace's exports/ folder. Returns the file path.",
    input_schema: { type: "object", properties: { variant: variantArg }, additionalProperties: false },
    run: ({ variant }: { variant?: string }) => exportPdf({ variant }),
  },
  {
    name: "match_job",
    description:
      "Instant, non-AI check of a job ad against the CV: which known skills/technologies the ad mentions, which the CV shows (have) and which it doesn't (missing). Pass a variant (uses its stored jobAd and its resolved CV) or a jobAd text (checked against the master CV). Use it before and after tailoring.",
    input_schema: { type: "object", properties: { variant: variantArg, jobAd: str }, additionalProperties: false },
    run: ({ variant, jobAd }: { variant?: string; jobAd?: string }) => {
      const cv = S.load();
      const ad = jobAd ?? (variant ? S.findVariant(cv, variant).jobAd : "");
      if (!ad) throw new Error("No job ad: pass jobAd, or a variant that has one.");
      return T.matchJob(S.resolve(cv, variant), ad);
    },
  },
  {
    name: "add_term",
    description: "Add a skill/technology (with aliases and a category) or a role title to the user's terms list, used for autocomplete, spelling and job matching.",
    input_schema: {
      type: "object",
      properties: { kind: { type: "string", enum: ["skill", "role"] }, name: str, aliases: { type: "array", items: str }, category: str },
      required: ["name"],
      additionalProperties: false,
    },
    run: (input: Parameters<typeof T.addTerm>[0]) => T.addTerm(input),
  },
  {
    name: "save_checkpoint",
    description:
      "Save a named checkpoint of the whole CV (master + all versions), like the user's Save button. Do this before big changes (tailoring a whole version, rewriting many bullets), e.g. 'Before tailoring for Acme'.",
    input_schema: { type: "object", properties: { name: str }, required: ["name"], additionalProperties: false },
    run: ({ name }: { name: string }) => CP.saveCheckpoint({ name, kind: "manual" }),
  },
  {
    name: "list_checkpoints",
    description: "The saved checkpoints, newest first (id, name, time). Compare with one via compare_cv 'c:<id>'.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: () => CP.listCheckpoints(),
  },
  {
    name: "restore_checkpoint",
    description: "Restore the whole CV to a checkpoint (the current state stays in history, so this can be undone). Ask the user first.",
    input_schema: { type: "object", properties: { checkpoint: str }, required: ["checkpoint"], additionalProperties: false },
    run: ({ checkpoint }: { checkpoint: string }) => CP.restoreCheckpoint(checkpoint),
  },
  {
    name: "compare_cv",
    description:
      "What changed in the CV (or a variant) compared with: 'master' (the variant vs the master CV), 'c:<checkpointId>' (a saved checkpoint, see list_checkpoints), 'v:<historyId>' (an autosave point, see list_versions) or 'x:<exportId>' (an exported PDF, see list_exports). Returns the list of changed blocks.",
    input_schema: { type: "object", properties: { compare: str, variant: variantArg }, required: ["compare"], additionalProperties: false },
    run: ({ compare, variant }: { compare: string; variant?: string }) => {
      const { label, count, changes } = compareNow(compare, variant);
      return { label, count, changes };
    },
  },
  {
    name: "list_exports",
    description: "The PDFs exported so far (newest first): file name, which version, date, pages, and the id to compare with (compare_cv 'x:<id>').",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: () => listExports(),
  },
  {
    name: "set_file_name",
    description: "Set the PDF file name (without .pdf) for the master CV or a variant. Empty = the default '<date> <name> – <version>'.",
    input_schema: { type: "object", properties: { fileName: str, variant: variantArg }, required: ["fileName"], additionalProperties: false },
    run: ({ fileName, variant }: { fileName: string; variant?: string }) =>
      S.mutate(`File name "${fileName}"`, (cv) => {
        (variant ? S.findVariant(cv, variant) : cv).fileName = fileName.trim();
        return { ok: true };
      }),
  },
  {
    name: "list_documents",
    description: "The documents: the master CV and every job version, with their PDF file names, when each was last changed and last exported.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: () => documents(),
  },
  {
    name: "list_versions",
    description: "List saved versions, newest first. Each is the state just before the change named in its message.",
    input_schema: { type: "object", properties: { limit: { type: "integer" } }, additionalProperties: false },
    run: ({ limit }: { limit?: number }) => S.listVersions(limit || 30),
  },
  {
    name: "restore_version",
    description: "Restore the CV to a saved version (the current state is saved first, so this can be undone too).",
    input_schema: { type: "object", properties: { version: str }, required: ["version"], additionalProperties: false },
    run: ({ version }: { version: string }) => {
      S.restore(version);
      return { ok: true };
    },
  },
];

/** Master + variants as "documents", with file names and last-changed / last-exported times. */
export function documents() {
  const cv = S.load();
  const versions = S.listVersions(300);
  const exports = listExports();
  const lastChange = (id: string) => versions.find((v) => v.scope === id)?.at || null;
  const lastExport = (id: string) => exports.find((x) => (x.variant || "master") === id) || null;
  const doc = (id: string, name: string, fileName: string | undefined, extra: Record<string, unknown> = {}) => ({ id, name, fileName: fileName || "", defaultFileName: defaultFileName(cv, id === "master" ? null : id), changed: lastChange(id), exported: lastExport(id), ...extra });
  return [
    doc("master", "Master CV", cv.fileName, { master: true }),
    ...(cv.variants || []).map((v) => doc(v.id, v.name, v.fileName, { jobAd: !!v.jobAd, overrides: Object.keys(v.overrides || {}).length, hidden: (v.hidden || []).length })),
  ];
}

export function defaultFileName(cv: Cv, variant?: string | null): string {
  const name = S.resolve(cv, variant).profile.name || "CV";
  const label = variant ? S.findVariant(cv, variant).name : "Master";
  return `${new Date().toISOString().slice(0, 10)} ${name} – ${label}`;
}

const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

/** Run a tool by name. Throws on unknown tool or bad input. */
export function runTool(name: string, input: Record<string, any> = {}): any {
  const t = byName[name];
  if (!t) throw new Error(`Unknown tool ${name}`);
  for (const k of t.input_schema.required || []) {
    if (input[k] === undefined) throw new Error(`Missing "${k}" for ${name}`);
  }
  // History records which document a change is for (create_variant sets its new id itself).
  S.scope.current = input.variant || "master";
  return t.run(input);
}

/** Tool definitions in the Claude API / MCP shape (without the handler). */
export const toolDefs = tools.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
