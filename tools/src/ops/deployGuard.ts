// `node tools/src/ops/deployGuard.ts --env <production|staging|test>`: runs first in every deploy (deploy.ts). Compares
// STATE_VERSION and MIN_STATE_VERSION (shared/src/normalizeState.ts) in the build going out against the build live on
// that Worker (its RULES_VERSION commit, read with `wrangler versions view`). When either moves, it prints a large
// warning and stops unless you type the environment's name. Without a terminal (CI) it stops unless
// ALLOW_VERSION_CHANGE is set to the environment's name, or `--tag` names a release whose message approves this exact
// change for this environment (the Allow-Version-Change line `npm run release` adds). See docs/ops/deploy.md, "Live
// games across deploys".

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  approvedVersionChange,
  DEPLOY_ENVS,
  type DeployEnv,
  readLive,
  type StateVersions,
  stateVersionChanges,
  stateVersionsIn,
} from "./releaseInfo.ts";

const ROOT = resolve(import.meta.dirname, "../../..");
const NORMALIZE = "shared/src/normalizeState.ts";

const { values } = parseArgs({ options: { env: { type: "string" }, tag: { type: "string" } } });
const env = values.env as DeployEnv | undefined;
if (!env || !DEPLOY_ENVS.includes(env)) {
  console.error(`Usage: node tools/src/ops/deployGuard.ts --env <${DEPLOY_ENVS.join("|")}> [--tag <release tag>]`);
  process.exit(1);
}

function run(cmd: string, args: string[], cwd = ROOT): { ok: boolean; out: string } {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return { ok: r.status === 0, out: r.stdout ?? "" };
}

/** The live build's RULES_VERSION (`<commit>` or `<commit>-dirty`), or a reason it couldn't be read. */
function liveRulesVersion(): { version: string } | { problem: string } {
  const live = readLive(env!);
  if ("problem" in live) return live;
  return live.rulesVersion ? { version: live.rulesVersion } : { problem: "the live version has no RULES_VERSION" };
}

/** normalizeState.ts at `commit`, fetching that one commit if this checkout lacks it (CI clones shallow). */
function sourceAt(commit: string): string | undefined {
  const path = `${commit}:${NORMALIZE}`;
  let r = run("git", ["show", path]);
  if (!r.ok) {
    run("git", ["fetch", "--quiet", "--depth=1", "origin", commit]);
    r = run("git", ["show", path]);
  }
  return r.ok ? r.out : undefined;
}

const outgoing = stateVersionsIn(readFileSync(resolve(ROOT, NORMALIZE), "utf8"));
if (!outgoing) {
  console.error(`deploy guard: can't find STATE_VERSION and MIN_STATE_VERSION in ${NORMALIZE}; update deployGuard.ts.`);
  process.exit(1);
}

const warnings: string[] = [];
let was: StateVersions | undefined;
const live = liveRulesVersion();
if ("problem" in live) {
  warnings.push(`Can't tell what is live on ${env}: ${live.problem}.`, "This deploy may change the game version unchecked.");
} else {
  const commit = live.version.replace(/-dirty$/, "");
  const before = /^[0-9a-f]{7,40}$/.test(commit) ? sourceAt(commit) : undefined;
  was = before ? stateVersionsIn(before) : undefined;
  if (!was) {
    warnings.push(`Can't read ${NORMALIZE} at the live commit ${live.version}.`, "This deploy may change the game version unchecked.");
  } else {
    warnings.push(...stateVersionChanges(was, outgoing, env));
    if (warnings.length > 0 && live.version.endsWith("-dirty")) {
      warnings.push(`(The live build ${live.version} was deployed from uncommitted changes, so it may differ from that commit.)`);
    }
  }
}

if (warnings.length === 0) {
  console.log(`deploy guard: game version unchanged on ${env} (STATE_VERSION ${outgoing.state}, MIN_STATE_VERSION ${outgoing.min}).`);
  process.exit(0);
}

const RED = process.stderr.isTTY ? "\x1b[1;97;41m" : "";
const BOLD = process.stderr.isTTY ? "\x1b[1;91m" : "";
const RESET = process.stderr.isTTY ? "\x1b[0m" : "";
const bar = "!".repeat(78);
const banner = [
  "",
  `${RED}${bar}${RESET}`,
  `${RED}${`  GAME VERSION CHANGE: deploy to ${env.toUpperCase()}`.padEnd(78)}${RESET}`,
  `${RED}${bar}${RESET}`,
  "",
  ...warnings.map((w) => `${BOLD}  ${w}${RESET}`),
  "",
  `${RED}${bar}${RESET}`,
  "",
].join("\n");
console.error(banner);

if (process.env.ALLOW_VERSION_CHANGE === env) {
  console.error(`ALLOW_VERSION_CHANGE=${env} is set: deploying.`);
  process.exit(0);
}
// Approved at `npm run release`, for exactly this starting point: if env runs something else, the approval doesn't fit.
const tagMessage = values.tag
  ? spawnSync("git", ["tag", "--list", "--format=%(contents)", values.tag], { cwd: ROOT, encoding: "utf8" }).stdout
  : "";
const approved = tagMessage ? approvedVersionChange(tagMessage, env) : undefined;
if (approved && was && approved.state === was.state && approved.min === was.min) {
  console.error(`${values.tag} was approved for this change on ${env} at \`npm run release\`: deploying.`);
  process.exit(0);
}
if (approved) {
  console.error(
    `${values.tag} approves a change from ${approved.state}/${approved.min} on ${env}, but ${env} runs ` +
      `${was ? `${was.state}/${was.min}` : "a build the guard can't read"}; that approval doesn't cover this deploy.`,
  );
}
if (!process.stdin.isTTY) {
  console.error(`Deploy stopped. No terminal to confirm in: set ALLOW_VERSION_CHANGE=${env} to deploy anyway.`);
  process.exit(1);
}
const rl = createInterface({ input: process.stdin, output: process.stderr });
const answer = await rl.question(`Type ${BOLD}${env}${RESET} to deploy anyway, anything else to stop: `);
rl.close();
if (answer.trim() !== env) {
  console.error("Deploy stopped. Nothing was built, migrated or uploaded.");
  process.exit(1);
}
console.error("Confirmed: deploying.");
