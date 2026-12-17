// The CV data model, shared by the store, the tools, the renderer and the editor.

export type SectionType = "experience" | "education" | "skills" | "text";

export interface Profile {
  name?: string;
  title?: string;
  email?: string;
  phone?: string;
  location?: string;
  links?: string[];
  summary?: string;
}

export interface Item {
  id: string;
  title?: string;
  org?: string;
  location?: string;
  from?: string;
  to?: string;
  bullets?: string[];
  text?: string;
}

export interface Section {
  id: string;
  type: SectionType;
  title: string;
  items: Item[];
}

/** Style options (store.ts OPTIONS): enum values are strings, sliders numbers, colors "#rrggbb". */
export type Options = Record<string, string | number>;

/** Per-variant changes: profile fields, or a section/item id mapped to the fields it overrides. */
export interface Overrides {
  profile?: Partial<Profile>;
  [id: string]: Partial<Item> & Partial<Pick<Section, "title">> & Partial<Profile> | undefined;
}

/** A job version: hides blocks and overrides wording on top of the master CV. */
export interface Variant {
  id: string;
  name: string;
  jobAd?: string;
  fileName?: string;
  hidden?: string[];
  overrides?: Overrides;
  theme?: string;
  font?: string;
  options?: Options;
}

/** The whole cv.json: the master CV plus its variants. */
export interface Cv {
  profile: Profile;
  sections: Section[];
  theme: string;
  font?: string;
  options?: Options;
  fileName?: string;
  variants?: Variant[];
}

/** One document as it is shown: the master, or the master with a variant applied. */
export interface ResolvedCv {
  profile: Profile;
  sections: Section[];
  theme: string;
  font: string;
  options: Options;
}

/** A saved look: a built-in base theme plus font and style options. */
export interface CustomTheme {
  id: string;
  name: string;
  base: string;
  font?: string;
  options?: Options;
}

export interface OptionDef {
  label: string;
  group?: string;
  ui?: false;
  values: string[] | "color" | "number";
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

export interface Palette {
  accent: string[];
  ink: string[];
  muted: string[];
}

export interface FontDef {
  label: string;
  families?: string[];
  body?: string;
  head?: string;
  dates?: string;
}

/** A history snapshot: the CV as it was before the change named in message. */
export interface HistoryEntry {
  message: string;
  scope?: string;
  key?: string | null;
  at?: number;
  lastAt?: number;
  count?: number;
  cv: Cv;
}

// ---- what the renderer takes: a resolved CV, or one annotated by the diff (text with <ins>/<del> marks) ----

/** HTML built by the diff engine from escaped text; only objects in diff.ts's TRUSTED set are rendered as HTML. */
export interface Html {
  __html: string;
}
export type Text = string | Html;
export type DiffKind = "added" | "removed" | "changed" | "moved";

export interface RenderItem {
  id: string;
  title?: Text;
  org?: Text;
  location?: Text;
  from?: Text;
  to?: Text;
  text?: Text;
  bullets?: Text[];
  _diff?: DiffKind;
}
export interface RenderSection {
  id: string;
  type: SectionType;
  title: Text;
  items: RenderItem[];
  _diff?: DiffKind;
}
export interface RenderProfile {
  name?: Text;
  title?: Text;
  email?: Text;
  phone?: Text;
  location?: Text;
  links?: string[];
  summary?: Text;
}
export interface RenderCv {
  profile: RenderProfile;
  sections: RenderSection[];
  theme: string;
  font: string;
  options: Options;
}

export interface Change {
  id: string;
  kind: DiffKind | "style";
  where: string;
  what: string;
}
