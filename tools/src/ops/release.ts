// The Release workflow's checks (.github/workflows/release.yml, #702, docs/ops/deploy.md "Releases"):
//
//   node tools/src/ops/release.ts check <tag>      a release tag: the date format, annotated, on origin/main
//   node tools/src/ops/release.ts notes <tag>      the GitHub Release notes: the Changelog: lines since the last release
//   node tools/src/ops/release.ts live --env <env> the release that env is running (prints the tag), or why there is none
//   npm run release [-- <commit>] [--yes] [--allow-version-change]
//                                                  tag a commit on origin/main (default HEAD) with today's next release
//                                                  tag (YYYY.MM.DD, then .2, .3), show its notes, and push it after a yes
//                                                  (answer e to edit the patch notes in $VISUAL or $EDITOR first). Claude
//                                                  sorts the notes into sections and merges lines about the same change
//                                                  (organizeNotes.ts; answer r for the plain list). If
//                                                  STATE_VERSION or MIN_STATE_VERSION moved since the previous release,
//                                                  it asks first and records the approval in the tag, so the staging
//                                                  deploy doesn't stop at the deploy guard.
//
// Each exits non-zero with the reason on stderr when the answer is no.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { mergeReport, organizedBody, organizeNotes } from "./organizeNotes.ts";
import {
  changelogEntries,
  DEPLOY_ENVS,
  type DeployEnv,
  hasPatchNotesSection,
  isReleaseTag,
  nextReleaseTag,
  patchNotesBody,
  patchNotesBodyProblem,
  patchNotesSection,
  prependPatchNotes,
  previousRelease,
  readLive,
  releaseDay,
  releaseNotes,
  stateVersionChanges,
  stateVersionsIn,
  versionApprovalLine,
  waitingEditor,
} from "./releaseInfo.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const PATCH_NOTES_REL = "wiki/src/content/docs/en/patch-notes.md";
const PATCH_NOTES_PATH = resolve(ROOT, PATCH_NOTES_REL);
const NORMALIZE_REL = "shared/src/normalizeState.ts";

function git(args: string[]): string | undefined {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return r.status === 0 ? r.stdout : undefined;
}

function fail(message: string): never {
  console.error(`release: ${message}`);
  process.exit(1);
}

