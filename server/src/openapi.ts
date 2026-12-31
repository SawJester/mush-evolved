// The site API's OpenAPI 3.1 document and its docs page (#324), at /api/openapi.json and /api/docs.
//
// Served only where cheats are on (`ALLOW_CHEATS`: `npm run dev` and the test deployment, owner 2026-10-31);
// production and staging answer 404, as for any unknown path. The API isn't secret (the client calls it), but a
// public "try it" page invites traffic the rate limits then have to absorb.
//
// The bodies come from apiSchemas.ts through zod's own JSON Schema output (OpenAPI 3.1 schemas are JSON Schema). The
// paths are written out here; a test checks that they are exactly auth.ts's routes. The page is Scalar's, which
// loads its script from a CDN (pinned below), so securityHeaders.ts gives HTML answers only `frame-ancestors`, no
// script policy.

import { AUTH_PROVIDERS, LOBBY_LANGUAGES, REPORT_SORTS, REPORT_STATUSES } from "@mush2/shared";
import { Scalar } from "@scalar/hono-api-reference";
import type { Context, Env as HonoEnv } from "hono";
import * as z from "zod";
import {
  apiSchemas,
  FinishedGameEndSchema,
  GameEndConflictSchema,
  FinishedGameSchema,
  FinishedGameStatsSchema,
  FinishedGamesResponseSchema,
  PublicProfileSchema,
  WatchableShipsResponseSchema,
  InvalidCursorSchema,
  LogoutResponseSchema,
  MarkNotificationsReadRequestSchema,
  MarkNotificationsReadResponseSchema,
  MeResponseSchema,
  NameRequestSchema,
  NotFoundSchema,
  NotReadySchema,
  NotificationsResponseSchema,
  PostSetupRequestSchema,
  PostSetupResponseSchema,
  StaffIssueSanctionRequestSchema,
  StaffIssueSanctionResponseSchema,
  StaffCheckDiscordRequestSchema,
  StaffCheckDiscordResponseSchema,
  StaffPlayerResponseSchema,
  StaffPlayerSearchResponseSchema,
  StaffRetryRoomResponseSchema,
  StaffRevokeSanctionRequestSchema,
  StaffRevokeSanctionResponseSchema,
  RateLimitedSchema,
  AcknowledgeWarningResponseSchema,
  AppealSanctionRequestSchema,
  AppealSanctionResponseSchema,
  StaffDisqualifyRequestSchema,
  StaffDisqualifyResponseSchema,
  StaffGameResponseSchema,
  StaffReverseDisqualificationRequestSchema,
  StaffReverseDisqualificationResponseSchema,
  StaffAppealsResponseSchema,
  StaffResolveAppealRequestSchema,
  StaffResolveAppealResponseSchema,
  StaffCloseReportsRequestSchema,
  StaffCloseReportsResponseSchema,
  StaffReportGroupResponseSchema,
  StaffReportsResponseSchema,
  MySanctionsResponseSchema,
  SiteBannedSchema,
  RenameResponseSchema,
  DoubleMushOddsRequestSchema,
  DoubleMushOddsResponseSchema,
  ReplayChatSchema,
  ReplayChunkSchema,
  ReplayIndexSchema,
  ReportSeatsResponseSchema,
  SetupListResponseSchema,
  SetupLookupResponseSchema,
  SignupResponseSchema,
  StaffAuditResponseSchema,
  StaffGrantRequestSchema,
  StaffGrantResponseSchema,
  StaffListResponseSchema,
  StaffRetiredShipsResponseSchema,
  StaffRetireShipRequestSchema,
  StaffRetireShipResponseSchema,
  StaffRevokeRequestSchema,
  StaffRevokeResponseSchema,
  StaffShipsResponseSchema,
  SubmitReportRequestSchema,
  SubmitReportResponseSchema,
  TestNotificationResponseSchema,
} from "./apiSchemas.ts";
import { json } from "./http.ts";

/** The docs page's script, a fixed version so the page doesn't change under us. */
export const SCALAR_SCRIPT = "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.76.4";

export const DOCUMENT_PATH = "/api/openapi.json";

/** Whether this server serves the document and the docs page. */
export const docsEnabled = (env: Env): boolean => env.ALLOW_CHEATS === "true";

const notFound = (): Response => json({ error: "not_found" }, 404);

// ---- The document

const ref = (schema: z.ZodType) => {
  const meta = apiSchemas.get(schema);
  if (!meta) throw new Error("schema not in apiSchemas");
  return { $ref: `#/components/schemas/${meta.id}` };
};

