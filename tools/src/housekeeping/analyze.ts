// Pure parts of `npm run housekeeping` (housekeeping.ts does the git, file and knip I/O). Everything here takes plain
// data and returns plain data, so it can be tested without a repo.

import { isDiaryMonth } from "../docs/diary.ts";

/** Source files that count for hotspots and TODOs: hand-written code under a package's `src/`, not tests or types. */
export function isSourceFile(path: string): boolean {
  if (!/^(shared|server|web|tools|wiki)\/src\//.test(path)) return false;
  if (!/\.(ts|tsx|css|astro)$/.test(path)) return false;
  if (/\.(test|spec)\.tsx?$/.test(path) || path.endsWith(".d.ts")) return false;
  return true;
}

/**
 * Docs whose code references should stay current. Skipped: notes (`docs/scratchpad/`), the append-only AI diary and
 * archived plans (both keep the names they had at the time), and skills vendored from other projects (`vendored`,
 * from `skills-lock.json`).
 */
export function isCheckedDoc(path: string, vendored: ReadonlySet<string>): boolean {
  if (!path.endsWith(".md")) return false;
  if (/^docs\/scratchpad\//.test(path) || /\/archive\//.test(path)) return false;
  if (isDiaryMonth(path)) return false;
  const skill = /^\.claude\/skills\/([^/]+)\//.exec(path);
  if (skill) return !vendored.has(skill[1] ?? "");
  return /^docs\//.test(path) || /(^|\/)(CLAUDE|AGENTS)\.md$/.test(path) || /^\.claude\/agents\//.test(path);
}

export interface Hotspot {
  file: string;
  lines: number;
  commits: number;
  /** lines × commits: a big file that keeps changing. */
  score: number;
}

/** Ranks files by size × recent commit count. Files with no recent commits score 0 and are left out. */
export function rankHotspots(lines: ReadonlyMap<string, number>, commits: ReadonlyMap<string, number>): Hotspot[] {
  const out: Hotspot[] = [];
  for (const [file, n] of lines) {
    const c = commits.get(file) ?? 0;
    if (c > 0) out.push({ file, lines: n, commits: c, score: n * c });
  }
  return out.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
}

/** TODO-style markers in comments. */
export const MARKER = /\b(TODO|FIXME|HACK|XXX)\b/g;

export function countMarkers(text: string): number {
  return text.match(MARKER)?.length ?? 0;
}

export interface DocRefs {
  /** Things that look like file or folder paths (`shared/src/rules.ts`, `bots/goals/`, `convert.ts`). */
  paths: string[];
  /** Code identifiers (`viewFor`, `PlayerView`, `STATE_VERSION`). */
  identifiers: string[];
  /** `npm run <script>` commands, with the workspace when one is given (`-w tools`). */
  scripts: { name: string; workspace?: string }[];
}

const PATH_EXT = /\.(ts|tsx|js|mjs|cjs|json|jsonc|css|md|astro|html|toml|ya?ml|sql|png|svg|webp|xml)$/;
/** An identifier that is unlikely to be an English word: camelCase, PascalCase with a second capital, or SNAKE_CASE. */
const IDENT = /^(?:[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*|[A-Z][A-Z0-9]*_[A-Z0-9_]+)$/;
/** Words that match IDENT but are product or tool names, not code. */
const NOT_CODE = new Set([
  "PixiJS",
  "TypeScript",
  "JavaScript",
  "GitHub",
  "PartyServer",
  "WebGL",
  "WebGPU",
  "OpenRouter",
  "OpenAI",
  "VSCode",
  "eMush",
  "eMushpedia",
  "iPhone",
  "iOS",
  "macOS",
  "PowerShell",
  "YouTube",
  "WebGamesArchives",
  // Claude Code tools, environment variables and HTTP header values that docs mention.
  "EnterWorktree",
  "AskUserQuestion",
  "NODE_OPTIONS",
  "includeSubDomains",
]);

/** Pulls code references out of a Markdown doc's inline code spans (fenced blocks are skipped: they are examples). */
export function extractDocRefs(markdown: string): DocRefs {
  const text = markdown.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, "");
  const paths = new Set<string>();
  const identifiers = new Set<string>();
  const scripts = new Map<string, { name: string; workspace?: string }>();
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const span = (m[1] ?? "").trim();
    const npm = /^npm run(?:\s+-s)?\s+([\w:.-]+)(?:.*?\s-w\s+(\S+))?/.exec(span);
    if (npm) {
      const name = npm[1] ?? "";
      const workspace = npm[2];
      if (name.endsWith(":")) continue; // `npm run deploy:` names a family of scripts
      scripts.set(`${workspace ?? ""}:${name}`, workspace ? { name, workspace } : { name });
      continue;
    }
    if (/\s/.test(span) || /[*<>{}$|]/.test(span) || /^[a-z]+:\/\//.test(span) || /^origin\//.test(span)) continue;
    const bare = span.replace(/:\d+(?::\d+)?$/, "").replace(/[),.;]+$/, "");
    if (bare.includes("/") || PATH_EXT.test(bare)) {
      const skip = /^[@/~]/.test(bare) || bare.includes("..") || /^\.\w+$/.test(bare);
      if (!skip) paths.add(bare);
      continue;
    }
    // `legalIn(view)`, `game.players`, `Bot.act`: check each identifier-looking part.
    for (const part of bare.replace(/\(.*$/, "").split(".")) {
      if (part.length >= 4 && IDENT.test(part) && !NOT_CODE.has(part)) identifiers.add(part);
    }
  }
  return { paths: [...paths], identifiers: [...identifiers], scripts: [...scripts.values()] };
}

/**
 * Where a doc's relative path might be rooted: the repo, the doc's own folder, and for a per-package doc
 * (`web/CLAUDE.md`, `docs/code-map/web.md`) that package and its `src/`.
 */
export function pathBases(doc: string): string[] {
  const bases = new Set<string>([""]);
  const dir = doc.includes("/") ? doc.slice(0, doc.lastIndexOf("/") + 1) : "";
  bases.add(dir);
  const pkg = /^(shared|server|web|tools|wiki)\//.exec(doc)?.[1] ?? /^docs\/code-map\/(shared|server|web|tools|wiki)\.md$/.exec(doc)?.[1];
  if (pkg) {
    bases.add(`${pkg}/`);
    bases.add(`${pkg}/src/`);
  }
  return [...bases];
}

/**
 * Whether a referenced path exists. `tracked` holds every tracked file and every folder above one (folders end in
 * `/`). A bare file name (`convert.ts`) is accepted if any tracked file has that name, and a short relative path
 * (`goals/eat.ts`) if any tracked path ends with it, since docs often name files relative to a folder they gave
 * earlier.
 */
export function pathExists(
  ref: string,
  doc: string,
  tracked: ReadonlySet<string>,
  basenames: ReadonlySet<string>,
  suffixes: (suffix: string) => boolean,
): boolean {
  const clean = ref.replace(/^\.\//, "");
  for (const base of pathBases(doc)) {
    const p = base + clean;
    if (tracked.has(p) || tracked.has(p.endsWith("/") ? p : `${p}/`)) return true;
  }
  if (!clean.includes("/")) return basenames.has(clean);
  return suffixes(clean.endsWith("/") ? clean : `/${clean}`);
}

/**
 * Slash shorthand for several files rather than a path: `pageleft/right.png`, `crew_male/female`. Its first segment
 * is no folder name anywhere in the repo.
 */
export function isShorthand(ref: string, folderNames: ReadonlySet<string>): boolean {
  const first = ref.split("/")[0] ?? "";
  return ref.includes("/") && first !== "" && !folderNames.has(first);
}

export interface DocFinding {
  doc: string;
  missingPaths: string[];
  missingIdentifiers: string[];
  missingScripts: string[];
  /** Days since the doc's last commit. */
  ageDays: number;
  /** Commits to the files it names (that still exist) since the doc's last commit. */
  driftCommits: number;
}

/** Docs ordered by how much looks wrong. Drift (at most 1) only orders docs with the same missing references. */
export function rankDocs(findings: DocFinding[]): DocFinding[] {
  const weight = (f: DocFinding) =>
    (f.missingPaths.length + f.missingScripts.length) * 3 + f.missingIdentifiers.length * 2 + Math.min(f.driftCommits, 50) / 50;
  return findings.filter((f) => weight(f) > 0).sort((a, b) => weight(b) - weight(a) || a.doc.localeCompare(b.doc));
}

/** The knip categories worth reporting, as named in its JSON reporter. */
export const KNIP_KINDS = [
  "files",
  "dependencies",
  "devDependencies",
  "unlisted",
  "unresolved",
  "exports",
  "types",
  "enumMembers",
  "duplicates",
] as const;
export type KnipKind = (typeof KNIP_KINDS)[number];

export interface KnipIssue {
  kind: KnipKind;
  file: string;
  name: string;
  line?: number;
}

interface KnipJson {
  issues: ({ file: string } & Partial<Record<KnipKind, { name: string; line?: number }[] | { name: string }[][]>>)[];
}

/** Flattens knip's `--reporter json` output into one list. */
export function parseKnip(json: string): KnipIssue[] {
  const data = JSON.parse(json) as KnipJson;
  const out: KnipIssue[] = [];
  for (const entry of data.issues) {
    for (const kind of KNIP_KINDS) {
      for (const item of entry[kind] ?? []) {
        // `duplicates` is a list of groups of names exported twice.
        if (Array.isArray(item)) out.push({ kind, file: entry.file, name: item.map((i) => i.name).join(" = ") });
        else out.push({ kind, file: entry.file, name: item.name, ...(item.line ? { line: item.line } : {}) });
      }
    }
  }
  return out;
}