/** The commit a tag points at, or undefined if there is no such tag. */
function tagCommit(tag: string): string | undefined {
  return git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`])?.trim();
}

function check(tag: string): void {
  if (!isReleaseTag(tag)) fail(`${tag} is not a release tag (YYYY.MM.DD, then YYYY.MM.DD.2, .3, ...).`);
  const commit = tagCommit(tag);
  if (!commit) fail(`no tag ${tag}.`);
  if (git(["cat-file", "-t", `refs/tags/${tag}`])?.trim() !== "tag") {
    fail(`${tag} is a lightweight tag. A release is an annotated tag: git tag -a ${tag} -m ${tag}.`);
  }
  if (git(["merge-base", "--is-ancestor", commit, "origin/main"]) === undefined) {
    fail(`${tag} (${commit}) is not on origin/main.`);
  }
  console.log(`release: ${tag} is a release tag on main (${commit}).`);
}

/** The release before `tag` that is reachable from commit `rev`, if any. */
function previousReleaseFor(rev: string, tag: string): string | undefined {
  return previousRelease((git(["tag", "--merged", rev]) ?? "").split("\n").filter(Boolean), tag);
}

/** Full commit messages (oldest first, NUL-separated) for `tag` on commit `rev`, since the previous release reachable from it. */
function messagesFor(rev: string, tag: string): string {
  const prev = previousReleaseFor(rev, tag);
  const range = prev ? `${prev}..${rev}` : rev;
  const log = git(["log", "--reverse", range, "--format=%B%x00"]);
  if (log === undefined) fail(`git log ${range} failed.`);
  return log;
}

/** Release notes for `tag` on commit `rev`: the Changelog: lines since the previous release reachable from it. */
function notesFor(rev: string, tag: string): string {
  return releaseNotes(messagesFor(rev, tag));
}

/**
 * The GitHub Release notes: the tag's section of the patch-notes page as committed at the tag (which has any edits
 * made at `npm run release`), or else the Changelog: lines.
 */
function notes(tag: string): void {
  if (!tagCommit(tag)) fail(`no tag ${tag}.`);
  const page = git(["show", `refs/tags/${tag}:${PATCH_NOTES_REL}`]);
  const section = page === undefined ? undefined : patchNotesSection(page, tag);
  process.stdout.write(section === undefined ? notesFor(`refs/tags/${tag}`, tag) : `${section}\n`);
}

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim().toLowerCase();
}

/** Opens `body` in $VISUAL or $EDITOR (nano if neither is set) and returns the saved text, or undefined if the editor failed. */
function editNotes(tag: string, body: string): string | undefined {
  const dir = mkdtempSync(join(tmpdir(), "release-notes-"));
  const file = join(dir, `${tag}.md`);
  try {
    writeFileSync(file, `${body}\n`, "utf8");
    const editor = waitingEditor(process.env.VISUAL || process.env.EDITOR || "nano");
    // Through a shell so an editor with arguments ("code --wait") works; the path goes in by env, not quoting.
    const r = spawnSync(`${editor} "$RELEASE_NOTES_FILE"`, {
      shell: true,
      stdio: "inherit",
      env: { ...process.env, RELEASE_NOTES_FILE: file },
    });
    if (r.status !== 0) {
      console.error(`release: ${editor} exited with ${r.status ?? r.signal}; the notes are unchanged.`);
      return undefined;
    }
    return readFileSync(file, "utf8").trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `npm run release [-- <commit>] [--yes]`: tag a commit on origin/main with today's next release tag and push it. */
async function tag(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { yes: { type: "boolean" }, "allow-version-change": { type: "boolean" } },
  });
  if (positionals.length > 1) fail("usage: npm run release [-- <commit>] [--yes] [--allow-version-change]");
  if (git(["fetch", "--quiet", "--tags", "origin"]) === undefined) fail("git fetch origin failed.");
  const commit = git(["rev-parse", "--verify", "--quiet", `${positionals[0] ?? "HEAD"}^{commit}`])?.trim();
  if (!commit) fail(`no commit ${positionals[0]}.`);
  if (git(["merge-base", "--is-ancestor", commit, "origin/main"]) === undefined) {
    fail(`${commit} is not on origin/main. Push it to main first.`);
  }
  const next = nextReleaseTag((git(["tag", "--list", "20*"]) ?? "").split("\n").filter(Boolean), releaseDay(new Date()));
  const messages = messagesFor(commit, next);
  const entries = changelogEntries(messages);
  const needsPatchNotes = entries.length > 0;

  if (needsPatchNotes) {
    const originMain = git(["rev-parse", "--verify", "--quiet", "origin/main^{commit}"])?.trim();
    const head = git(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])?.trim();
    const branch = git(["symbolic-ref", "--quiet", "--short", "HEAD"])?.trim();
    if (commit !== originMain) {
      fail("cannot add patch notes to an older commit; release origin/main (or tag a commit with no Changelog trailers).");
    }
    if (branch !== "main" || head !== originMain) {
      fail("check out main at origin/main before releasing with patch notes.");
    }
    if (git(["diff", "--cached", "--quiet"]) === undefined) {
      fail("staged changes are present; commit or unstage them before releasing with patch notes.");
    }
    if (git(["diff", "--quiet", "--", PATCH_NOTES_REL]) === undefined) {
      fail(`${PATCH_NOTES_REL} has unstaged changes; commit or revert them first.`);
    }
    if (hasPatchNotesSection(readFileSync(PATCH_NOTES_PATH, "utf8"), next)) {
      fail(`${PATCH_NOTES_REL} already has a section for ${next}.`);
    }
  }

  // A game-version change since the previous release (what staging normally runs) would stop the staging deploy at the
  // deploy guard. Ask now and record the yes in the tag, which the guard accepts while staging still runs those versions.
  let tagMessage = next;
  const prev = previousReleaseFor(commit, next);
  const was = prev ? stateVersionsIn(git(["show", `refs/tags/${prev}:${NORMALIZE_REL}`]) ?? "") : undefined;
  const now = stateVersionsIn(git(["show", `${commit}:${NORMALIZE_REL}`]) ?? "");
  const changes = was && now ? stateVersionChanges(was, now, "staging") : [];
  if (prev && (!was || !now)) {
    console.log(`Can't compare ${NORMALIZE_REL} with ${prev}; the deploy guard checks it against staging when it deploys.\n`);
  }
  if (was && changes.length > 0) {
    console.log(`GAME VERSION CHANGE since ${prev}:\n${changes.map((c) => `  ${c}`).join("\n")}\n`);
    if (!values["allow-version-change"]) {
      if (values.yes || !process.stdin.isTTY) fail("this release changes the game version: pass --allow-version-change to allow it.");
      if ((await ask("Type staging to allow this change on staging, anything else to stop: ")) !== "staging") {
        fail("stopped; nothing was tagged.");
      }
    }
    tagMessage = `${next}\n\n${versionApprovalLine("staging", was)}`;
  }

  // The patch-notes section's text, which `e` lets you edit; the GitHub Release reads it back from the tag.
  const plainBody = patchNotesBody(entries);
  let body = plainBody;
  const subject = git(["log", "-1", "--format=%h %s", commit])?.trim();
  console.log(`Release ${next} on ${subject}\n`);
  let merged = "";
  // One line has nothing to sort or merge, and without a terminal or --yes this stops below.
  if (entries.length > 1 && (values.yes || process.stdin.isTTY)) {
    console.log(`Asking Claude to organize ${entries.length} changes...\n`);
    const organized = organizeNotes(entries);
    if ("problem" in organized) {
      console.log(`Couldn't organize the notes (${organized.problem}); using the plain list.\n`);
    } else {
      body = organizedBody(organized);
      merged = mergeReport(organized, entries);
    }
  }
  console.log(`Notes:\n${needsPatchNotes ? `${body}\n` : releaseNotes(messages)}`);
  if (merged) console.log(`Merged:\n${merged}\n`);
  if (!values.yes) {
    if (!process.stdin.isTTY) fail("no terminal to confirm in: pass --yes.");
    for (;;) {
      const answer = needsPatchNotes
        ? await ask(`Commit patch notes and push ${next}? It deploys to staging. [y/N, e to edit the notes${body === plainBody ? "" : ", r for the plain list"}] `)
        : await ask(`Push ${next}? It deploys to staging. [y/N] `);
      if (needsPatchNotes && answer === "e") {
        body = editNotes(next, body) ?? body;
        const problem = patchNotesBodyProblem(body);
        console.log(problem ? `\nCan't use these notes: ${problem}. Answer e to fix them.\n` : `\nNotes:\n${body}\n`);
        continue;
      }
      if (needsPatchNotes && answer === "r") {
        body = plainBody;
        console.log(`\nNotes:\n${body}\n`);
        continue;
      }
      if (answer !== "y") fail("stopped; nothing was tagged.");
      const problem = needsPatchNotes ? patchNotesBodyProblem(body) : undefined;
      if (!problem) break;
      console.log(`Can't use these notes: ${problem}. Answer e to fix them.`);
    }
  }

  if (needsPatchNotes) {
    const updated = prependPatchNotes(readFileSync(PATCH_NOTES_PATH, "utf8"), next, body);
    writeFileSync(PATCH_NOTES_PATH, updated, "utf8");
    if (git(["add", "--", PATCH_NOTES_REL]) === undefined) {
      git(["checkout", "--", PATCH_NOTES_REL]);
      fail(`git add ${PATCH_NOTES_REL} failed.`);
    }
    if (git(["commit", "-m", `Add patch notes for ${next}`]) === undefined) {
      git(["reset", "--", PATCH_NOTES_REL]);
      git(["checkout", "--", PATCH_NOTES_REL]);
      fail(`git commit for ${next} patch notes failed.`);
    }
    if (git(["tag", "-a", next, "-m", tagMessage, "HEAD"]) === undefined) {
      git(["reset", "--mixed", "HEAD~1"]);
      git(["checkout", "--", PATCH_NOTES_REL]);
      fail(`git tag ${next} failed.`);
    }
    if (git(["push", "--quiet", "--atomic", "origin", "main", `refs/tags/${next}`]) === undefined) {
      git(["tag", "-d", next]);
      git(["reset", "--mixed", "HEAD~1"]);
      git(["checkout", "--", PATCH_NOTES_REL]);
      fail(`git push of main and ${next} failed; the local commit and tag were removed.`);
    }
  } else {
    if (git(["tag", "-a", next, "-m", tagMessage, commit]) === undefined) fail(`git tag ${next} failed.`);
    if (git(["push", "--quiet", "origin", `refs/tags/${next}`]) === undefined) {
      git(["tag", "-d", next]);
      fail(`git push of ${next} failed; the local tag was removed.`);
    }
  }
  console.log(`Pushed ${next}. The Release workflow deploys it to staging: gh run list --workflow Release`);
}

