// The Release workflow's checks (.github/workflows/release.yml, #702, docs/ops/deploy.md "Releases"):
//
//   node tools/src/ops/release.ts check <tag>      a release tag: the date format, annotated, on origin/main
//   node tools/src/ops/release.ts notes <tag>      the GitHub Release notes: the Changelog: trailers since the last release
//   node tools/src/ops/release.ts live --env <env> the release that env is running (prints the tag), or why there is none
//   npm run release [-- <commit>] [--yes]          tag a commit on origin/main (default HEAD) with today's next release
//                                                  tag (YYYY.MM.DD, then .2, .3), show its notes, and push it after a yes
//
// Each exits non-zero with the reason on stderr when the answer is no.

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  changelogEntries,
  DEPLOY_ENVS,
  type DeployEnv,
  hasPatchNotesSection,
  isReleaseTag,
  nextReleaseTag,
  prependPatchNotes,
  previousRelease,
  readLive,
  releaseDay,
  releaseNotes,
} from "./releaseInfo.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const PATCH_NOTES_REL = "wiki/src/content/docs/en/patch-notes.md";
const PATCH_NOTES_PATH = resolve(ROOT, PATCH_NOTES_REL);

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

/** Raw `Changelog:` trailer log for `tag` on commit `rev`, since the previous release reachable from it. */
function trailerLogFor(rev: string, tag: string): string {
  const reachable = (git(["tag", "--merged", rev]) ?? "").split("\n").filter(Boolean);
  const prev = previousRelease(reachable, tag);
  const range = prev ? `${prev}..${rev}` : rev;
  const log = git(["log", "--reverse", range, "--format=%(trailers:key=Changelog,valueonly,unfold)"]);
  if (log === undefined) fail(`git log ${range} failed.`);
  return log;
}

/** Release notes for `tag` on commit `rev`: the Changelog: trailers since the previous release reachable from it. */
function notesFor(rev: string, tag: string): string {
  return releaseNotes(trailerLogFor(rev, tag));
}

function notes(tag: string): void {
  if (!tagCommit(tag)) fail(`no tag ${tag}.`);
  process.stdout.write(notesFor(`refs/tags/${tag}`, tag));
}

/** `npm run release [-- <commit>] [--yes]`: tag a commit on origin/main with today's next release tag and push it. */
async function tag(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { yes: { type: "boolean" } } });
  if (positionals.length > 1) fail("usage: npm run release [-- <commit>] [--yes]");
  if (git(["fetch", "--quiet", "--tags", "origin"]) === undefined) fail("git fetch origin failed.");
  const commit = git(["rev-parse", "--verify", "--quiet", `${positionals[0] ?? "HEAD"}^{commit}`])?.trim();
  if (!commit) fail(`no commit ${positionals[0]}.`);
  if (git(["merge-base", "--is-ancestor", commit, "origin/main"]) === undefined) {
    fail(`${commit} is not on origin/main. Push it to main first.`);
  }
  const next = nextReleaseTag((git(["tag", "--list", "20*"]) ?? "").split("\n").filter(Boolean), releaseDay(new Date()));
  const trailerLog = trailerLogFor(commit, next);
  const entries = changelogEntries(trailerLog);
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

  const subject = git(["log", "-1", "--format=%h %s", commit])?.trim();
  console.log(`Release ${next} on ${subject}\n\nNotes:\n${releaseNotes(trailerLog)}`);
  if (!values.yes) {
    if (!process.stdin.isTTY) fail("no terminal to confirm in: pass --yes.");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const prompt = needsPatchNotes
      ? `Commit patch notes and push ${next}? It deploys to staging. [y/N] `
      : `Push ${next}? It deploys to staging. [y/N] `;
    const answer = await rl.question(prompt);
    rl.close();
    if (answer.trim().toLowerCase() !== "y") fail("stopped; nothing was tagged.");
  }

  if (needsPatchNotes) {
    const updated = prependPatchNotes(readFileSync(PATCH_NOTES_PATH, "utf8"), next, entries);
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
    if (git(["tag", "-a", next, "-m", next, "HEAD"]) === undefined) {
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
    if (git(["tag", "-a", next, "-m", next, commit]) === undefined) fail(`git tag ${next} failed.`);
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
  fail("usage: release.ts check <tag> | notes <tag> | live --env <env> | tag [<commit>] [--yes]");
}
