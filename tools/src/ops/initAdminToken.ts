// `npm run init-admin-token -- --env <test|staging|production|dev>`: sets a deployment up once for the operator tools
// that call its /admin/ routes (retireShips.ts, staff.ts). It makes a random token, stores it as the Worker's
// `ADMIN_TOKEN` secret (`wrangler secret put`, with your own wrangler login) and keeps a copy in ~/.config/mush2/ for
// those tools. Running it again replaces the token. For `dev` it adds the token to server/.dev.vars instead, unless
// there is one already; restart `npm run dev` after. A deployment that was never set up has no /admin/ routes.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEV_VARS, devVarsToken, ENVS, isTarget, SERVER_DIR, type Target, TOKEN_DIR, tokenFile } from "./adminClient.ts";

function initDev(token: string): void {
  if (devVarsToken()) {
    console.error("server/.dev.vars already has ADMIN_TOKEN.");
    process.exit(1);
  }
  const current = existsSync(DEV_VARS) ? readFileSync(DEV_VARS, "utf8") : "";
  const needsNewline = current !== "" && !current.endsWith("\n");
  const separator = needsNewline ? "\n" : "";
  appendFileSync(DEV_VARS, `${separator}ADMIN_TOKEN=${token}\n`);
  console.log("Wrote ADMIN_TOKEN to server/.dev.vars. Restart `npm run dev` to load it.");
}

function initDeployment(env: Exclude<Target, "dev">, token: string): void {
  // Every deployment is a named environment in wrangler.jsonc (the top level is local dev).
  const args = ["wrangler", "secret", "put", "ADMIN_TOKEN", "--env", env];
  const run = spawnSync("npx", args, { cwd: SERVER_DIR, input: token, stdio: ["pipe", "inherit", "inherit"] });
  if (run.status !== 0) process.exit(run.status ?? 1);
  const file = tokenFile(env);
  mkdirSync(TOKEN_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(file, `${token}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  console.log(`Set ADMIN_TOKEN on ${env} and saved it to ${file}.`);
}

const { values } = parseArgs({ options: { env: { type: "string" } } });
const env = values.env;
if (!isTarget(env)) {
  console.error(`Usage: npm run init-admin-token -- --env <${ENVS.join("|")}>`);
  process.exit(1);
}
const token = randomBytes(32).toString("base64url");
if (env === "dev") initDev(token);
else initDeployment(env, token);
