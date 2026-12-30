// What the operator tools that call /admin/ routes share (retireShips.ts, staff.ts): where each deployment is and its
// ADMIN_TOKEN (server/src/adminRoutes.ts). `npm run init-admin-token` (initAdminToken.ts) sets the token up once.

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { devPorts } from "../dev/ports.ts";

export const SERVER_DIR = resolve(import.meta.dirname, "../../../server");
export const DEV_VARS = join(SERVER_DIR, ".dev.vars");
export const TOKEN_DIR = join(homedir(), ".config", "mush2");
export const ENVS = ["production", "staging", "test", "dev"] as const;
export type Target = (typeof ENVS)[number];

const URLS: Record<Exclude<Target, "dev">, string> = {
  production: "https://mush2-server.nearbearnearbear.workers.dev",
  staging: "https://mush2-server-staging.nearbearnearbear.workers.dev",
  test: "https://mush2-server-test.nearbearnearbear.workers.dev",
};

export const isTarget = (value: string | undefined): value is Target => ENVS.includes(value as Target);

export const tokenFile = (env: Target) => join(TOKEN_DIR, `admin-token-${env}`);

export function devVarsToken(): string | undefined {
  if (!existsSync(DEV_VARS)) return undefined;
  return readFileSync(DEV_VARS, "utf8").match(/^ADMIN_TOKEN\s*=\s*"?([^"\n]+)"?\s*$/m)?.[1];
}

/** The deployment's admin token, or undefined if it was never set up here. */
export function adminToken(env: Target): string | undefined {
  if (env === "dev") return devVarsToken();
  const file = tokenFile(env);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
}

export function adminBase(env: Target): string {
  return env === "dev" ? `http://localhost:${devPorts().server}` : URLS[env];
}

/** The deployment's admin token; exits with how to set it up when there is none. */
export function requireAdminToken(env: Target): string {
  const token = adminToken(env);
  if (token) return token;
  console.error(`No admin token for ${env}. Run: npm run init-admin-token -- --env ${env}`);
  process.exit(1);
}

/** Calls an /admin/ route with the deployment's token. */
export async function adminFetch(env: Target, path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<Response> {
  const token = requireAdminToken(env);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${adminBase(env)}${path}`, {
    method: init.method,
    headers,
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });
}

/** Why an /admin/ route answered 404. */
export const NOT_FOUND_HINT = " (no ADMIN_TOKEN on the server, or it predates this route: deploy, then npm run init-admin-token)";
