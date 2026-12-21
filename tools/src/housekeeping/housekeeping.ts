// `npm run housekeeping`: a ranked list of places that may need attention, for a person or an AI session to judge.
// It only measures and never edits. Sections:
//
// - Hotspots: source files ranked by lines × commits in the last `--since` days (default 90). A big file that keeps
//   changing is where a refactor pays off most. Size alone isn't a problem (data tables are long).
// - Docs: CLAUDE.md files, docs/ and project skills whose inline code names a path, identifier or `npm run` script
//   that no longer exists, plus "drift": commits to the files a doc names since the doc itself last changed.
// - Markers: files with the most TODO / FIXME / HACK / XXX.
// - Dead code: knip (`knip.json`): unused files, exports, types and dependencies, and unlisted dependencies.
//
// Flags: `--top N` (rows per section, default 15), `--since DAYS`, `--json` (everything, unranked rows included),
// `--no-knip`.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  countMarkers,
  type DocFinding,
  extractDocRefs,
  type Hotspot,
  isCheckedDoc,
  isShorthand,
  isSourceFile,
  type KnipIssue,
  parseKnip,
  pathBases,
  pathExists,
  rankDocs,
  rankHotspots,
} from "./analyze.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  const n = i >= 0 ? Number(args[i + 1]) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const TOP = option("--top", 15);
const SINCE_DAYS = option("--since", 90);
const JSON_OUT = flag("--json");