const jsonContent = (schema: z.ZodType) => ({ "application/json": { schema: ref(schema) } });
const jsonResponse = (description: string, schema: z.ZodType) => ({ description, content: jsonContent(schema) });
const requestBody = (schema: z.ZodType, maxBytes: number) => ({
  required: true,
  description: `JSON (Content-Type application/json), at most ${maxBytes} bytes. A body that isn't this is answered by the route's own error, after its other checks.`,
  content: jsonContent(schema),
});
const redirect = (description: string) => ({ description, headers: { Location: { schema: { type: "string" } } } });
const rateLimited = { "429": jsonResponse("Over the rate limit (see Retry-After).", RateLimitedSchema) };
const siteBanned = { "403": jsonResponse("The account is site-banned (#659).", SiteBannedSchema) };
/** A route's own 403, or the site-ban guard's (#659): one status, so the two bodies are alternatives. */
const forbiddenOrBanned = (description: string, schema: z.ZodType) => ({
  "403": {
    description: `${description} Or the account is site-banned (\`SiteBanned\`, #659).`,
    content: { "application/json": { schema: { oneOf: [ref(schema), ref(SiteBannedSchema)] } } },
  },
});
/** A string parameter. A path parameter is always required. */
const param = (where: "path" | "query", key: string, options: { required?: boolean; values?: readonly string[]; description?: string } = {}) => ({
  name: key,
  in: where,
  required: where === "path" || options.required === true,
  schema: { type: "string", ...(options.values && { enum: options.values }) },
  ...(options.description !== undefined && { description: options.description }),
});
const providerParam = param("path", "provider", { values: AUTH_PROVIDERS });

