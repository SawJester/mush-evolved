// `node tools/src/ops/deploy.ts --env <production|staging|test> [--tag <release>]`: the one deploy script, behind
// `npm run deploy:*` and the Release workflow (#702, docs/ops/deploy.md), so every environment deploys the same way:
// the deploy guard, the build, that environment's Tail Worker, its D1 migrations (before the Worker, d1-runbook.md),
// then the Worker with RULES_VERSION set to the commit and, for a release, the release tag on the Worker version
// (`wrangler deploy --tag`), so `wrangler deployments list` shows which release is live.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { DEPLOY_ENVS, type DeployEnv, hasPatchNotesSection, isReleaseTag } from "./releaseInfo.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const SERVER_DIR = resolve(ROOT, "server");
const PATCH_NOTES_PATH = resolve(ROOT, "wiki/src/content/docs/en/patch-notes.md");

const { values } = parseArgs({ options: { env: { type: "string" }, tag: { type: "string" } } });
const env = values.env as DeployEnv | undefined;
const tag = values.tag;
if (!env || !DEPLOY_ENVS.includes(env)) {
  console.error(`Usage: node tools/src/ops/deploy.ts --env <${DEPLOY_ENVS.join("|")}> [--tag <release tag>]`);
  process.exit(1);
}

function git(args: string[]): string | undefined {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return r.status === 0 ? r.stdout.trim() : undefined;
}

function step(cmd: string, args: string[], cwd = ROOT, extraEnv: Record<string, string> = {}): void {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) {
    console.error(`deploy: \`${[cmd, ...args].join(" ")}\` failed; stopping.`);
    process.exit(r.status ?? 1);
  }
}

// A release tag labels the Worker version, so it must describe exactly what is uploaded: the tagged commit, clean.
if (tag !== undefined) {
  if (!isReleaseTag(tag)) {
    console.error(`deploy: ${tag} is not a release tag (YYYY.MM.DD, then YYYY.MM.DD.2, .3, ...).`);
    process.exit(1);
  }
  const tagged = git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}^{commit}`]);
  if (!tagged) {
    console.error(`deploy: no tag ${tag} in this checkout.`);
    process.exit(1);
  }
  if (tagged !== git(["rev-parse", "HEAD"])) {
    console.error(`deploy: HEAD is not ${tag}. Check out the tag first.`);
    process.exit(1);
  }
  if (git(["status", "--porcelain", "--untracked-files=no"]) !== "") {
    console.error(`deploy: the working tree has uncommitted changes, so it is not exactly ${tag}.`);
    process.exit(1);
  }
}

const guard = spawnSync("node", ["tools/src/ops/deployGuard.ts", "--env", env, ...(tag ? ["--tag", tag] : [])], {
  cwd: ROOT,
  stdio: "inherit",
});
if (guard.status !== 0) {
  if (process.env.GITHUB_ACTIONS) {
    console.error(
      `In the Release workflow: \`gh variable set ALLOW_VERSION_CHANGE --body ${env}\`, re-run this job, then ` +
        "`gh variable delete ALLOW_VERSION_CHANGE` (docs/ops/deploy.md).",
    );
  }
  process.exit(guard.status ?? 1);
}

// The commit, `-dirty` with uncommitted changes. Not `git describe`, which names an annotated tag once one exists.
const head = git(["rev-parse", "HEAD"]);
if (!head) {
  console.error("deploy: `git rev-parse HEAD` failed; can't set RULES_VERSION.");
  process.exit(1);
}
const rulesVersion = git(["status", "--porcelain", "--untracked-files=no"]) === "" ? head : `${head}-dirty`;

const patchNotesRelease =
  tag !== undefined && existsSync(PATCH_NOTES_PATH) && hasPatchNotesSection(readFileSync(PATCH_NOTES_PATH, "utf8"), tag)
    ? tag
    : undefined;

// The client's build id must equal the server's, or every client sees a version mismatch (web/src/buildCheck.ts).
// RELEASE_TAG puts the release's name in the site nav's build line (web/src/site/SiteNav.tsx).
step("npm", ["run", "build"], ROOT, { RULES_VERSION: rulesVersion, ...(tag ? { RELEASE_TAG: tag } : {}) });
step("npx", ["wrangler", "deploy", "-c", "tail/wrangler.jsonc", "--env", env], SERVER_DIR);
step("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--remote", "--env", env], SERVER_DIR);
step(
  "npx",
  [
    "wrangler",
    "deploy",
    "--env",
    env,
    "--var",
    `RULES_VERSION:${rulesVersion}`,
    ...(patchNotesRelease ? ["--var", `PATCH_NOTES_RELEASE:${patchNotesRelease}`] : []),
    ...(tag ? ["--tag", tag] : []),
  ],
  SERVER_DIR,
);
console.log(tag ? `deploy: ${tag} (${rulesVersion}) is live on ${env}.` : `deploy: ${rulesVersion} is live on ${env}.`);