function git(...gitArgs: string[]): string {
  return execFileSync("git", gitArgs, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

const files = git("ls-files")
  .split("\n")
  .filter((f) => f !== "" && existsSync(resolve(ROOT, f)));
/** Symlinks (AGENTS.md -> CLAUDE.md) would report their target twice. */
const notLink = (f: string) => !lstatSync(resolve(ROOT, f)).isSymbolicLink();
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");

/** Commit times (unix seconds) per file, newest first, over the whole history. */
function commitTimes(): Map<string, number[]> {
  const out = new Map<string, number[]>();
  let time = 0;
  for (const line of git("log", "--no-renames", "--format=%x00%ct", "--name-only").split("\n")) {
    if (line.startsWith("\0")) time = Number(line.slice(1));
    else if (line !== "") {
      const list = out.get(line);
      if (list) list.push(time);
      else out.set(line, [time]);
    }
  }
  return out;
}

const times = commitTimes();
const now = Date.now() / 1000;

// Hotspots.
const lines = new Map<string, number>();
const markers: { file: string; count: number }[] = [];
for (const f of files.filter((f) => isSourceFile(f) && notLink(f))) {
  const text = read(f);
  lines.set(f, text.split("\n").length);
  const count = countMarkers(text);
  if (count > 0) markers.push({ file: f, count });
}
markers.sort((a, b) => b.count - a.count || a.file.localeCompare(b.file));
const cutoff = now - SINCE_DAYS * 86400;
const recent = new Map<string, number>();
for (const [f, list] of times) recent.set(f, list.filter((t) => t >= cutoff).length);
const hotspots: Hotspot[] = rankHotspots(lines, recent);

// Docs.
const vendored = new Set(Object.keys((JSON.parse(read("skills-lock.json")) as { skills: object }).skills));
const tracked = new Set<string>();
const basenames = new Set<string>();
const folderNames = new Set<string>();
for (const f of files) {
  tracked.add(f);
  const parts = f.split("/");
  basenames.add(parts.at(-1) ?? "");
  for (const dir of parts.slice(0, -1)) folderNames.add(dir);
  for (let i = f.indexOf("/"); i >= 0; i = f.indexOf("/", i + 1)) tracked.add(f.slice(0, i + 1));
}

/** Paths that exist on disk without being tracked, or that git ignores (build output, screenshots, local secrets). */
function untrackedOk(paths: string[]): Set<string> {
  const ok = new Set(paths.filter((p) => existsSync(resolve(ROOT, p)) || existsSync(resolve(ROOT, "node_modules", p))));
  const rest = paths.filter((p) => !ok.has(p));
  if (rest.length > 0) {
    const run = spawnSync("git", ["check-ignore", "--no-index", "--stdin"], { cwd: ROOT, input: rest.join("\n"), encoding: "utf8" });
    for (const p of run.stdout.split("\n")) if (p !== "") ok.add(p);
  }
  return ok;
}
const trackedList = [...tracked];
const suffixCache = new Map<string, boolean>();
const hasSuffix = (s: string) => {
  let hit = suffixCache.get(s);
  if (hit === undefined) {
    hit = trackedList.some((p) => p.endsWith(s));
    suffixCache.set(s, hit);
  }
  return hit;
};

/** Every identifier-like word in the code, configs and generated data, to check doc references against. */
const CODE = /\.(ts|tsx|js|mjs|cjs|astro|css|json|jsonc|toml|ya?ml|sql|html)$/;
const codeWords = new Set<string>();
for (const f of files) {
  if (!CODE.test(f) || (f.startsWith("Mush/") && !f.startsWith("Mush/derived/"))) continue;
  for (const w of read(f).match(/[A-Za-z_$][\w$]*/g) ?? []) codeWords.add(w);
}

const scriptsOf = (pkgJson: string) =>
  existsSync(resolve(ROOT, pkgJson)) ? Object.keys((JSON.parse(read(pkgJson)) as { scripts?: object }).scripts ?? {}) : [];
const workspaceDir = (w: string) => (w.startsWith("@mush2/") ? w.slice("@mush2/".length) : w);
const rootScripts = new Set(scriptsOf("package.json"));

const docFindings: DocFinding[] = [];
for (const doc of files.filter((f) => isCheckedDoc(f, vendored) && notLink(f))) {
  const refs = extractDocRefs(read(doc));
  const docTime = times.get(doc)?.[0] ?? now;
  const named = new Set<string>();
  for (const p of refs.paths) {
    for (const base of pathBases(doc)) if (tracked.has(base + p) && !p.endsWith("/")) named.add(base + p);
  }
  let drift = 0;
  for (const f of named) drift += (times.get(f) ?? []).filter((t) => t > docTime).length;
  const missing = refs.paths.filter((p) => !pathExists(p, doc, tracked, basenames, hasSuffix) && !isShorthand(p, folderNames));
  const ok = untrackedOk(missing);
  docFindings.push({
    doc,
    missingPaths: missing.filter((p) => !ok.has(p)),
    missingIdentifiers: refs.identifiers.filter((id) => !codeWords.has(id)),
    missingScripts: refs.scripts
      .filter((s) => !(s.workspace ? scriptsOf(`${workspaceDir(s.workspace)}/package.json`) : [...rootScripts]).includes(s.name))
      .map((s) => (s.workspace ? `${s.name} (-w ${s.workspace})` : s.name)),
    ageDays: Math.round((now - docTime) / 86400),
    driftCommits: drift,
  });
}
const docs = rankDocs(docFindings);

// Dead code.
let knip: KnipIssue[] | string = "skipped (--no-knip)";
if (!flag("--no-knip")) {
  const run = spawnSync("npx", ["knip", "--reporter", "json", "--no-progress", "--no-exit-code"], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  try {
    knip = parseKnip(run.stdout);
  } catch {
    knip = `knip failed: ${(run.stderr || run.stdout).trim().split("\n").slice(0, 5).join(" | ")}`;
  }
}

if (JSON_OUT) {
  console.log(JSON.stringify({ sinceDays: SINCE_DAYS, hotspots, docs, markers, knip }, null, 2));
  process.exit(0);
}

const out: string[] = [];
const more = (n: number) => (n > TOP ? `  … ${n - TOP} more (--top or --json)` : null);
const push = (...xs: (string | null)[]) => {
  for (const x of xs) if (x !== null) out.push(x);
};

push(`## Hotspots (lines × commits in the last ${SINCE_DAYS} days)`, "");
for (const h of hotspots.slice(0, TOP)) push(`  ${String(h.score).padStart(7)}  ${h.file}  (${h.lines} lines, ${h.commits} commits)`);
push(more(hotspots.length), "");

push("## Docs with missing references or drift", "");
for (const d of docs.slice(0, TOP)) {
  push(`  ${d.doc}  (last changed ${d.ageDays}d ago; ${d.driftCommits} commits to files it names since)`);
  if (d.missingPaths.length) push(`    paths:       ${d.missingPaths.join(", ")}`);
  if (d.missingIdentifiers.length) push(`    identifiers: ${d.missingIdentifiers.join(", ")}`);
  if (d.missingScripts.length) push(`    npm scripts: ${d.missingScripts.join(", ")}`);
}
push(more(docs.length), "");

push("## TODO / FIXME / HACK / XXX", "");
for (const m of markers.slice(0, TOP)) push(`  ${String(m.count).padStart(4)}  ${m.file}`);
if (markers.length === 0) push("  none");
push(more(markers.length), "");

push("## Dead code (knip)", "");
if (typeof knip === "string") push(`  ${knip}`);
else {
  const issues = knip;
  const kinds = [...new Set(issues.map((i) => i.kind))];
  if (kinds.length === 0) push("  nothing found");
  for (const kind of kinds) {
    const list = issues.filter((i) => i.kind === kind);
    push(`  ${kind} (${list.length})`);
    if (kind === "exports" || kind === "types") {
      // Many names: show the files with the most.
      const perFile = new Map<string, string[]>();
      for (const i of list) perFile.set(i.file, [...(perFile.get(i.file) ?? []), i.name]);
      const ranked = [...perFile].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
      for (const [file, names] of ranked.slice(0, TOP)) push(`    ${file}: ${names.join(", ")}`);
      push(more(ranked.length));
    } else {
      for (const i of list.slice(0, TOP)) push(`    ${i.name === i.file ? i.file : `${i.name}  ${i.file}${i.line ? `:${i.line}` : ""}`}`);
      push(more(list.length));
    }
  }
}

console.log(out.join("\n").trimEnd());
