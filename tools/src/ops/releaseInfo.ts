// Release tags, release notes and the live version of a deployment (#702, docs/ops/deploy.md "Releases"). Shared by
// release.ts (the Release workflow's checks), deploy.ts and deployGuard.ts. Everything but readLive is pure.

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const SERVER_DIR = resolve(import.meta.dirname, "../../../server");

export const DEPLOY_ENVS = ["production", "staging", "test"] as const;
export type DeployEnv = (typeof DEPLOY_ENVS)[number];

/** `YYYY.MM.DD` for a day's first release, then `YYYY.MM.DD.2`, `.3`, ... Anything else is not a release. */
const RELEASE_TAG = /^(20\d\d\.(?:0[1-9]|1[0-2])\.(?:0[1-9]|[12]\d|3[01]))(?:\.([2-9]|[1-9]\d+))?$/;

export function isReleaseTag(tag: string): boolean {
  return RELEASE_TAG.test(tag);
}

/** Release order: by date, then by the day's number (no suffix is 1). Both must be release tags. */
export function compareReleases(a: string, b: string): number {
  const [, dayA = "", nA = "1"] = RELEASE_TAG.exec(a) ?? [];
  const [, dayB = "", nB = "1"] = RELEASE_TAG.exec(b) ?? [];
  return dayA === dayB ? Number(nA) - Number(nB) : dayA < dayB ? -1 : 1;
}

/**
 * The latest release before `current` among `tags` (the tags reachable from `current`'s commit), if any. A tag on the
 * same commit counts, so releasing a commit again has no changes to list.
 */
export function previousRelease(tags: readonly string[], current: string): string | undefined {
  return tags
    .filter((t) => isReleaseTag(t) && compareReleases(t, current) < 0)
    .sort(compareReleases)
    .at(-1);
}

/** The next free release tag for `day` (`YYYY.MM.DD`): the day itself, then `.2`, `.3`, ... after the highest taken. */
export function nextReleaseTag(tags: readonly string[], day: string): string {
  const numbers = tags
    .filter((t) => isReleaseTag(t) && (t === day || t.startsWith(`${day}.`)))
    .map((t) => (t === day ? 1 : Number(t.slice(day.length + 1))));
  return numbers.length === 0 ? day : `${day}.${Math.max(...numbers) + 1}`;
}

/** A local date as a release day, `YYYY.MM.DD`. */
export function releaseDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/** STATE_VERSION and MIN_STATE_VERSION (shared/src/normalizeState.ts), which the deploy guard watches. */
export type StateVersions = { state: number; min: number };

/** The two versions read from normalizeState.ts's source, or undefined if either is missing. */
export function stateVersionsIn(source: string): StateVersions | undefined {
  const state = source.match(/export const STATE_VERSION = (\d+);/)?.[1];
  const min = source.match(/export const MIN_STATE_VERSION = (\d+);/)?.[1];
  return state && min ? { state: Number(state), min: Number(min) } : undefined;
}

/** What going from `was` to `now` does to `env`'s games, two lines per change; empty if nothing the guard watches moved. */
export function stateVersionChanges(was: StateVersions, now: StateVersions, env: DeployEnv): string[] {
  const lines: string[] = [];
  if (now.min > was.min) {
    lines.push(
      `MIN_STATE_VERSION goes ${was.min} -> ${now.min}.`,
      `EVERY GAME RUNNING ON ${env.toUpperCase()} ENDS. Players go back to the lobby; only the replays are kept.`,
    );
  }
  if (now.state > was.state) {
    lines.push(
      `STATE_VERSION goes ${was.state} -> ${now.state}.`,
      "Running games are upgraded, but once they save you can't roll back past this deploy (docs/ops/rollback.md).",
    );
  }
  if (now.state < was.state) {
    lines.push(
      `STATE_VERSION goes DOWN ${was.state} -> ${now.state}: this build is older than the live one.`,
      "Every ship saved by the live build becomes UNAVAILABLE until a newer build goes out again.",
    );
  }
  return lines;
}

