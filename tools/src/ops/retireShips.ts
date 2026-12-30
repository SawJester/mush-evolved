// `npm run retire-ships -- --env <test|staging|production|dev> [--yes]`: retires every running ship in that deployment
// (GameRoom.retire through `POST /admin/retire-ships`, server/src/adminRoutes.ts), as a MIN_STATE_VERSION bump would,
// without a deploy. Players aboard go back to the lobby, free to board, and the next join launches a new ship. Each
// ship's record stays for its replay.
//
// Needs the deployment's admin token: `npm run init-admin-token` (initAdminToken.ts) sets it up once.

import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { adminFetch, ENVS, isTarget, NOT_FOUND_HINT, requireAdminToken, type Target } from "./adminClient.ts";

const { values } = parseArgs({ options: { env: { type: "string" }, yes: { type: "boolean" } } });
const envArg = values.env;
if (!isTarget(envArg)) {
  console.error(`Usage: npm run retire-ships -- --env <${ENVS.join("|")}> [--yes]`);
  process.exit(1);
}
const env: Target = envArg;

async function retire(): Promise<void> {
  requireAdminToken(env);
  if (!values.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`Retire every running ship on ${env}? Players aboard go back to the lobby. [y/N] `);
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) {
      console.log("Nothing done.");
      return;
    }
  }
  const res = await adminFetch(env, "/admin/retire-ships", { method: "POST" });
  if (!res.ok) {
    const hint = res.status === 404 ? NOT_FOUND_HINT : "";
    console.error(`${env}: HTTP ${res.status}${hint}`);
    process.exit(1);
  }
  const { retired, skipped, failed } = (await res.json()) as {
    retired: string[];
    skipped: string[];
    failed: { roomId: string; errorName: string; message?: string }[];
  };
  console.log(`${env}: retired ${retired.length}, not running ${skipped.length}, failed ${failed.length}`);
  for (const id of retired) console.log(`  retired ${id}`);
  for (const f of failed) console.log(`  FAILED  ${f.roomId}: ${f.errorName}${f.message ? `: ${f.message}` : ""} (run again to retry)`);
  if (failed.length > 0) process.exit(1);
}

await retire();
