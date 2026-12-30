// `npm run staff -- --env <test|staging|production|dev> <command>`: staff roles (#352) as the operator, through the
// ADMIN_TOKEN routes (server/src/adminRoutes.ts). The only way an admin is made: admins grant moderators on the staff
// page, but never admins. Every command is audited in the deployment's `staff_audit` table with no actor (the operator).
//
//   list                                     every active staff grant
//   grant  <name> <admin|moderator> [--reason <text>]
//   revoke <name> <admin|moderator> --reason <text>     at once, with no vote; never the last admin
//   audit  [--actor <name|operator>] [--target <name|id>] [--room <id>] [--action <action>] [--include-listed] [--limit <n>] [--before <cursor>]
//   appeals [--resolved] [--cursor <next>]              open appeals, oldest first (or resolved ones, newest first) (#662)
//   resolve-appeal <id> <accept|reject> [--note <text>] [--keep-disqualifications]
//                                            for an appeal no other moderator can resolve; the player sees the note
//
// <name> is the account's display name (any case). The token is the one `npm run retire-ships -- --init` set up.

import { parseArgs } from "node:util";
import type { StaffAppealEntry, StaffAuditEntry } from "@mush2/shared";
import { adminFetch, ENVS, isTarget, NOT_FOUND_HINT, type Target } from "./adminClient.ts";

const USAGE = `Usage: npm run staff -- --env <${ENVS.join("|")}> list
       npm run staff -- --env <env> grant <name> <admin|moderator> [--reason <text>]
       npm run staff -- --env <env> revoke <name> <admin|moderator> --reason <text>
       npm run staff -- --env <env> audit [--actor <name|operator>] [--target <name|id>] [--room <id>] [--action <action>] [--include-listed] [--limit <n>] [--before <cursor>]
       npm run staff -- --env <env> appeals [--resolved] [--cursor <next>]
       npm run staff -- --env <env> resolve-appeal <id> <accept|reject> [--note <text>] [--keep-disqualifications]`;

const { values, positionals } = parseArgs({
  options: {
    env: { type: "string" },
    reason: { type: "string" },
    actor: { type: "string" },
    target: { type: "string" },
    room: { type: "string" },
    action: { type: "string" },
    "include-listed": { type: "boolean" },
    limit: { type: "string" },
    before: { type: "string" },
    resolved: { type: "boolean" },
    cursor: { type: "string" },
    note: { type: "string" },
    "keep-disqualifications": { type: "boolean" },
  },
  allowPositionals: true,
});
const envArg = values.env;
const [command, name, role] = positionals;
if (!isTarget(envArg) || !command) {
  console.error(USAGE);
  process.exit(1);
}
const env: Target = envArg;

async function call(path: string, method: "GET" | "POST", body?: unknown): Promise<unknown> {
  const res = await adminFetch(env, path, { method, body });
  if (res.status === 404 || res.status === 401) {
    console.error(`${env}: HTTP ${res.status}${res.status === 404 ? NOT_FOUND_HINT : " (wrong token)"}`);
    process.exit(1);
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    console.error(`${env}: HTTP ${res.status}: ${text.slice(0, 200)}`);
    process.exit(1);
  }
  if (!res.ok) {
    console.error(`${env}: refused: ${JSON.stringify(json)}`);
    process.exit(1);
  }
  return json;
}

if (command === "list") {
  const { grants } = (await call("/admin/staff", "GET")) as {
    grants: { role: string; displayName: string; grantedAt: number; grantedBy: string | null; revokeVotes: string[] }[];
  };
  if (grants.length === 0) console.log(`${env}: no staff`);
  for (const g of grants) {
    const votes = g.revokeVotes.length ? `, votes to revoke: ${g.revokeVotes.join(", ")}` : "";
    console.log(`${g.role.padEnd(9)} ${g.displayName} (since ${new Date(g.grantedAt).toISOString().slice(0, 10)}, by ${g.grantedBy ?? "operator"}${votes})`);
  }
} else if (command === "audit") {
  const params = new URLSearchParams();
  if (values.actor) params.set("actor", values.actor);
  if (values.target) params.set("target", values.target);
  if (values.room) params.set("room", values.room);
  if (values.action) params.set("action", values.action);
  if (values["include-listed"]) params.set("includeListed", "1");
  if (values.limit) params.set("limit", values.limit);
  if (values.before) params.set("before", values.before);
  const qs = params.toString();
  const { entries, next } = (await call(`/admin/staff/audit${qs ? `?${qs}` : ""}`, "GET")) as {
    entries: StaffAuditEntry[];
    next: string | null;
  };
  if (entries.length === 0) console.log(`${env}: no audit entries`);
  for (const e of entries) {
    const time = new Date(e.at).toISOString().replace(/\.\d{3}Z$/, "Z");
    const actor = e.actorName ?? e.actorId ?? "operator";
    const parts = [time, actor, e.action, e.outcome];
    if (e.targetAccountName || e.targetAccount) parts.push(`target=${e.targetAccountName ?? e.targetAccount}`);
    if (e.targetRoom) parts.push(`room=${e.targetRoom}`);
    if (e.detail) parts.push(`detail=${e.detail}`);
    console.log(parts.join("  "));
  }
  if (next) console.log(`next: --before ${next}`);
} else if (command === "appeals") {
  const params = new URLSearchParams({ show: values.resolved ? "resolved" : "open" });
  if (values.cursor) params.set("cursor", values.cursor);
  const { appeals, names, next } = (await call(`/admin/staff/appeals?${params}`, "GET")) as {
    appeals: StaffAppealEntry[];
    names: Record<string, string>;
    next: number | null;
  };
  const nameOf = (id: string | null, missing: string) => (id === null ? missing : (names[id] ?? id));
  if (appeals.length === 0) console.log(`${env}: no appeals`);
  for (const a of appeals) {
    const sent = new Date(a.createdAt).toISOString().slice(0, 10);
    const { kind, ruleCode, issuedBy } = a.sanction;
    console.log(`#${a.id}  ${a.status}  ${sent}  ${nameOf(a.accountId, "deleted account")}: ${kind} (${ruleCode}) by ${nameOf(issuedBy, "operator")}`);
    console.log(`  ${a.message.replaceAll("\n", "\n  ")}`);
  }
  if (next !== null) console.log(`next: --cursor ${next}`);
} else if (command === "resolve-appeal" && name && (role === "accept" || role === "reject")) {
  const { outcome } = (await call(`/admin/staff/appeals/${encodeURIComponent(name)}/resolve`, "POST", {
    decision: role,
    note: values.note,
    reverseDisqualifications: !values["keep-disqualifications"],
  })) as { outcome: string };
  console.log(`${env}: ${outcome}`);
} else if ((command === "grant" || command === "revoke") && name && role) {
  if (command === "revoke" && !values.reason) {
    console.error("revoke needs --reason");
    process.exit(1);
  }
  const { outcome } = (await call(`/admin/staff/${command}`, "POST", { name, role, reason: values.reason })) as { outcome: string };
  console.log(`${env}: ${outcome}`);
} else {
  console.error(USAGE);
  process.exit(1);
}