/** The document. `version` is the server's RULES_VERSION. `maxBodies` are the routes' body caps. */
export function apiDocument(version: string, maxBodies: { name: number; staff: number; sanction: number; setup: number; report: number }): Record<string, unknown> {
  const { schemas } = z.toJSONSchema(apiSchemas, {
    target: "draft-2020-12",
    // A request may carry fields a `z.object` ignores; input mode doesn't forbid them.
    io: "input",
    uri: (id) => `#/components/schemas/${id}`,
  });
  for (const schema of Object.values(schemas)) {
    delete schema.$schema;
    delete schema.$id;
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Site API",
      version,
      description:
        "Accounts and posted setups. Requests carry the browser's session cookie (HttpOnly, set by signing in to the game in this browser), so try requests from a browser that is signed in. Every JSON answer is `Cache-Control: no-store`, except a public replay's. A known path with the wrong method answers 405. A site-banned account is refused (403 `SiteBanned`) on every staff route and every mutating route but its notifications and sanctions.",
    },
    paths: {
      "/auth/{provider}/start": {
        get: {
          summary: "Start signing in",
          description: "A page navigation, not a fetch: redirects to the provider's consent page.",
          parameters: [
            providerParam,
            param("query", "link", { values: ["1"], description: "Add the provider to the signed-in account instead." }),
          ],
          responses: {
            "302": redirect("To the provider; or back to `/?auth=failed` (link while signed out) or `/?auth=rate_limited`."),
            "404": jsonResponse("Unknown provider.", NotFoundSchema),
            "503": { description: "The provider isn't configured on this server." },
          },
        },
      },
      "/auth/{provider}/callback": {
        get: {
          summary: "Back from the provider",
          description: "Only works for the browser that started the sign-in (its state cookie).",
          parameters: [
            providerParam,
            param("query", "code"),
            param("query", "state"),
            param("query", "error", { description: "Set by the provider when the player refused." }),
          ],
          responses: {
            "302": redirect("To `/` when signed in, otherwise `/?auth=<outcome>`: signup, linked, identity_taken, provider_linked, denied, failed."),
            "404": jsonResponse("Unknown provider.", NotFoundSchema),
          },
        },
      },
      "/auth/dev": {
        get: {
          summary: "Dev sign-in",
          description: "For tooling: signs in to the test account of that name, creating it. Only on `npm run dev` from localhost; 404 elsewhere, the test deployment included.",
          parameters: [param("query", "name", { required: true })],
          responses: {
            "302": redirect("To `/`, signed in; or back to `/?auth=rate_limited`."),
            "400": { description: "A name that isn't valid." },
            "404": jsonResponse("Not a local dev server.", NotFoundSchema),
            "409": { description: "The name belongs to a real account." },
          },
        },
      },
      "/auth/logout": {
        post: {
          summary: "Sign out",
          description: "Ends this browser's session and any pending sign-up. Never rate limited.",
          responses: { "200": jsonResponse("Signed out.", LogoutResponseSchema) },
        },
      },
      "/api/me": {
        get: { summary: "This browser's account", responses: { "200": jsonResponse("The account, a pending sign-up, or signed out.", MeResponseSchema), ...rateLimited } },
      },
      "/api/signup": {
        post: {
          summary: "Confirm the name of a first sign-in",
          description: "Creates the account for the pending sign-up and signs in.",
          requestBody: requestBody(NameRequestSchema, maxBodies.name),
          responses: {
            "200": jsonResponse("Signed up and in.", SignupResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", SignupResponseSchema),
            ...rateLimited,
            ...siteBanned,
          },
        },
      },
      "/api/rename": {
        post: {
          summary: "Change the display name",
          description: "At most once a day.",
          requestBody: requestBody(NameRequestSchema, maxBodies.name),
          responses: {
            "200": jsonResponse("Renamed.", RenameResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", RenameResponseSchema),
            ...rateLimited,
            ...siteBanned,
          },
        },
      },
      "/api/me/double-mush-odds": {
        post: {
          summary: "Set double Mush odds",
          description: "Turns the signed-in account's private setting to enter its name twice in the Mush draw on or off (#688).",
          requestBody: requestBody(DoubleMushOddsRequestSchema, maxBodies.name),
          responses: {
            "200": jsonResponse("Set.", DoubleMushOddsResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", DoubleMushOddsResponseSchema),
            ...rateLimited,
            ...siteBanned,
          },
        },
      },
      "/api/staff": {
        get: {
          summary: "List staff",
          description: "Every active staff grant. Staff only (view_staff); each call is audited.",
          responses: {
            "200": jsonResponse("The grants.", StaffListResponseSchema),
            "401": jsonResponse("Signed out.", StaffListResponseSchema),
            ...forbiddenOrBanned("Not staff.", StaffListResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/audit": {
        get: {
          summary: "Staff audit log",
          description: "Newest-first page of staff audit entries. Staff only (view_audit); does not write an audit row.",
          parameters: [
            param("query", "before", { description: "The `next` cursor of the previous page (`<at>:<id>`)." }),
            param("query", "limit", { description: "Entries per page, 1 to 100 (default 50)." }),
            param("query", "actor", { description: "Filter by actor: `operator` or an account display name / ID." }),
            param("query", "target", { description: "Filter by target account display name or ID." }),
            param("query", "room", { description: "Filter by target room ID." }),
            param("query", "action", { description: "Filter by exact action (e.g. `grant_moderator`, `operator:grant`)." }),
            param("query", "includeListed", { values: ["1", "true"], description: "Include read-only `listed` entries (hidden by default)." }),
          ],
          responses: {
            "200": jsonResponse("A page of audit entries.", StaffAuditResponseSchema),
            "400": jsonResponse("Invalid `before` cursor.", StaffAuditResponseSchema),
            "401": jsonResponse("Signed out.", StaffAuditResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffAuditResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/ships": {
        get: {
          summary: "List running ships",
          description:
            "Running multiplayer ships with their signed-in players aboard (display names only; never roles, character state, chat or logs). Staff only (view_ships); each view is audited.",
          parameters: [
            param("query", "language", { values: [...LOBBY_LANGUAGES], description: "Filter to one lobby language. Omit for all languages." }),
          ],
          responses: {
            "200": jsonResponse("The running ships.", StaffShipsResponseSchema),
            "400": jsonResponse("Invalid `language` filter.", StaffShipsResponseSchema),
            "401": jsonResponse("Signed out.", StaffShipsResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffShipsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/ships/retired": {
        get: {
          summary: "List retired ships",
          description:
            "Staff-retired multiplayer ships (#353), newest first, for moderators and admins to view their replays. Staff only (view_ships); each view is audited.",
          parameters: [
            param("query", "before", { description: "The `next` cursor of the previous page (`<endedAt>:<roomId>`)." }),
            param("query", "limit", { description: "Games per page, 1 to 20 (default 20)." }),
          ],
          responses: {
            "200": jsonResponse("A page of retired ships.", StaffRetiredShipsResponseSchema),
            "400": jsonResponse("Invalid `before` cursor.", StaffRetiredShipsResponseSchema),
            "401": jsonResponse("Signed out.", StaffRetiredShipsResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffRetiredShipsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/ships/retire": {
        post: {
          summary: "Retire a running ship",
          description:
            "Force-ends a running multiplayer ship (#353) with no winner and no role reveal to players, frees accounts aboard, records it for moderator replay access only, and audits the action. The body repeats the deployment's name (`deployment`, from the running-ships list). A ship this build can't load answers `unreadable`; resent with `unreadable: true`, it is retired with its snapshot deleted and no record or replay. Admin only (retire_ship).",
          requestBody: requestBody(StaffRetireShipRequestSchema, maxBodies.staff),
          responses: {
            "200": jsonResponse("Retired.", StaffRetireShipResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffRetireShipResponseSchema),
            "401": jsonResponse("Signed out.", StaffRetireShipResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffRetireShipResponseSchema),
            "500": jsonResponse("Failed to reach or persist the room.", StaffRetireShipResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/grant": {
        post: {
          summary: "Grant a staff role",
          description: "Needs the role's granting permission and a higher role than it, so only the operator grants admin. Audited.",
          requestBody: requestBody(StaffGrantRequestSchema, maxBodies.staff),
          responses: {
            "200": jsonResponse("Granted.", StaffGrantResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffGrantResponseSchema),
            "401": jsonResponse("Signed out.", StaffGrantResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffGrantResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/revoke": {
        post: {
          summary: "Revoke a staff role",
          description: "A moderator is revoked at once by an admin; an admin needs votes from other admins, and the last admin stays. Audited.",
          requestBody: requestBody(StaffRevokeRequestSchema, maxBodies.staff),
          responses: {
            "200": jsonResponse("Revoked, or the vote recorded.", StaffRevokeResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffRevokeResponseSchema),
            "401": jsonResponse("Signed out.", StaffRevokeResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffRevokeResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/players": {
        get: {
          summary: "Find players",
          description: "Accounts by exact account ID, the start of a current name, or the start of a past name (#660). Staff only (view_sanctions); each search is audited.",
          parameters: [param("query", "q", { required: true, description: "1 to 64 characters, trimmed." })],
          responses: {
            "200": jsonResponse("The matches.", StaffPlayerSearchResponseSchema),
            "400": jsonResponse("Empty or too long `q`.", StaffPlayerSearchResponseSchema),
            "401": jsonResponse("Signed out.", StaffPlayerSearchResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffPlayerSearchResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/players/{id}": {
        get: {
          summary: "A player's moderation record",
          description: "The dossier (#660): sanctions, appeals, disqualifications, reports against the account, name history, standing and the suggested next step. Staff only (view_sanctions); each read is audited.",
          parameters: [param("path", "id", { description: "The account ID." })],
          responses: {
            "200": jsonResponse("The record.", StaffPlayerResponseSchema),
            "401": jsonResponse("Signed out.", StaffPlayerResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffPlayerResponseSchema),
            "404": jsonResponse("No account with that ID.", StaffPlayerResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/players/{id}/check-discord": {
        post: {
          summary: "Check an account's Discord user ID",
          description: "Whether a Discord user ID is the one linked to the account (#970). Answers only the result. Staff only (view_sanctions); each check is audited, without the ID.",
          parameters: [param("path", "id", { description: "The account ID." })],
          requestBody: requestBody(StaffCheckDiscordRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("The result.", StaffCheckDiscordResponseSchema),
            "400": jsonResponse("Not a numeric Discord user ID.", StaffCheckDiscordResponseSchema),
            "401": jsonResponse("Signed out.", StaffCheckDiscordResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffCheckDiscordResponseSchema),
            "404": jsonResponse("No account with that ID.", StaffCheckDiscordResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/sanctions": {
        post: {
          summary: "Issue a sanction",
          description: "Issues a sanction with the player's notice and an audit row (#660), then applies it to the running ship. Needs `sanction` and a higher rank than the account.",
          requestBody: requestBody(StaffIssueSanctionRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Issued; `roomActionFailed` says whether the running ship did its part.", StaffIssueSanctionResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffIssueSanctionResponseSchema),
            "401": jsonResponse("Signed out.", StaffIssueSanctionResponseSchema),
            ...forbiddenOrBanned("Not allowed, or `outranked`.", StaffIssueSanctionResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/sanctions/{id}/revoke": {
        post: {
          summary: "Revoke a sanction",
          description: "Lifts a sanction (#660); it stays in the record, no longer counted. Needs `sanction` and a higher rank than the account. Audited.",
          parameters: [param("path", "id", { description: "The sanction id." })],
          requestBody: requestBody(StaffRevokeSanctionRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Revoked.", StaffRevokeSanctionResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffRevokeSanctionResponseSchema),
            "401": jsonResponse("Signed out.", StaffRevokeSanctionResponseSchema),
            ...forbiddenOrBanned("Not allowed, or `outranked`.", StaffRevokeSanctionResponseSchema),
            "404": jsonResponse("No sanction with that id.", StaffRevokeSanctionResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/sanctions/{id}/retry-room": {
        post: {
          summary: "Retry a sanction's kick or rename",
          description: "Runs the sanction's part on the running ship again, after `roomActionFailed` (#660). No body. Refused for a revoked sanction or an ended ban. Audited.",
          parameters: [param("path", "id", { description: "The sanction id." })],
          responses: {
            "200": jsonResponse("Run; `roomActionFailed` says whether it worked this time.", StaffRetryRoomResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffRetryRoomResponseSchema),
            "401": jsonResponse("Signed out.", StaffRetryRoomResponseSchema),
            ...forbiddenOrBanned("Not allowed, or `outranked`.", StaffRetryRoomResponseSchema),
            "404": jsonResponse("No sanction with that id.", StaffRetryRoomResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/games/{id}/disqualifications": {
        get: {
          summary: "A game's disqualifications",
          description: "A finished multiplayer game's players and its disqualifications, reversed ones included (#663). Staff only (disqualify); each read is audited.",
          parameters: [param("path", "id", { description: "The game's id." })],
          responses: {
            "200": jsonResponse("The game.", StaffGameResponseSchema),
            "401": jsonResponse("Signed out.", StaffGameResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffGameResponseSchema),
            "404": jsonResponse("No finished multiplayer game with that id.", StaffGameResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/disqualifications": {
        post: {
          summary: "Disqualify a game or players in it",
          description: "Leaves a finished game, or the players in `seats`, out of stats and glory (#663). A whole game is marked publicly; a player's is told only to them. Needs `disqualify`, and a higher rank than each player named. Audited.",
          requestBody: requestBody(StaffDisqualifyRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Disqualified.", StaffDisqualifyResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", StaffDisqualifyResponseSchema),
            "401": jsonResponse("Signed out.", StaffDisqualifyResponseSchema),
            ...forbiddenOrBanned("Not allowed, or `outranked`.", StaffDisqualifyResponseSchema),
            "404": jsonResponse("No finished multiplayer game with that id.", StaffDisqualifyResponseSchema),
            "409": jsonResponse("Already disqualified.", StaffDisqualifyResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/disqualifications/{id}/reverse": {
        post: {
          summary: "Reverse a disqualification",
          description: "Counts the game, or the player's part in it, again (#663), with the player's notice. Needs `disqualify`, and a higher rank than the player. Audited.",
          parameters: [param("path", "id", { description: "The disqualification id." })],
          requestBody: requestBody(StaffReverseDisqualificationRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Reversed.", StaffReverseDisqualificationResponseSchema),
            "400": jsonResponse("An invalid body.", StaffReverseDisqualificationResponseSchema),
            "401": jsonResponse("Signed out.", StaffReverseDisqualificationResponseSchema),
            ...forbiddenOrBanned("Not allowed, or `outranked`.", StaffReverseDisqualificationResponseSchema),
            "404": jsonResponse("No disqualification with that id.", StaffReverseDisqualificationResponseSchema),
            "409": jsonResponse("Reversed already, or a retired ship's.", StaffReverseDisqualificationResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/appeals": {
        get: {
          summary: "The appeals queue",
          description: "One page of appeals with their sanctions (#662): open ones oldest first, resolved ones newest first. Staff only (view_sanctions); each read is audited.",
          parameters: [
            param("query", "show", { values: ["open", "resolved"], description: "Default `open`." }),
            param("query", "cursor", { description: "The last page's `next`." }),
          ],
          responses: {
            "200": jsonResponse("The page.", StaffAppealsResponseSchema),
            "400": jsonResponse("An invalid `show` or `cursor`.", StaffAppealsResponseSchema),
            "401": jsonResponse("Signed out.", StaffAppealsResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffAppealsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/appeals/{id}/resolve": {
        post: {
          summary: "Accept or reject an appeal",
          description: "Resolves an open appeal with the player's notice and an audit row (#662). Accepting lifts the sanction. Needs `resolve_appeal`, a higher rank than the player, and not having issued the sanction.",
          parameters: [param("path", "id", { description: "The appeal id." })],
          requestBody: requestBody(StaffResolveAppealRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Resolved.", StaffResolveAppealResponseSchema),
            "400": jsonResponse("An invalid body.", StaffResolveAppealResponseSchema),
            "401": jsonResponse("Signed out.", StaffResolveAppealResponseSchema),
            ...forbiddenOrBanned("Not allowed, `not_independent` or `outranked`.", StaffResolveAppealResponseSchema),
            "404": jsonResponse("No appeal with that id.", StaffResolveAppealResponseSchema),
            "409": jsonResponse("Not open any more.", StaffResolveAppealResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/reports": {
        get: {
          summary: "The reports queue",
          description: "One page of reports grouped by game and reported account (#961). Staff only (view_reports); each read is audited.",
          parameters: [
            param("query", "show", { values: REPORT_STATUSES, description: "Default `open`." }),
            param("query", "sort", { values: REPORT_SORTS, description: "Default `newest`; `most` is the most reported first." }),
            param("query", "cursor", { description: "The last page's `next`, with the same `show` and `sort`." }),
          ],
          responses: {
            "200": jsonResponse("The page.", StaffReportsResponseSchema),
            "400": jsonResponse("An invalid `show`, `sort` or `cursor`.", StaffReportsResponseSchema),
            "401": jsonResponse("Signed out.", StaffReportsResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffReportsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/reports/group": {
        get: {
          summary: "One group's reports",
          description: "Every open or closed report against one account in one game, with the chat context of message reports (#961). Staff only (view_reports); each read is audited.",
          parameters: [
            param("query", "room", { required: true, description: "The game." }),
            param("query", "account", { required: true, description: "The reported account." }),
            param("query", "show", { values: REPORT_STATUSES, description: "Default `open`." }),
          ],
          responses: {
            "200": jsonResponse("The reports; empty when there are none.", StaffReportGroupResponseSchema),
            "400": jsonResponse("A missing or invalid parameter.", StaffReportGroupResponseSchema),
            "401": jsonResponse("Signed out.", StaffReportGroupResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffReportGroupResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/staff/reports/close": {
        post: {
          summary: "Close reports",
          description: "Closes the listed reports of one group, linked to one of the player's sanctions as upheld or else as dismissed, with an audit row (#961). Ones closed already are left as they are. Needs `close_reports`.",
          requestBody: requestBody(StaffCloseReportsRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Done; `closed` says how many were still open.", StaffCloseReportsResponseSchema),
            "400": jsonResponse("An invalid body, or a sanction that isn't the player's or was lifted.", StaffCloseReportsResponseSchema),
            "401": jsonResponse("Signed out.", StaffCloseReportsResponseSchema),
            ...forbiddenOrBanned("Not allowed.", StaffCloseReportsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/setups": {
        get: {
          summary: "List setups",
          description: "Public; `mine` is filled in when signed in.",
          responses: { "200": jsonResponse("The setups.", SetupListResponseSchema), ...rateLimited },
        },
        post: {
          summary: "Post a setup",
          description: "Needs an account. Also limited to 3 posts a minute per account.",
          requestBody: requestBody(PostSetupRequestSchema, maxBodies.setup),
          responses: {
            "200": jsonResponse("Posted.", PostSetupResponseSchema),
            "400": jsonResponse("Refused; see `reason`.", PostSetupResponseSchema),
            ...rateLimited,
            ...siteBanned,
          },
        },
      },
      "/api/setups/{id}": {
        get: {
          summary: "Look up a setup",
          description: "Any version, even one that no longer validates. `standard` is the standard setup.",
          parameters: [param("path", "id")],
          responses: {
            "200": jsonResponse("The setup.", SetupLookupResponseSchema),
            "404": jsonResponse("No such setup.", NotFoundSchema),
            ...rateLimited,
          },
        },
      },
      "/api/games": {
        get: {
          summary: "List finished games",
          description: "Public. Finished multiplayer games, newest first; single-player games are never listed.",
          parameters: [
            param("query", "before", { description: "The `next` cursor of the previous page. Absent for the newest games." }),
            param("query", "limit", { description: "Games per page, 1 to 20 (default 20)." }),
          ],
          responses: {
            "200": jsonResponse("A page of games.", FinishedGamesResponseSchema),
            "400": jsonResponse("Not a cursor.", InvalidCursorSchema),
            ...rateLimited,
          },
        },
      },
      "/api/watch": {
        get: {
          summary: "List the ships to watch",
          description:
            "Public (#846). Running multiplayer ships old enough to watch, newest first, each with its language and its day eight cycles ago. Single-player ships, and ships younger than eight cycles, are never listed.",
          responses: {
            "200": jsonResponse("The ships.", WatchableShipsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/games/{id}": {
        get: {
          summary: "One finished game",
          description:
            "The game's entry, as the list shows it: who won, how it ended, the cycles and the crew (including post-game commentary and upvotes). Answers whether or not the replay is ready. Same privacy as the replay: a multiplayer game is public (cacheable for an hour), a single-player one only for the account that played it, and a staff-retired ship only for staff (`view_ships`, never cached).",
          parameters: [param("path", "id", { description: "The game's `id` from the list." })],
          responses: {
            "200": jsonResponse("The game.", FinishedGameSchema),
            "404": jsonResponse("No such finished game, or not yours.", NotFoundSchema),
            ...rateLimited,
          },
        },
      },
      "/api/games/{id}/stats": {
        get: {
          summary: "One finished game's stats",
          description:
            "The ship's stats and each seat's, kept for good once the game ends (#568). The list never carries them. Same privacy as the replay: a multiplayer game is public (cacheable for an hour), a single-player one only for the account that played it (never cached), and a staff-retired ship only for staff (`view_ships`, never cached; its stats are null).",
          parameters: [param("path", "id", { description: "The game's `id` from the list." })],
          responses: {
            "200": jsonResponse("The stats.", FinishedGameStatsSchema),
            "404": jsonResponse("No such finished game, or not yours.", NotFoundSchema),
            ...rateLimited,
          },
        },
      },
      "/api/games/{id}/end": {
        get: {
          summary: "One finished game's end screen",
          description:
            "What the ended post-game page shows every player (#792), read from the replay's last frame, with each seat's post-game commentary and upvotes. Same privacy as the replay: a multiplayer game is public (cacheable for an hour), a single-player one only for the account that played it (never cached).",
          parameters: [param("path", "id", { description: "The game's `id` from the list." })],
          responses: {
            "200": jsonResponse("The end screen's data.", FinishedGameEndSchema),
            "404": jsonResponse("No such finished game, or not yours.", NotFoundSchema),
            "409": jsonResponse("The replay isn't ready yet (`not_ready`), or its end can't be read (`end_unreadable`).", GameEndConflictSchema),
            ...rateLimited,
          },
        },
      },
      "/api/games/{id}/replay": {
        get: {
          summary: "A finished game's replay index",
          description:
            "Multiplayer replays are public; a single-player one only for the account that played it; a staff-retired ship only for staff (`view_ships`, never cached). Read from storage, never from the running room. A public answer is cacheable for an hour.",
          parameters: [param("path", "id", { description: "The game's `id` from the list." })],
          responses: {
            "200": jsonResponse("The index.", ReplayIndexSchema),
            "404": jsonResponse("No such finished game, or not yours.", NotFoundSchema),
            "409": jsonResponse("Finished, but the replay isn't ready yet.", NotReadySchema),
            ...rateLimited,
          },
        },
      },
      "/api/games/{id}/replay/chat": {
        get: {
          summary: "Every moderated chat message of a replay",
          description:
            "All moderated chat messages of the finished game, in `id` order (#606). Sent gzipped (`Content-Encoding: gzip`) when the request accepts it. A public copy never changes and is cached as immutable; older replays without one answer 404.",
          parameters: [param("path", "id")],
          responses: {
            "200": jsonResponse("The chat messages.", ReplayChatSchema),
            "404": jsonResponse("No such finished game or chat file, or not yours.", NotFoundSchema),
            "409": jsonResponse("Finished, but the replay isn't ready yet.", NotReadySchema),
            ...rateLimited,
          },
        },
      },
      "/api/games/{id}/replay/{n}": {
        get: {
          summary: "One chunk of a replay",
          description:
            "Chunk `n` of the index's `chunks` (from 0): one cycle. Sent gzipped (`Content-Encoding: gzip`) when the request accepts it. A public chunk never changes and is cached as immutable.",
          parameters: [param("path", "id"), param("path", "n", { description: "The chunk's position in the index, from 0." })],
          responses: {
            "200": jsonResponse("The chunk.", ReplayChunkSchema),
            "404": jsonResponse("No such finished game or chunk, or not yours.", NotFoundSchema),
            "409": jsonResponse("Finished, but the replay isn't ready yet.", NotReadySchema),
            ...rateLimited,
          },
        },
      },
      "/api/profiles/{publicId}": {
        get: {
          summary: "A player's public profile",
          description: "Public (#806): the current name and when the account was made. The same for the player as for anyone else.",
          parameters: [param("path", "publicId", { description: "The account's permanent public ID." })],
          responses: {
            "200": jsonResponse("The profile.", PublicProfileSchema),
            "404": jsonResponse("No account has this ID (unknown and deleted look the same).", NotFoundSchema),
            ...rateLimited,
          },
        },
      },
      "/api/profiles/{publicId}/games": {
        get: {
          summary: "A player's finished games",
          description:
            "Public (#806). The finished multiplayer games the account played in, newest first, as `/api/games` lists them. Single-player games, staff-retired ships and games that haven't ended are never listed.",
          parameters: [
            param("path", "publicId", { description: "The account's permanent public ID." }),
            param("query", "before", { description: "The `next` cursor of the previous page. Absent for the newest games." }),
            param("query", "limit", { description: "Games per page, 1 to 20 (default 20)." }),
          ],
          responses: {
            "200": jsonResponse("A page of games.", FinishedGamesResponseSchema),
            "400": jsonResponse("Not a cursor.", InvalidCursorSchema),
            "404": jsonResponse("No account has this ID (unknown and deleted look the same).", NotFoundSchema),
            ...rateLimited,
          },
        },
      },
      "/api/reports": {
        post: {
          summary: "File a player or message report",
          description:
            "Files a report against another player or a chat message in a multiplayer game the signed-in account participated in (#74). Repeat reports on the same target are dropped silently (`{ ok: true }`) and do not count toward the 10-per-day cap.",
          requestBody: requestBody(SubmitReportRequestSchema, maxBodies.report),
          responses: {
            "200": jsonResponse("Report accepted (or repeat silently dropped).", SubmitReportResponseSchema),
            "400": jsonResponse("Invalid body, single-player game, self-report, or bot target.", SubmitReportResponseSchema),
            "401": jsonResponse("Not signed in.", SubmitReportResponseSchema),
            ...forbiddenOrBanned("The signed-in account did not participate in this game.", SubmitReportResponseSchema),
            "404": jsonResponse("Game, player, or message not found (or not readable by the reporter).", SubmitReportResponseSchema),
            "429": jsonResponse("Daily report limit (10/day) or rate limit reached.", SubmitReportResponseSchema),
          },
        },
      },
      "/api/reports/seats": {
        get: {
          summary: "Which finished games the signed-in account played in",
          description:
            "Returns a map of room ID to the signed-in account's own seat ID for each requested finished multiplayer game they participated in (#74). Never returns other players' account IDs.",
          parameters: [
            param("query", "rooms", { description: "Comma-separated room IDs (at most 20)." }),
          ],
          responses: {
            "200": jsonResponse("Map of room ID to seat ID.", ReportSeatsResponseSchema),
            "400": jsonResponse("Invalid room list.", ReportSeatsResponseSchema),
            "401": jsonResponse("Not signed in.", ReportSeatsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/sanctions/mine": {
        get: {
          summary: "The signed-in account's own sanctions",
          description: "Its sanctions, newest first, and its appeals (#659). Never names a staff member or carries a staff note. A site-banned account can read it.",
          responses: {
            "200": jsonResponse("The record.", MySanctionsResponseSchema),
            "401": jsonResponse("Not signed in.", MySanctionsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/sanctions/{id}/acknowledge": {
        post: {
          summary: "Acknowledge a warning",
          description: "Acknowledges one of the signed-in account's own warnings (#659), which then no longer blocks boarding or resuming a ship. No body. A site-banned account can use it.",
          parameters: [param("path", "id", { description: "The warning's sanction id." })],
          responses: {
            "200": jsonResponse("Acknowledged.", AcknowledgeWarningResponseSchema),
            "401": jsonResponse("Not signed in.", AcknowledgeWarningResponseSchema),
            "404": jsonResponse("Not one of the account's warnings, or already acknowledged or revoked.", AcknowledgeWarningResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/sanctions/{id}/appeal": {
        post: {
          summary: "Appeal a sanction",
          description: "Appeals one of the signed-in account's own sanctions (#662), at any time, even after a ban has ended. One open appeal per sanction; 7 days between a rejection and the next appeal of the same sanction. A site-banned account can use it.",
          parameters: [param("path", "id", { description: "The sanction id." })],
          requestBody: requestBody(AppealSanctionRequestSchema, maxBodies.sanction),
          responses: {
            "200": jsonResponse("Sent.", AppealSanctionResponseSchema),
            "400": jsonResponse("An empty or too long message.", AppealSanctionResponseSchema),
            "401": jsonResponse("Not signed in.", AppealSanctionResponseSchema),
            "404": jsonResponse("Not one of the account's sanctions.", AppealSanctionResponseSchema),
            "409": jsonResponse("Can't be appealed now; see `reason`.", AppealSanctionResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/notifications": {
        get: {
          summary: "The signed-in account's site notifications",
          description:
            "Newest first, with the account's unread count (#22). Reading does not mark them read: POST /api/notifications/read does. A banned account can still read its notices.",
          responses: {
            "200": jsonResponse("The notices.", NotificationsResponseSchema),
            "401": jsonResponse("Not signed in.", NotificationsResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/notifications/read": {
        post: {
          summary: "Mark site notifications read",
          description: "Marks the signed-in account's unread notices with `id <= upTo` read (#22). Notices are kept, never dismissed.",
          requestBody: requestBody(MarkNotificationsReadRequestSchema, maxBodies.name),
          responses: {
            "200": jsonResponse("How many stay unread.", MarkNotificationsReadResponseSchema),
            "400": jsonResponse("The body isn't `{ upTo }` with a whole number of at least 0.", MarkNotificationsReadResponseSchema),
            "401": jsonResponse("Not signed in.", MarkNotificationsReadResponseSchema),
            ...rateLimited,
          },
        },
      },
      "/api/notifications/test": {
        post: {
          summary: "Write a test notification (cheats only)",
          description: "Writes a `test` notice to the signed-in account's own notifications (#22). Served only where cheats are on, like this document; 404 elsewhere.",
          responses: {
            "200": jsonResponse("Written.", TestNotificationResponseSchema),
            "401": jsonResponse("Not signed in.", TestNotificationResponseSchema),
            ...rateLimited,
          },
        },
      },
    },
    components: { schemas },
  };
}

// ---- The routes (auth.ts). Plain `Response`s, so the typed client in `web` doesn't list them.

export function documentRoute(env: Env, maxBodies: { name: number; staff: number; sanction: number; setup: number; report: number }): Response {
  return docsEnabled(env) ? json(apiDocument(env.RULES_VERSION ?? "dev", maxBodies)) : notFound();
}

export async function docsPageRoute<E extends HonoEnv>(env: Env, c: Context<E>): Promise<Response> {
  if (!docsEnabled(env)) return notFound();
  const page = Scalar<E>({ url: DOCUMENT_PATH, cdn: SCALAR_SCRIPT, pageTitle: "Site API" });
  return (await page(c, async () => {})) ?? notFound();
}

/** Any other method on the document or the page: 405 like the other routes where they're served, else 404 like an unknown path. */
export function docsWrongMethodRoute(env: Env): Response {
  return docsEnabled(env) ? json({ error: "method_not_allowed" }, 405) : notFound();
}