/**
 * The line `npm run release` puts in a release tag's message when you approve its game-version change there:
 * `Allow-Version-Change: staging from 125/114` (STATE_VERSION/MIN_STATE_VERSION before the change). The deploy guard
 * lets that tag through on `env` only while `env` still runs a build with exactly those versions.
 */
export function versionApprovalLine(env: DeployEnv, from: StateVersions): string {
  return `Allow-Version-Change: ${env} from ${from.state}/${from.min}`;
}

/** The versions a release tag's message approves changing away from on `env`, if it has the line for `env`. */
export function approvedVersionChange(tagMessage: string, env: DeployEnv): StateVersions | undefined {
  for (const line of tagMessage.split("\n")) {
    const m = /^Allow-Version-Change: (\S+) from (\d+)\/(\d+)\s*$/.exec(line.trim());
    if (m && m[1] === env) return { state: Number(m[2]), min: Number(m[3]) };
  }
  return undefined;
}

export const NO_CHANGES = "No gameplay changes in this release.";

/** Separates commits in the `git log` output that `changelogEntries` reads. */
export const COMMIT_SEPARATOR = "\u0000";

/**
 * The `Changelog:` lines from `git log --reverse --format=%B%x00` (full messages, NUL after each), in commit order.
 * A line starting with `Changelog:` counts wherever it sits in the message, not only in git's trailer block (the
 * message's last paragraph): commits with a blank line between `Changelog:` and `Co-Authored-By:` have it in the
 * second-to-last paragraph, where `%(trailers)` skips it. Indented lines right after it continue it, as in a trailer.
 */
export function changelogEntries(messages: string): string[] {
  const entries: string[] = [];
  for (const message of messages.split(COMMIT_SEPARATOR)) {
    const lines = message.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const match = /^Changelog:(.*)$/.exec(lines[i] ?? "");
      if (!match) continue;
      let text = (match[1] ?? "").trim();
      while (i + 1 < lines.length && /^[ \t]+\S/.test(lines[i + 1] ?? "")) text += ` ${(lines[++i] ?? "").trim()}`;
      if (text !== "") entries.push(text);
    }
  }
  return entries;
}

/**
 * The release notes from the commits since the previous release (`changelogEntries` input): one bullet per
 * `Changelog:` line, in commit order, text unchanged.
 */
export function releaseNotes(messages: string): string {
  const lines = changelogEntries(messages);
  return lines.length === 0 ? `${NO_CHANGES}\n` : `${lines.map((l) => `- ${l}`).join("\n")}\n`;
}

/** The `- ` bullets a release's patch-notes section starts from: one per `Changelog:` line. */
export function patchNotesBody(entries: readonly string[]): string {
  return entries.map((l) => `- ${l}`).join("\n");
}

/**
 * Why `body` can't be a release's patch-notes section (#720), or undefined if it can: it must have some text, and no
 * `#` or `##` heading, which would end the section early (`###` subheadings are fine).
 */