function live(env: DeployEnv): void {
  const found = readLive(env);
  if ("problem" in found) fail(`can't tell what ${env} is running: ${found.problem}.`);
  const tag = found.tag;
  if (!tag || !isReleaseTag(tag)) {
    fail(`${env}'s live version ${found.versionId} has no release tag. Deploy a release to ${env} first (push a release tag).`);
  }
  const commit = tagCommit(tag);
  if (!commit) fail(`${env} runs ${tag}, but there is no such tag in the repository.`);
  if (found.rulesVersion !== commit) {
    fail(`${env} runs ${tag}, but its RULES_VERSION ${found.rulesVersion ?? "(none)"} is not that tag's commit ${commit}.`);
  }
  console.error(`release: ${env} runs ${tag} (${commit}).`);
  console.log(tag);
}

const [command, arg] = process.argv.slice(2);
if (command === "check" && arg) check(arg);
else if (command === "notes" && arg) notes(arg);
else if (command === "tag") await tag(process.argv.slice(3));
else if (command === "live") {
  const { values } = parseArgs({ args: process.argv.slice(3), options: { env: { type: "string" } } });
  const env = values.env as DeployEnv | undefined;
  if (!env || !DEPLOY_ENVS.includes(env)) fail(`usage: release.ts live --env <${DEPLOY_ENVS.join("|")}>`);
  live(env);
} else {
  fail("usage: release.ts check <tag> | notes <tag> | live --env <env> | tag [<commit>] [--yes] [--allow-version-change]");
}