export function patchNotesBodyProblem(body: string): string | undefined {
  if (body.trim() === "") return "the notes are empty";
  if (/^#{1,2}[ \t]/m.test(body)) return "the notes have a # or ## heading; use ### for subheadings";
  return undefined;
}

/** One release's section for `wiki/src/content/docs/en/patch-notes.md` (#720). */
export function formatPatchNotesSection(tag: string, body: string): string {
  if (!isReleaseTag(tag)) throw new Error(`formatPatchNotesSection: not a release tag: ${tag}`);
  const problem = patchNotesBodyProblem(body);
  if (problem) throw new Error(`formatPatchNotesSection: ${problem}`);
  return `## ${tag}\n\n${body.trim()}`;
}

function sectionHeading(tag: string): RegExp {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^## ${escaped}[ \\t]*$`, "m");
}

/** Whether a patch-notes page already contains a `## <tag>` section. */
export function hasPatchNotesSection(page: string, tag: string): boolean {
  return sectionHeading(tag).test(page);
}

/** The text of a release's `## <tag>` section on a patch-notes page, without its heading, or undefined if none. */
export function patchNotesSection(page: string, tag: string): string | undefined {
  const match = sectionHeading(tag).exec(page);
  if (!match) return undefined;
  const rest = page.slice(match.index + match[0].length);
  const next = /^## /m.exec(rest);
  const body = (next ? rest.slice(0, next.index) : rest).trim();
  return body === "" ? undefined : body;
}

/**
 * Prepends a release's section right after the YAML frontmatter of `wiki/src/content/docs/en/patch-notes.md`,
 * newest first (#720). `notes` is the `Changelog:` lines, or the section's text as edited at `npm run release`.
 * Throws if the page lacks frontmatter or already has that release.
 */
export function prependPatchNotes(page: string, tag: string, notes: readonly string[] | string): string {
  if (hasPatchNotesSection(page, tag)) throw new Error(`patch-notes already has a section for ${tag}`);
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(page);
  if (!match) throw new Error("patch-notes page is missing YAML frontmatter");
  const frontmatter = match[0];
  const rest = page.slice(frontmatter.length).replace(/^\r?\n+/, "");
  const section = formatPatchNotesSection(tag, typeof notes === "string" ? notes : patchNotesBody(notes));
  return rest ? `${frontmatter}\n${section}\n\n${rest}` : `${frontmatter}\n${section}\n`;
}

/** What a deployment is running: the Worker version, its commit (`RULES_VERSION`) and its release tag, if any. */
export type Live = { versionId: string; rulesVersion?: string; tag?: string };

/** `wrangler deployments status --json` and `wrangler versions view <id> --json` → the live version. */
export function parseLive(status: unknown, view: unknown): Live | { problem: string } {
  const versions = (status as { versions?: { version_id: string }[] } | undefined)?.versions ?? [];
  if (versions.length !== 1) return { problem: `the live deployment is split across ${versions.length} versions` };
  const versionId = versions[0]!.version_id;
  const v = view as
    | { annotations?: Record<string, string>; resources?: { bindings?: { name: string; text?: string }[] } }
    | undefined;
  const rulesVersion = v?.resources?.bindings?.find((b) => b.name === "RULES_VERSION")?.text;
  const tag = v?.annotations?.["workers/tag"];
  return { versionId, ...(rulesVersion ? { rulesVersion } : {}), ...(tag ? { tag } : {}) };
}

function wranglerJson(env: DeployEnv, args: string[]): unknown {
  const r = spawnSync("npx", ["wrangler", ...args, "--env", env, "--json"], {
    cwd: SERVER_DIR,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.status !== 0) return undefined;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return undefined;
  }
}

/** The live version of `env`'s Worker, read with the caller's wrangler login (or CLOUDFLARE_API_TOKEN). */
export function readLive(env: DeployEnv): Live | { problem: string } {
  const status = wranglerJson(env, ["deployments", "status"]);
  if (!status) return { problem: "`wrangler deployments status` failed (not logged in, or nothing deployed yet)" };
  const versionId = (status as { versions?: { version_id: string }[] }).versions?.[0]?.version_id;
  const view = versionId ? wranglerJson(env, ["versions", "view", versionId]) : undefined;
  return parseLive(status, view);
}

/**
 * The editor command, made to block until the file is closed: VS Code and its forks return at once without --wait,
 * so the notes would be read back unedited and the file deleted under the open tab.
 */
export function waitingEditor(editor: string): string {
  const program = editor.trim().split(/\s+/)[0]?.split("/").pop() ?? "";
  if (!["code", "code-insiders", "codium", "cursor"].includes(program)) return editor;
  return /\s(--wait|-w)(\s|$)/.test(editor) ? editor : `${editor} --wait`;
}
