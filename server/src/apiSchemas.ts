// The site API's bodies as zod schemas (#324): the source of the OpenAPI document (openapi.ts), and of the parsing of
// `{ name }` bodies. Each is registered in `apiSchemas` under the name it has in the document.
//
// The TypeScript types stay in shared (accounts.ts, setups.ts), where `web` and the rest of the server read them.
// `SchemasMatchShared` below holds every schema to its shared type, so a change to either that isn't made to the
// other fails `npm run typecheck`.
//
// A setup post is still parsed by shared's `parsePostSetup`, not by its schema here: its rules (knob ranges, a Mush
// count that leaves enough humans) are the game's, and shared applies the same ones to stored setups. The schema
// describes the same shape for the document.

import {
  ADMIN_REVOKE_VOTES,
  AUTH_PROVIDERS,
  CHARACTERS,
  type ChannelId,
  type CharacterId,
  CYCLE_HOURS,
  type FinishedGame,
  type FinishedGameStats,
  type FinishedGamesResponse,
  type WatchableShipsResponse,
  LOBBY_LANGUAGES,
  type MarkNotificationsReadRequest,
  type MarkNotificationsReadResponse,
  NOTIFICATION_KINDS,
  NOTIFICATIONS_PAGE,
  SANCTION_KINDS,
  APPEAL_STATUSES,
  type AcknowledgeWarningResponse,
  type MySanctionsResponse,
  type AppealSanctionRequest,
  type AppealSanctionResponse,
  DISQUALIFY_REFUSALS,
  MAX_DISQUALIFIED_SEATS,
  type StaffDisqualifyRequest,
  type StaffDisqualifyResponse,
  type StaffGameResponse,
  type StaffReverseDisqualificationRequest,
  type StaffReverseDisqualificationResponse,
  type StaffAppealsResponse,
  type StaffResolveAppealRequest,
  type StaffResolveAppealResponse,
  type StaffCloseReportsRequest,
  type StaffCloseReportsResponse,
  type StaffReportGroupResponse,
  type StaffReportsResponse,
  APPEALS_PAGE,
  MAX_REPORT_IDS,
  REPORT_GROUPS_PAGE,
  REPORT_OUTCOMES,
  REPORT_STATUSES,
  FREE_INACTIVITY_GAMES,
  ISSUE_REFUSALS,
  MAX_PLAYER_MATCHES,
  MAX_SANCTION_TEXT_LENGTH,
  type StaffCheckDiscordRequest,
  type StaffCheckDiscordResponse,
  type StaffIssueSanctionRequest,
  type StaffIssueSanctionResponse,
  type StaffPlayerResponse,
  type StaffPlayerSearchResponse,
  type StaffRetryRoomResponse,
  type StaffRevokeSanctionRequest,
  type StaffRevokeSanctionResponse,
  type SiteBannedResponse,
  type NotificationsResponse,
  type TestNotificationResponse,
  DEATH_CAUSES,
  KEY_MOMENT_KINDS,
  MAX_NAME_LENGTH,
  MAX_PRESELECTION_DAYS,
  MAX_REPORT_NOTE_LENGTH,
  MAX_RULES_VERSION_LENGTH,
  MAX_SEATS,
  MAX_SETUP_DESCRIPTION_LENGTH,
  MAX_SETUP_ID_LENGTH,
  MAX_SETUP_NAME_LENGTH,
  DISCORD_CHECK_RESULTS,
  DISCORD_USER_ID,
  MAX_STAFF_REASON_LENGTH,
  nameRawCap,
  type MeResponse,
  MIN_PRESELECTION_DAYS,
  MIN_SEATS,
  MUSH_COUNTS,
  MUSH_SEAT_MARGIN,
  type PostSetupRequest,
  PROJECT_IDS,
  type ProjectId,
  PUBLIC_ID,
  type PublicProfile,
  type PostSetupResponse,
  type RenameResponse,
  type DoubleMushOddsResponse,
  type ReplayIndex,
  REPORT_REASONS,
  RESEARCH_IDS,
  type ReportSeatsResponse,
  type SetupListResponse,
  type SetupLookupResponse,
  type SignupResponse,
  STAFF_ROLES,
  type StaffAuditResponse,
  type StaffGrantRequest,
  type StaffGrantResponse,
  type StaffListResponse,
  type StaffRetiredShipsResponse,
  type StaffRetireShipRequest,
  type StaffRetireShipResponse,
  type StaffRevokeRequest,
  type StaffRevokeResponse,
  type StaffShipsResponse,
  type SubmitReportRequest,
  type SubmitReportResponse,
  TITLE_IDS,
} from "@mush2/shared";
import * as z from "zod";

/** Every named schema, by its name in the document's `components.schemas`. Its own registry, not zod's global one. */
export const apiSchemas = z.registry<{ id: string; description: string }>();

function named<T extends z.ZodType>(id: string, description: string, schema: T): T {
  apiSchemas.add(schema, { id, description });
  return schema;
}

// ---- Accounts (shared/src/accounts.ts)

export const NameRequestSchema = named(
  "NameRequest",
  "The body of /api/signup and /api/rename. Other fields are ignored.",
  z.object({
    name: z.string().meta({
      description: `The display name. Whitespace runs are folded to one space and the ends trimmed; then it must be 1 to ${MAX_NAME_LENGTH} characters, with no link or blocked word.`,
    }),
  }),
);
export type NameRequest = z.infer<typeof NameRequestSchema>;

/** `{ name }` with a string name (other fields dropped), or null. The name itself is checked by the route (checkDisplayName). */
export function parseNameRequest(value: unknown): NameRequest | null {
  const result = NameRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

const DISPLAY_NAME_ERRORS = ["name_empty", "name_too_long", "name_rejected"] as const;

const AuthProviderSchema = named("AuthProvider", "A sign-in provider.", z.enum(AUTH_PROVIDERS));

const StaffRoleSchema = named("StaffRole", "A staff role. Admins outrank moderators.", z.enum(STAFF_ROLES));

const StandingBanSchema = named(
  "StandingBan",
  "An active ban as its player sees it: the code-of-conduct rule and reason it cites, and when it ends (`until` null: permanent).",
  z.object({ sanctionId: z.int(), until: z.int().nullable(), ruleCode: z.string(), reason: z.string().nullable() }),
);

const AccountStandingSchema = named(
  "AccountStanding",
  "The signed-in account's own standing (#659). `siteBan`: the site is read-only for it. `gameBan`: no boarding a new multiplayer ship or setup voting. `pendingWarnings`: to acknowledge (POST /api/sanctions/{id}/acknowledge) before boarding or resuming a ship, oldest first. Never names a staff member.",
  z.object({
    siteBan: StandingBanSchema.nullable(),
    gameBan: StandingBanSchema.nullable(),
    pendingWarnings: z.array(
      z.object({ sanctionId: z.int(), kind: z.enum(SANCTION_KINDS), ruleCode: z.string(), reason: z.string().nullable(), issuedAt: z.int() }),
    ),
  }),
);

export const MeResponseSchema = named(
  "MeResponse",
  "This browser's account. `signup`: back from a first sign-in with the name not confirmed yet (POST /api/signup); `suggestedName` is the provider's name when it is valid and free.",
  z.discriminatedUnion("status", [
    z.object({ status: z.literal("signed_out") }),
    z.object({ status: z.literal("signup"), suggestedName: z.string().nullable() }),
    z.object({
      status: z.literal("signed_in"),
      account: z.object({
        id: z.string(),
        publicId: z.string().meta({ description: "The permanent ID for the account's public profile link (#805)." }),
        displayName: z.string(),
        providers: z.array(AuthProviderSchema).meta({ description: "Sign-in methods linked to the account, at most one per provider." }),
        renameAllowedAt: z.int().nullable().meta({ description: "When the next rename is allowed (Unix ms); null if allowed now." }),
        aboard: z.boolean().meta({ description: "Whether the account is aboard a multiplayer ship (the ship itself isn't named). It may have ended since." }),
        staffRoles: z.array(StaffRoleSchema).meta({ description: "The account's staff roles (#352); empty for a player. The server checks each staff command itself." }),
        unreadNotifications: z.int().meta({ description: "How many of the account's site notifications are unread (#22)." }),
        inactiveKick: z.int().nullable().meta({ description: "The newest unread `inactive_kick` notice's id (#714), for the site's notice toast; null when none." }),
        standing: AccountStandingSchema,
        doubleMushOdds: z.boolean().meta({ description: "The account's private setting to enter its name twice in the Mush draw (#688)." }),
      }),
    }),
  ]).and(
    z.object({ singlePlayer: z.boolean().meta({ description: "Whether this server offers single player (only where cheats are on); the lobby hides it otherwise." }) }),
  ),
);

export const SignupResponseSchema = named(
  "SignupResponse",
  "`no_signup`: no pending sign-up on this browser (it expires an hour after the provider's callback).",
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), reason: z.enum([...DISPLAY_NAME_ERRORS, "name_taken", "no_signup", "rate_limited"]) }),
  ]),
);

export const RenameResponseSchema = named(
  "RenameResponse",
  "`too_soon`: within a day of the last rename. `name_unchanged`: the same name (a change of case only is a rename).",
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({
      ok: z.literal(false),
      reason: z.enum([...DISPLAY_NAME_ERRORS, "name_taken", "name_unchanged", "too_soon", "signed_out", "rate_limited"]),
    }),
  ]),
);

export const DoubleMushOddsRequestSchema = named(
  "DoubleMushOddsRequest",
  "The body of /api/me/double-mush-odds. Other fields are ignored.",
  z.object({ on: z.boolean().meta({ description: "Whether to enter the account's name twice in the Mush draw." }) }),
);
export type DoubleMushOddsRequest = z.infer<typeof DoubleMushOddsRequestSchema>;

/** `{ on }` with a boolean (other fields dropped), or null. */
export function parseDoubleMushOddsRequest(value: unknown): DoubleMushOddsRequest | null {
  const result = DoubleMushOddsRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const DoubleMushOddsResponseSchema = named(
  "DoubleMushOddsResponse",
  "`on`: the setting's new value. `bad_request`: the body isn't `{ on: boolean }`.",
  z.union([
    z.object({ ok: z.literal(true), on: z.boolean() }),
    z.object({ ok: z.literal(false), reason: z.enum(["bad_request", "signed_out", "rate_limited"]) }),
  ]),
);

export const LogoutResponseSchema = named("LogoutResponse", "Always ok, signed in or not.", z.object({ ok: z.literal(true) }));

// ---- Staff (shared/src/staff.ts, #352)

const staffReason = z.string().max(MAX_STAFF_REASON_LENGTH * 2);

export const StaffGrantRequestSchema = named(
  "StaffGrantRequest",
  "Grant a role to the account with this display name (ignoring case). Admins are granted only by the operator.",
  z.object({
    name: z.string().max(MAX_NAME_LENGTH * 2),
    role: StaffRoleSchema,
    reason: staffReason.optional().meta({ description: `Kept with the grant, staff only; whitespace folded, cut to ${MAX_STAFF_REASON_LENGTH} characters.` }),
  }),
);
export type StaffGrantRequestBody = z.infer<typeof StaffGrantRequestSchema>;

export const StaffRevokeRequestSchema = named(
  "StaffRevokeRequest",
  `Revoke a grant (by its \`grantId\` from GET /api/staff). An admin takes ${ADMIN_REVOKE_VOTES} votes from other admins: this is one.`,
  z.object({
    grantId: z.int().min(1),
    reason: staffReason.meta({ description: `Required. Kept with the revocation, staff only; cut to ${MAX_STAFF_REASON_LENGTH} characters.` }),
  }),
);
export type StaffRevokeRequestBody = z.infer<typeof StaffRevokeRequestSchema>;

/** The body, or null when it isn't one. */
export function parseStaffGrant(value: unknown): StaffGrantRequestBody | null {
  const result = StaffGrantRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}
export function parseStaffRevoke(value: unknown): StaffRevokeRequestBody | null {
  const result = StaffRevokeRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

const StaffGrantSchema = named(
  "StaffGrant",
  "An active staff grant. `grantedBy` is null when the operator granted it; `revokeVotes` names who has voted to revoke it.",
  z.object({
    grantId: z.int(),
    role: StaffRoleSchema,
    accountId: z.string(),
    displayName: z.string(),
    grantedAt: z.int(),
    grantedBy: z.string().nullable(),
    revokeVotes: z.array(z.string()),
  }),
);

export const StaffListResponseSchema = named(
  "StaffListResponse",
  "Every active staff grant, highest role first. Staff only.",
  z.union([
    z.object({ ok: z.literal(true), grants: z.array(StaffGrantSchema) }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "rate_limited"]) }),
  ]),
);

export const StaffGrantResponseSchema = named(
  "StaffGrantResponse",
  "`forbidden`: this account may not grant the role. `no_account`: no account has that name. `self`: nobody grants themselves. `already_granted`: it holds the role.",
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "no_account", "self", "already_granted", "rate_limited"]) }),
  ]),
);

export const StaffRevokeResponseSchema = named(
  "StaffRevokeResponse",
  "`revoked: false`: a vote was recorded, `votes` of `needed`. `self`: nobody revokes their own grant. `last_admin`: the last admin stays. `already_voted`: this account voted already.",
  z.union([
    z.object({ ok: z.literal(true), revoked: z.literal(true) }),
    z.object({ ok: z.literal(true), revoked: z.literal(false), votes: z.int(), needed: z.int() }),
    z.object({
      ok: z.literal(false),
      reason: z.enum(["signed_out", "forbidden", "invalid", "not_found", "self", "last_admin", "already_voted", "rate_limited"]),
    }),
  ]),
);

const StaffAuditEntrySchema = named(
  "StaffAuditEntry",
  "One row of the staff audit log (#77). `actorId` and `actorName` are null when the operator acted.",
  z.object({
    id: z.int(),
    actorId: z.string().nullable(),
    actorName: z.string().nullable(),
    action: z.string(),
    targetAccount: z.string().nullable(),
    targetAccountName: z.string().nullable(),
    targetRoom: z.string().nullable(),
    grantId: z.int().nullable(),
    outcome: z.string(),
    detail: z.string().nullable(),
    at: z.int(),
  }),
);

export const StaffAuditResponseSchema = named(
  "StaffAuditResponse",
  "Newest-first page of staff audit entries (#77). `next` is the `before` cursor for older entries, or null on the last page. Staff only (`view_audit`).",
  z.union([
    z.object({ ok: z.literal(true), entries: z.array(StaffAuditEntrySchema), next: z.string().nullable() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid_cursor", "rate_limited"]) }),
  ]),
);

const StaffRunningShipPlayerSchema = named(
  "StaffRunningShipPlayer",
  "A signed-in player currently aboard a running ship (#433). Display name only; never role, character or seat state.",
  z.object({
    accountId: z.string(),
    displayName: z.string(),
  }),
);

const StaffRunningShipSchema = named(
  "StaffRunningShip",
  "One running multiplayer ship, for moderators (#433). Never holds roles, character state, chat or logs.",
  z.object({
    roomId: z.string(),
    language: z.enum(LOBBY_LANGUAGES).nullable(),
    launchedAt: z.int(),
    seats: z.int(),
    boarding: z.boolean(),
    players: z.array(StaffRunningShipPlayerSchema),
  }),
);

export const StaffShipsResponseSchema = named(
  "StaffShipsResponse",
  "Running multiplayer ships, newest first (#433). Staff only (`view_ships`); each view is audited.",
  z.union([
    z.object({
      ok: z.literal(true),
      ships: z.array(StaffRunningShipSchema),
      deployment: z.string().meta({ description: "This deployment's name, which a retire must repeat (`deployment`)." }),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid_language", "rate_limited"]) }),
  ]),
);

export const StaffRetireShipRequestSchema = named(
  "StaffRetireShipRequest",
  "Force-end a running multiplayer ship (#353). Admin only (`retire_ship`).",
  z.object({
    roomId: z.string().regex(/^[A-Za-z0-9-]{1,64}$/),
    reason: staffReason.meta({ description: `Required. Kept in the audit log, staff only; cut to ${MAX_STAFF_REASON_LENGTH} characters.` }),
    deployment: z.string().max(64).meta({ description: "The deployment's name as typed by the admin; must match the running-ships list's `deployment`." }),
    unreadable: z
      .literal(true)
      .optional()
      .meta({
        description:
          "Confirms retiring a ship this build can't load (answered `unreadable` before): its accounts are freed and its snapshot deleted, with no record and no replay.",
      }),
  }),
);
export type StaffRetireShipRequestBody = z.infer<typeof StaffRetireShipRequestSchema>;

export function parseStaffRetireShip(value: unknown): StaffRetireShipRequestBody | null {
  const result = StaffRetireShipRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffRetireShipResponseSchema = named(
  "StaffRetireShipResponse",
  "`wrong_deployment`: `deployment` doesn't name this deployment. `not_found`: no running multiplayer ship with that ID (ended, already retired, never launched, or single player). `unreadable`: the ship was saved by a build this one can't read; resend with `unreadable: true` to retire it without a record or replay (`withoutReplay` on success). `failed`: the room could not be reached or failed to persist.",
  z.union([
    z.object({ ok: z.literal(true), withoutReplay: z.literal(true).optional() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "wrong_deployment", "not_found", "unreadable", "failed", "rate_limited"]) }),
  ]),
);

// ---- Setups (shared/src/setups.ts)

const LobbyLanguageSchema = named("LobbyLanguage", "A lobby language.", z.enum(LOBBY_LANGUAGES));

const SetupTextsSchema = named(
  "SetupTexts",
  "A setup's name and description in each language it has, at least one. The description may be empty.",
  z.partialRecord(
    LobbyLanguageSchema,
    z.strictObject({ name: z.string().max(nameRawCap(MAX_SETUP_NAME_LENGTH)), description: z.string().max(MAX_SETUP_DESCRIPTION_LENGTH) }),
  ),
);

const SetupKnobsSchema = named(
  "SetupKnobs",
  `A setup's rules. A fixed \`mushCount\` must leave at least ${MUSH_SEAT_MARGIN} seats to humans (at most \`seats\` - ${MUSH_SEAT_MARGIN}).`,
  z.strictObject({
    seats: z.int().min(MIN_SEATS).max(MAX_SEATS),
    preselectionDays: z.int().min(MIN_PRESELECTION_DAYS).max(MAX_PRESELECTION_DAYS),
    mushCount: z.literal(MUSH_COUNTS).meta({ description: "`auto`: 2 Mush above 8 players, otherwise 1." }),
    cycleHours: z.literal(CYCLE_HOURS),
  }),
);

const setupFields = {
  id: z.string().min(1).max(MAX_SETUP_ID_LENGTH),
  text: SetupTextsSchema,
  ownerName: z.string().max(MAX_NAME_LENGTH).meta({ description: "The owner's current display name." }),
  version: z.int().min(1).meta({ description: "1 for a new setup; each new version follows the newest." }),
  previousId: z.string().min(1).max(MAX_SETUP_ID_LENGTH).optional().meta({ description: "The version this one follows; present exactly when `version` > 1." }),
  rulesVersion: z.string().max(MAX_RULES_VERSION_LENGTH).meta({ description: "The rules build it was posted under. Display only." }),
  createdAt: z.int().min(0).meta({ description: "Unix ms." }),
};

const SetupSchema = named("Setup", "A posted setup (or the standard one).", z.strictObject({ ...setupFields, knobs: SetupKnobsSchema }));

const SetupRecordSchema = named(
  "SetupRecord",
  "A setup found by ID, any version. `knobs` is null when it no longer validates; `latest`: it is its setup's newest version.",
  z.strictObject({ ...setupFields, knobs: SetupKnobsSchema.nullable(), latest: z.boolean() }),
);

export const SetupListResponseSchema = named(
  "SetupListResponse",
  "The newest version of every setup that validates, newest first, in every language. `mine` is null when signed out.",
  z.object({
    setups: z.array(SetupSchema),
    mine: z
      .object({
        ids: z.array(z.string()).meta({ description: "This account's setups in the list." }),
        setups: z.int().meta({ description: "New setups posted, toward the cap of 50." }),
        posts: z.int().meta({ description: "Posts in all, new versions too, toward the cap of 500." }),
      })
      .nullable(),
  }),
);

export const SetupLookupResponseSchema = named("SetupLookupResponse", "A setup by ID.", z.object({ setup: SetupRecordSchema }));

export const PostSetupRequestSchema = named(
  "PostSetupRequest",
  "A new setup, or with `previousId` a new version of one of this account's setups (its newest). The texts are moderated when posted.",
  z.strictObject({
    text: SetupTextsSchema,
    knobs: SetupKnobsSchema,
    previousId: z.string().min(1).max(MAX_SETUP_ID_LENGTH).optional(),
  }),
);

export const PostSetupResponseSchema = named(
  "PostSetupResponse",
  "`invalid`: a malformed body or knobs. `setup_cap`, `post_cap`: the account's caps (50 setups, 500 posts). `not_found`, `not_owner`, `not_latest`: about `previousId`. A text error names its language in `lang`.",
  z.union([
    z.object({ ok: z.literal(true), setup: SetupSchema }),
    z.object({
      ok: z.literal(false),
      reason: z.enum([
        "no_text",
        "name_empty",
        "name_too_long",
        "description_too_long",
        "invalid",
        "signed_out",
        "rate_limited",
        "setup_cap",
        "post_cap",
        "not_found",
        "not_owner",
        "not_latest",
      ]),
      lang: LobbyLanguageSchema.optional(),
    }),
  ]),
);

// ---- Finished games (shared/src/finishedGames.ts)

const RoleSchema = z.enum(["human", "mush"]);
const CharacterIdSchema = named("CharacterId", "A character.", z.enum(CHARACTERS.map((c) => c.id) as [CharacterId, ...CharacterId[]]));

export const FinishedGameSchema = named(
  "FinishedGame",
  "A finished game (only multiplayer ones in the list). `id` is its room's. Times are Unix ms; `cycles` counts from launch.",
  z.object({
    id: z.string(),
    language: LobbyLanguageSchema.nullable(),
    startedAt: z.int(),
    endedAt: z.int(),
    cycles: z.int(),
    cyclesPerDay: z.int().min(1).nullable().meta({ description: "The ship's cycles per day; null for a game recorded before it was stored." }),
    winner: z.enum(["mush", "humans"]).nullable(),
    ending: z.enum(["sol", "eden", "humans_dead", "ship_destroyed", "retired"]),
    crew: z.array(
      z.object({
        seat: z.string().meta({ description: "The player's seat; a Transfer moves a player to another character, not another seat." }),
        name: z.string().nullable().meta({ description: "The player's current name; null if it fails name moderation, for a bot, and for a deleted account." }),
        deleted: z.literal(true).optional().meta({ description: "The player's account no longer exists." }),
        isBot: z.boolean(),
        startCharacter: CharacterIdSchema,
        endCharacter: CharacterIdSchema,
        startRole: RoleSchema.meta({ description: "When the Mush were chosen: `mush` is an alpha Mush." }),
        endRole: RoleSchema.meta({ description: "At the end: `mush` after a `human` start is a beta Mush." }),
        alive: z.boolean(),
        commentary: z.string().nullable().meta({ description: "The player's final post-game commentary, or null if none (always null in single player)." }),
        upvotes: z.int().min(0).meta({ description: "Upvotes received in post-game; 0 when none (always 0 in single player)." }),
        glory: z.int().nullable().meta({ description: "Final glory score; null for a staff-retired ship or a game recorded before glory was stored." }),
      }),
    ),
    singlePlayer: z.boolean().meta({ description: "A single-player game. Only `GET /api/games/<id>` can return one (to its player); the list never does." }),
    disqualified: z.boolean().meta({ description: "Staff disqualified the whole game (#663): its stats and glory don't count. Never says that only some players are." }),
  }),
);

const StoredStatsSchema = z
  .record(z.string(), z.number())
  .nullable()
  .meta({ description: "Stat id -> value, every stat recorded (including 0 for minimum-watermark ship stats); null when not recorded (a staff-retired ship, or a game from before stats were kept)." });

export const FinishedGameStatsSchema = named(
  "FinishedGameStats",
  "A finished game's stats (#568): the ship's and each seat's (keyed by seat; a Transfer keeps a player's stats on their seat). Stat ids may be added or renamed over time.",
  z.object({ shipStats: StoredStatsSchema, crew: z.record(z.string(), StoredStatsSchema) }),
);

/**
 * Not held to `FinishedGameEnd`: the crew reveal and the final trackers are the game's own view types, described here
 * only in words (as a replay chunk's steps are). The top-level fields are checked.
 */
export const FinishedGameEndSchema = named(
  "FinishedGameEnd",
  "What a finished game's ended post-game page shows every player (#792), from its replay's last frame: the verdict, the crew reveal, the ship's stats, the final trackers and the rebel bases, plus each seat's post-game commentary and upvotes (null in single player).",
  z.object({
    winner: z.enum(["mush", "humans"]),
    ending: z.enum(["sol", "eden", "humans_dead", "ship_destroyed"]),
    cycle: z.int(),
    cyclesPerDay: z.int().min(1),
    crew: z.array(z.record(z.string(), z.unknown()).meta({ description: "One seat's reveal (shared `CrewReveal`), in seat order." })),
    shipStats: z.record(z.string(), z.number()),
    finalTrackers: z.record(z.string(), z.unknown()).meta({ description: "The ship's real tracker state at the end (shared `FinalTrackers`)." }),
    rebels: z.record(z.string(), z.enum(["complete", "transmitting", "lost"])),
    humansLeft: z
      .object({
        start: z.int().meta({ description: "Everyone aboard when the Mush were chosen." }),
        moments: z.array(
          z.object({
            kind: z.enum(["chosen", "converted", "died", "cured"]).meta({ description: "`cured` adds a human; the others take one away." }),
            cycle: z.int(),
            mind: z.string().meta({ description: "The seat it happened to." }),
            character: CharacterIdSchema,
            input: z.int().optional().meta({ description: "The replay step it happened in." }),
          }),
        ),
      })
      .nullable()
      .meta({ description: "Humans left over the game; null for a game from before this was kept." }),
    postGame: z.record(z.string(), z.object({ commentary: z.string().nullable(), upvotes: z.int().min(0) })).nullable(),
    singlePlayer: z.boolean(),
  }),
);

export const UnreadableSchema = named(
  "Unreadable",
  "The game's end can't be read from its replay: recorded by an older build in a shape this one can't read, or a staff-retired ship.",
  z.object({ error: z.literal("end_unreadable") }),
);

export const GameEndConflictSchema = named(
  "GameEndConflict",
  "`not_ready`: the replay isn't copied yet; try again later. `end_unreadable`: its end can't be read (an older build's shape, or a staff-retired ship).",
  z.union([z.object({ error: z.literal("not_ready") }), z.object({ error: z.literal("end_unreadable") })]),
);

export const PublicProfileSchema = named(
  "PublicProfile",
  "A player's public profile. `name` is the current name, null if it fails name moderation; `createdAt` is Unix ms.",
  z.object({ publicId: z.string().regex(PUBLIC_ID), name: z.string().nullable(), createdAt: z.int() }),
);

export const FinishedGamesResponseSchema = named(
  "FinishedGamesResponse",
  "Finished multiplayer games, newest first. `next` is the cursor for the page of older games (`before`), or null on the last page.",
  z.object({ games: z.array(FinishedGameSchema), next: z.string().nullable() }),
);

export const WatchableShipsResponseSchema = named(
  "WatchableShipsResponse",
  "Running multiplayer ships that can be watched, newest first. `id` is the ship's room; `day` is its day eight cycles ago, as spectators see it.",
  z.object({ ships: z.array(z.object({ id: z.string(), language: LobbyLanguageSchema.nullable(), day: z.int().min(1) })) }),
);

export const StaffRetiredShipsResponseSchema = named(
  "StaffRetiredShipsResponse",
  "Staff-retired multiplayer ships, newest first (#353). Staff only (`view_ships`); each view is audited.",
  z.union([
    z.object({ ok: z.literal(true), games: z.array(FinishedGameSchema), next: z.string().nullable() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid_cursor", "rate_limited"]) }),
  ]),
);

// ---- Replays (shared/src/replayChunks.ts)

export const ReplayIndexSchema = named(
  "ReplayIndex",
  "A finished game's replay index. `v` is the history format of every chunk. Times are Unix ms.",
  z.object({
    v: z.int(),
    roomId: z.string(),
    rulesVersion: z.string(),
    stateVersion: z.int().optional().meta({ description: "The stored-state version of the build that wrote the index. Missing on older indexes." }),
    endedAt: z.int(),
    realTime: z
      .boolean()
      .optional()
      .meta({ description: "The game's cycles ran on a clock (multiplayer): the replay shows the countdown. Missing on older indexes, read as false." }),
    seats: z.array(
      z.object({
        seat: z.string(),
        role: RoleSchema.meta({ description: "When the Mush were chosen." }),
        character: CharacterIdSchema.meta({ description: "When the Mush were chosen." }),
      }),
    ),
    chunks: z.array(
      z.object({
        cycle: z.int().meta({ description: "The game cycle of the full copy the chunk starts from." }),
        firstInput: z.int(),
        inputs: z.int(),
        from: z.int(),
        to: z.int(),
      }),
    ),
    moments: z
      .array(
        z.object({
          kind: z.enum(KEY_MOMENT_KINDS),
          cycle: z.int(),
          public: z.literal(true).optional().meta({ description: "Everyone could know of it, so a room's public view shows it too." }),
          knownBy: z.array(z.string()).meta({ description: "The seats who knew of it when it happened." }),
          character: CharacterIdSchema.optional(),
          cause: z.enum(DEATH_CAUSES).optional().meta({ description: "What they died of. Missing in a replay from before it was kept." }),
          title: z.enum(TITLE_IDS).optional(),
          project: z.enum(PROJECT_IDS as [ProjectId, ...ProjectId[]]).optional(),
          research: z.enum(RESEARCH_IDS).optional(),
          destination: z.enum(["sol", "eden"]).optional(),
          input: z.int().optional().meta({ description: "The replay step it happened in; -1 is the launch." }),
          at: z.int().optional(),
        }),
      )
      .optional()
      .meta({ description: "The game's key moments, in order. Missing for a game from before they were kept." }),
  }),
);

/** Not held to `ChunkEntry`: a history step is the whole full view and its changes, described here only in words. */
export const ReplayChunkSchema = named(
  "ReplayChunk",
  "One chunk of a replay, in record order: each input's server time and its history step. The first step carries a full copy of the view (`full` or `base`), so the chunk rebuilds by itself (shared `rebuildHistory`).",
  z.array(z.object({ at: z.int(), history: z.record(z.string(), z.unknown()).meta({ description: "A history step (shared `HistoryStep`)." }) })),
);

export const ReplayChatSchema = named(
  "ReplayChat",
  "Every moderated chat message of a finished game, in `id` order (#606). Same fields the replay chunks carry; raw text stays in moderator-only storage.",
  z.array(z.record(z.string(), z.unknown()).meta({ description: "A moderated chat message (shared `ChatMessage`)." })),
);

export const NotReadySchema = named(
  "NotReady",
  "The game has ended but its replay isn't copied yet; try again later.",
  z.object({ error: z.literal("not_ready") }),
);

export const InvalidCursorSchema = named("InvalidCursor", "A `before` cursor that isn't one from `next`.", z.object({ error: z.literal("invalid_cursor") }));

// ---- Player & message reports (shared/src/playerReports.ts, #74)

const ReportReasonSchema = named("ReportReason", "Report reason: a group of code-of-conduct rules.", z.enum(REPORT_REASONS));

export const SubmitReportRequestSchema = named(
  "SubmitReportRequest",
  "File a player, message, joke or post-it report in a multiplayer game (#74, #978). The answer never says who wrote a joke or a post-it. Notes are not chat-filtered (moderators only).",
  z.discriminatedUnion("targetKind", [
    z.object({
      roomId: z.string().min(1).max(64),
      targetKind: z.literal("player"),
      target: z.string().min(1).max(32),
      targetBy: z.enum(["body", "seat"]).optional(),
      reason: ReportReasonSchema,
      note: z.string().max(MAX_REPORT_NOTE_LENGTH).optional(),
      cycle: z.int().min(1).nullable().optional(),
    }),
    z.object({
      roomId: z.string().min(1).max(64),
      targetKind: z.literal("message"),
      channel: z.string().min(1).max(128),
      seq: z.int().min(0),
      reason: ReportReasonSchema,
      note: z.string().max(MAX_REPORT_NOTE_LENGTH).optional(),
    }),
    z.object({
      roomId: z.string().min(1).max(64),
      targetKind: z.literal("joke"),
      body: z.string().min(1).max(32),
      seq: z.int().min(0),
      reason: ReportReasonSchema,
      note: z.string().max(MAX_REPORT_NOTE_LENGTH).optional(),
    }),
    z.object({
      roomId: z.string().min(1).max(64),
      targetKind: z.literal("post_it"),
      item: z.string().min(1).max(64),
      reason: ReportReasonSchema,
      note: z.string().max(MAX_REPORT_NOTE_LENGTH).optional(),
    }),
  ]),
);

export function parseSubmitReport(value: unknown): SubmitReportRequest | null {
  const result = SubmitReportRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const SubmitReportResponseSchema = named(
  "SubmitReportResponse",
  "A new report and a silently dropped repeat both answer ok. `daily_limit`: 10 reports per account per 24 hours.",
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({
      ok: z.literal(false),
      reason: z.enum([
        "signed_out",
        "invalid",
        "not_found",
        "not_participant",
        "single_player",
        "self_report",
        "bot_target",
        "daily_limit",
        "rate_limited",
      ]),
    }),
  ]),
);

export const ReportSeatsResponseSchema = named(
  "ReportSeatsResponse",
  "Maps each requested finished multiplayer room ID the signed-in account participated in to their own seat ID.",
  z.union([
    z.object({ ok: z.literal(true), seats: z.record(z.string(), z.string()) }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "invalid", "rate_limited"]) }),
  ]),
);

// ---- Site notifications (shared/src/notifications.ts, #22)

const noParams = z.record(z.string(), z.never());

const SiteNotificationSchema = named(
  "SiteNotification",
  "One notice: a kind and its parameters, rendered by the client in the player's language. `unknown`: a stored notice this server can't read; shown as a generic line, as is any kind the client doesn't know.",
  z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("test"), params: noParams }),
      z.object({
        kind: z.literal("sanction"),
        params: z.object({
          sanctionId: z.int(),
          sanctionKind: z.enum(SANCTION_KINDS),
          ruleCode: z.string().meta({ description: "The code-of-conduct rule cited." }),
          reason: z.string().nullable().meta({ description: "The reason written for the player, if any." }),
          expiresAt: z.int().nullable().meta({ description: "Unix ms when a ban ends; null for a permanent ban or another kind." }),
          resetName: z.string().nullable().meta({ description: "A name reset's new name." }),
          kicked: z.boolean().meta({ description: "Whether the player was removed from a game." }),
        }),
      }),
      z.object({
        kind: z.literal("sanction_revoked"),
        params: z.object({ sanctionId: z.int(), sanctionKind: z.enum(SANCTION_KINDS), viaAppeal: z.boolean() }),
      }),
      z.object({ kind: z.literal("appeal_rejected"), params: z.object({ sanctionId: z.int(), sanctionKind: z.enum(SANCTION_KINDS) }) }),
      z.object({
        kind: z.literal("disqualification_issued"),
        params: z.object({ roomId: z.string(), ruleCode: z.string().nullable(), reason: z.string().nullable() }),
      }),
      z.object({ kind: z.literal("disqualification_reversed"), params: z.object({ roomId: z.string() }) }),
      z.object({ kind: z.literal("inactive_kick"), params: noParams }),
      z.object({ kind: z.literal("unknown"), params: noParams }),
    ])
    .and(
      z.object({
        id: z.int(),
        createdAt: z.int().meta({ description: "Unix ms." }),
        read: z.boolean(),
      }),
    ),
);

export const NotificationsResponseSchema = named(
  "NotificationsResponse",
  `The signed-in account's newest notices first (at most ${NOTIFICATIONS_PAGE}), and how many of all its notices are unread.`,
  z.union([
    z.object({ ok: z.literal(true), notifications: z.array(SiteNotificationSchema), unread: z.int() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "rate_limited"]) }),
  ]),
);

export const MarkNotificationsReadRequestSchema = named(
  "MarkNotificationsReadRequest",
  "Marks the account's unread notices with `id <= upTo` read: send the newest id in the list fetched, so a notice that arrived since stays unread. With `kind`, only notices of that kind.",
  z.object({ upTo: z.int().min(0), kind: z.enum(NOTIFICATION_KINDS).optional() }),
);

export function parseMarkNotificationsRead(value: unknown): MarkNotificationsReadRequest | null {
  const result = MarkNotificationsReadRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const MarkNotificationsReadResponseSchema = named(
  "MarkNotificationsReadResponse",
  "How many notices stay unread (those newer than `upTo`).",
  z.union([z.object({ ok: z.literal(true), unread: z.int() }), z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "invalid", "rate_limited"]) })]),
);

export const TestNotificationResponseSchema = named(
  "TestNotificationResponse",
  "A test notice was written to the signed-in account.",
  z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "rate_limited"]) })]),
);

// ---- The player's own sanctions (#659)

const PlayerSanctionSchema = named(
  "PlayerSanction",
  "One of the caller's own sanctions: no staff member, no staff note.",
  z.object({
    id: z.int(),
    kind: z.enum(SANCTION_KINDS),
    ruleCode: z.string().meta({ description: "The code-of-conduct rule cited." }),
    reason: z.string().nullable().meta({ description: "The reason written for the player, if any." }),
    issuedAt: z.int(),
    expiresAt: z.int().nullable().meta({ description: "Bans: when it ends; null if permanent or not a ban." }),
    acknowledgedAt: z.int().nullable(),
    revokedAt: z.int().nullable(),
    resetName: z.string().nullable().meta({ description: "A name reset's new name." }),
    kicked: z.boolean().meta({ description: "Whether the player was removed from a game." }),
  }),
);

const PlayerAppealSchema = named(
  "PlayerAppeal",
  "One of the caller's own appeals: never who resolved it.",
  z.object({
    id: z.int(),
    sanctionId: z.int(),
    message: z.string(),
    status: z.enum(APPEAL_STATUSES),
    createdAt: z.int(),
    resolvedAt: z.int().nullable(),
    resolutionNote: z.string().nullable().meta({ description: "The note staff wrote for the player, if any." }),
  }),
);

const PlayerDisqualificationSchema = named(
  "PlayerDisqualification",
  "The caller's own disqualification from a finished game (#663). No other account is told of it, and it never names a staff member.",
  z.object({
    roomId: z.string(),
    gamePublic: z.boolean().meta({ description: "Whether the player can open the game's page: false for a ship staff retired." }),
    ruleCode: z.string().nullable(),
    reason: z.string().nullable(),
    issuedAt: z.int(),
    reversedAt: z.int().nullable(),
  }),
);

export const MySanctionsResponseSchema = named(
  "MySanctionsResponse",
  "The caller's own sanctions, appeals and disqualifications, each newest first.",
  z.union([
    z.object({
      ok: z.literal(true),
      sanctions: z.array(PlayerSanctionSchema),
      appeals: z.array(PlayerAppealSchema),
      disqualifications: z.array(PlayerDisqualificationSchema),
    }),
    z.object({ ok: z.literal(false), reason: z.literal("signed_out") }),
  ]),
);

export const AcknowledgeWarningResponseSchema = named(
  "AcknowledgeWarningResponse",
  "`not_found`: not one of the caller's warnings, or already acknowledged or revoked.",
  z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "not_found"]) })]),
);

export const AppealSanctionRequestSchema = named(
  "AppealSanctionRequest",
  "Appeal a sanction. The message is seen only by staff and its author, and is not chat-filtered.",
  z.object({ message: z.string().max(MAX_SANCTION_TEXT_LENGTH * 2).meta({ description: `1 to ${MAX_SANCTION_TEXT_LENGTH} characters once trimmed.` }) }),
);
export type AppealSanctionRequestBody = z.infer<typeof AppealSanctionRequestSchema>;

export function parseAppealSanction(value: unknown): AppealSanctionRequestBody | null {
  const result = AppealSanctionRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const AppealSanctionResponseSchema = named(
  "AppealSanctionResponse",
  "`not_found`: not one of the caller's sanctions. `already_revoked`: lifted already. `already_open`: an appeal of it is waiting. `appeal_cooldown`: less than 7 days since an appeal of it was rejected.",
  z.union([
    z.object({ ok: z.literal(true), appealId: z.int() }),
    z.object({
      ok: z.literal(false),
      reason: z.enum(["signed_out", "invalid", "not_found", "already_revoked", "already_open", "appeal_cooldown", "rate_limited"]),
    }),
  ]),
);

// ---- The staff player pages (#660)

const accountIdSchema = z.string().min(1).max(64);
const reportIdsSchema = z.array(z.int().positive()).max(MAX_REPORT_IDS);
const sanctionText = z.string().max(MAX_SANCTION_TEXT_LENGTH * 2);

export const StaffPlayerSearchResponseSchema = named(
  "StaffPlayerSearchResponse",
  `Accounts matching the search, at most ${MAX_PLAYER_MATCHES}: the exact account ID, then the start of a current name, then the start of a past name (ignoring case). Staff only (\`view_sanctions\`); each search is audited.`,
  z.union([
    z.object({
      ok: z.literal(true),
      players: z.array(
        z.object({
          accountId: z.string(),
          displayName: z.string(),
          pastName: z.string().nullable().meta({ description: "The earlier name that matched, when the current one didn't." }),
        }),
      ),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "rate_limited"]) }),
  ]),
);

const ActiveBanSchema = z.object({ sanctionId: z.int(), until: z.int().nullable().meta({ description: "Null: permanent." }) });

const StaffSanctionSchema = named(
  "StaffSanction",
  "A sanction as staff see it, with who issued or revoked it (null: the operator) and the staff note.",
  z.object({
    id: z.int(),
    kind: z.enum(SANCTION_KINDS),
    ruleCode: z.string(),
    reason: z.string().nullable(),
    issuedAt: z.int(),
    expiresAt: z.int().nullable(),
    acknowledgedAt: z.int().nullable(),
    revokedAt: z.int().nullable(),
    resetName: z.string().nullable(),
    kicked: z.boolean(),
    accountId: z.string().nullable(),
    staffNote: z.string().nullable(),
    roomId: z.string().nullable(),
    kickedRoomId: z.string().nullable(),
    issuedBy: z.string().nullable(),
    revokedBy: z.string().nullable(),
    revokeReason: z.string().nullable(),
    revokedViaAppealId: z.int().nullable(),
    forgiven: z.boolean().meta({ description: "Past the forgiveness period: shown, no longer counted." }),
  }),
);

const StaffAppealSchema = z.object({
  id: z.int(),
  sanctionId: z.int(),
  accountId: z.string().nullable(),
  message: z.string(),
  status: z.enum(APPEAL_STATUSES),
  createdAt: z.int(),
  resolvedBy: z.string().nullable(),
  resolvedAt: z.int().nullable(),
  resolutionNote: z.string().nullable(),
});

const StaffDisqualificationSchema = z.object({
  id: z.int(),
  roomId: z.string(),
  seat: z.string().nullable().meta({ description: "Null: the whole game." }),
  accountId: z.string().nullable(),
  sanctionId: z.int().nullable(),
  ruleCode: z.string().nullable(),
  reason: z.string().nullable(),
  issuedBy: z.string().nullable(),
  issuedAt: z.int(),
  reversedAt: z.int().nullable(),
  reversedBy: z.string().nullable(),
  reverseReason: z.string().nullable(),
});

const StaffReportSchema = z.object({
  id: z.int(),
  roomId: z.string(),
  reporterId: z.string(),
  targetKind: z.string(),
  reason: z.string(),
  note: z.string().nullable(),
  cycle: z.int().nullable(),
  status: z.enum(REPORT_STATUSES),
  createdAt: z.int(),
  outcome: z.enum(REPORT_OUTCOMES).nullable(),
  closedAt: z.int().nullable(),
  closedBy: z.string().nullable(),
  sanctions: z
    .array(z.object({ sanctionId: z.int(), kind: z.enum(SANCTION_KINDS), revokedAt: z.int().nullable() }))
    .meta({ description: "The sanctions it led to; `revokedAt` set: lifted since." }),
});

export const StaffPlayerResponseSchema = named(
  "StaffPlayerResponse",
  "One account's moderation record (the dossier). Staff only (`view_sanctions`); each read is audited. `names` maps every account ID the record mentions to its current name.",
  z.union([
    z.object({
      ok: z.literal(true),
      player: z.object({
        accountId: z.string(),
        displayName: z.string(),
        createdAt: z.int(),
        staffRoles: z.array(StaffRoleSchema),
        nameHistory: z.array(z.object({ oldName: z.string(), newName: z.string(), at: z.int() })),
        activeShip: z.string().nullable(),
        reports: z.array(StaffReportSchema),
        names: z.record(z.string(), z.string()),
        sanctions: z.array(StaffSanctionSchema),
        appeals: z.array(StaffAppealSchema),
        disqualifications: z.array(StaffDisqualificationSchema),
        standing: z.object({
          status: z.enum(["ok", "unacknowledged_warning", "game_ban", "site_ban"]),
          siteBan: ActiveBanSchema.nullable(),
          gameBan: ActiveBanSchema.nullable(),
          unacknowledgedWarning: z.object({ sanctionId: z.int() }).nullable(),
        }),
        suggestion: z.union([
          z.object({ kind: z.literal("warning") }),
          z.object({ kind: z.literal("game_ban"), durationMs: z.int().nullable() }),
        ]).meta({ description: "The advisory next step from the record; staff may choose otherwise." }),
        inactivityGames: z.int().meta({ description: `Games with an inactivity warning that count; above ${FREE_INACTIVITY_GAMES}, each is a violation.` }),
      }),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "not_found", "rate_limited"]) }),
  ]),
);

export const StaffCheckDiscordRequestSchema = named(
  "StaffCheckDiscordRequest",
  "Check whether a Discord user ID is the one linked to an account (`view_sanctions`).",
  z.object({ discordId: z.string().regex(DISCORD_USER_ID).meta({ description: "The numeric Discord user ID, as a string." }) }),
);
export type StaffCheckDiscordRequestBody = z.infer<typeof StaffCheckDiscordRequestSchema>;

export function parseStaffCheckDiscord(value: unknown): StaffCheckDiscordRequestBody | null {
  const result = StaffCheckDiscordRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffCheckDiscordResponseSchema = named(
  "StaffCheckDiscordResponse",
  "Only the result, never a Discord ID. `mismatch` doesn't say whether the ID belongs to another account. `not_linked`: the account has no Discord. `invalid`: not a numeric Discord user ID.",
  z.union([
    z.object({ ok: z.literal(true), result: z.enum(DISCORD_CHECK_RESULTS) }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "not_found", "rate_limited"]) }),
  ]),
);

export const StaffIssueSanctionRequestSchema = named(
  "StaffIssueSanctionRequest",
  "Issue a sanction (`sanction`). Only on an account of a lower rank. A kick, a site ban, and a game ban with `alsoKick` remove the player from the ship they are aboard.",
  z.object({
    accountId: accountIdSchema,
    kind: z.enum(SANCTION_KINDS),
    ruleCode: z.string().max(32).meta({ description: "A code-of-conduct rule." }),
    reason: sanctionText.optional().meta({ description: `Shown to the player; trimmed, cut to ${MAX_SANCTION_TEXT_LENGTH} characters.` }),
    staffNote: sanctionText.optional().meta({ description: `Staff only; trimmed, cut to ${MAX_SANCTION_TEXT_LENGTH} characters.` }),
    durationMs: z.int().positive().nullable().optional().meta({ description: "Bans only; omitted or null is permanent." }),
    alsoKick: z.boolean().optional(),
    roomId: z.string().max(64).optional().meta({ description: "The game the violation happened in." }),
    reportIds: reportIdsSchema.optional().meta({ description: "Reports against the account that it answers: closed as upheld if open, and linked to it (#961)." }),
  }),
);
export type StaffIssueSanctionRequestBody = z.infer<typeof StaffIssueSanctionRequestSchema>;

export function parseStaffIssueSanction(value: unknown): StaffIssueSanctionRequestBody | null {
  const result = StaffIssueSanctionRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffIssueSanctionResponseSchema = named(
  "StaffIssueSanctionResponse",
  "`roomActionFailed`: the sanction is recorded, but the running ship didn't do its part (kick, rename); retry it. `outranked`: the account ranks at or above the caller. `not_aboard`: a kick, with no ship to kick from.",
  z.union([
    z.object({ ok: z.literal(true), sanction: StaffSanctionSchema, roomActionFailed: z.boolean() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "rate_limited", ...ISSUE_REFUSALS]) }),
  ]),
);

export const StaffRevokeSanctionRequestSchema = named(
  "StaffRevokeSanctionRequest",
  "Lift a sanction (`sanction`). Only on an account of a lower rank.",
  z.object({ reason: sanctionText.optional().meta({ description: `Staff only; trimmed, cut to ${MAX_SANCTION_TEXT_LENGTH} characters.` }) }),
);
export type StaffRevokeSanctionRequestBody = z.infer<typeof StaffRevokeSanctionRequestSchema>;

export function parseStaffRevokeSanction(value: unknown): StaffRevokeSanctionRequestBody | null {
  const result = StaffRevokeSanctionRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffRevokeSanctionResponseSchema = named(
  "StaffRevokeSanctionResponse",
  "`outranked`: the sanctioned account ranks at or above the caller.",
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "outranked", "not_found", "already_revoked", "rate_limited"]) }),
  ]),
);

export const StaffRetryRoomResponseSchema = named(
  "StaffRetryRoomResponse",
  "Runs the sanction's kick or rename on the running ship again; issues nothing. `outranked`: the sanctioned account ranks at or above the caller. `revoked`: lifted. `ended`: a ban that has run out. `renamed`: a name reset whose account has picked another name since.",
  z.union([
    z.object({ ok: z.literal(true), roomActionFailed: z.boolean() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "outranked", "not_found", "revoked", "ended", "renamed", "rate_limited"]) }),
  ]),
);

// ---- Disqualifications (#663)

export const StaffGameResponseSchema = named(
  "StaffGameResponse",
  "A finished multiplayer game's players and disqualifications (reversed ones included, newest first). Staff only (`disqualify`); each read is audited. `names` maps every account ID mentioned to its current name.",
  z.union([
    z.object({
      ok: z.literal(true),
      game: z.object({
        roomId: z.string(),
        endedAt: z.int(),
        retired: z.boolean().meta({ description: "Staff retired the ship: its whole-game disqualification can't be reversed." }),
        players: z.array(
          z.object({
            seat: z.string(),
            accountId: z.string(),
            character: CharacterIdSchema,
            outranked: z.boolean().meta({ description: "They rank at or above the caller, who can't disqualify them." }),
          }),
        ),
        disqualifications: z.array(StaffDisqualificationSchema),
        sanctions: z
          .array(z.object({ sanctionId: z.int(), accountId: z.string(), kind: z.enum(SANCTION_KINDS), issuedAt: z.int() }))
          .meta({ description: "The players' sanctions that aren't lifted, which a disqualification can be linked to." }),
        names: z.record(z.string(), z.string()),
      }),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "not_found", "rate_limited"]) }),
  ]),
);

export const StaffDisqualifyRequestSchema = named(
  "StaffDisqualifyRequest",
  "Disqualify a finished multiplayer game, or the players in `seats` (`disqualify`): all of them or none. Players only of a lower rank.",
  z.object({
    roomId: z.string().min(1).max(64),
    seats: z.array(z.string().min(1).max(8)).min(1).max(MAX_DISQUALIFIED_SEATS).optional().meta({ description: "Omitted: the whole game." }),
    sanctionId: z.int().positive().optional().meta({ description: "A sanction that isn't lifted (an ended ban counts) on one of the game's players, or on the one player in `seats`." }),
    ruleCode: z.string().max(32).optional().meta({ description: "A code-of-conduct rule, if one was broken." }),
    reason: sanctionText.optional().meta({
      description: `Shown to the players disqualified, or staff only for a whole game; trimmed, cut to ${MAX_SANCTION_TEXT_LENGTH} characters.`,
    }),
  }),
);
export type StaffDisqualifyRequestBody = z.infer<typeof StaffDisqualifyRequestSchema>;

export function parseStaffDisqualify(value: unknown): StaffDisqualifyRequestBody | null {
  const result = StaffDisqualifyRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffDisqualifyResponseSchema = named(
  "StaffDisqualifyResponse",
  "`already_disqualified`: the game, or a player named, is already; nothing changed. `outranked`: a player ranks at or above the caller.",
  z.union([
    z.object({ ok: z.literal(true), ids: z.array(z.int()) }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "rate_limited", ...DISQUALIFY_REFUSALS]) }),
  ]),
);

export const StaffReverseDisqualificationRequestSchema = named(
  "StaffReverseDisqualificationRequest",
  "Reverse a disqualification (`disqualify`).",
  z.object({ reason: sanctionText.optional().meta({ description: `Staff only; trimmed, cut to ${MAX_SANCTION_TEXT_LENGTH} characters.` }) }),
);
export type StaffReverseDisqualificationRequestBody = z.infer<typeof StaffReverseDisqualificationRequestSchema>;

export function parseStaffReverseDisqualification(value: unknown): StaffReverseDisqualificationRequestBody | null {
  const result = StaffReverseDisqualificationRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffReverseDisqualificationResponseSchema = named(
  "StaffReverseDisqualificationResponse",
  "`outranked`: the disqualified player ranks at or above the caller. `retired_ship`: a retired ship stays disqualified.",
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({
      ok: z.literal(false),
      reason: z.enum(["signed_out", "forbidden", "invalid", "outranked", "not_found", "already_reversed", "retired_ship", "rate_limited"]),
    }),
  ]),
);

// ---- The staff appeals queue (#662)

export const StaffAppealsResponseSchema = named(
  "StaffAppealsResponse",
  `At most ${APPEALS_PAGE} appeals with their sanctions: open ones oldest first, resolved ones newest first. Staff only (\`view_sanctions\`); each read is audited. \`names\` maps every account ID mentioned to its current name.`,
  z.union([
    z.object({
      ok: z.literal(true),
      appeals: z.array(
        StaffAppealSchema.extend({
          sanction: StaffSanctionSchema,
          activeDisqualifications: z.int().meta({ description: "Active disqualifications linked to the sanction, which accepting can reverse." }),
          blocked: z.enum(["not_independent", "outranked"]).nullable().meta({ description: "Why the caller may not resolve it, if they may not." }),
        }),
      ),
      names: z.record(z.string(), z.string()),
      next: z.int().nullable().meta({ description: "The next page's `cursor`, or null." }),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "rate_limited"]) }),
  ]),
);

export const StaffResolveAppealRequestSchema = named(
  "StaffResolveAppealRequest",
  "Accept or reject an open appeal (`resolve_appeal`). Accepting lifts the sanction.",
  z.object({
    decision: z.enum(["accept", "reject"]),
    note: sanctionText.optional().meta({ description: `Shown to the player; trimmed, cut to ${MAX_SANCTION_TEXT_LENGTH} characters.` }),
    reverseDisqualifications: z.boolean().optional().meta({ description: "Accepting also reverses the disqualifications linked to the sanction; default true." }),
  }),
);
export type StaffResolveAppealRequestBody = z.infer<typeof StaffResolveAppealRequestSchema>;

export function parseStaffResolveAppeal(value: unknown): StaffResolveAppealRequestBody | null {
  const result = StaffResolveAppealRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffResolveAppealResponseSchema = named(
  "StaffResolveAppealResponse",
  "`not_independent`: the caller issued the sanction, or it is against them. `outranked`: the player ranks at or above the caller. `not_open`: resolved already, or closed because the sanction was lifted.",
  z.union([
    z.object({ ok: z.literal(true), status: z.enum(["accepted", "rejected"]) }),
    z.object({
      ok: z.literal(false),
      reason: z.enum(["signed_out", "forbidden", "invalid", "not_found", "not_open", "not_independent", "outranked", "rate_limited"]),
    }),
  ]),
);

// ---- The staff reports queue (#961)

export const StaffReportsResponseSchema = named(
  "StaffReportsResponse",
  `At most ${REPORT_GROUPS_PAGE} groups of open or closed reports, by game and reported account. Staff only (\`view_reports\`); each read is audited. \`names\` maps the reported account IDs to their current names.`,
  z.union([
    z.object({
      ok: z.literal(true),
      groups: z.array(
        z.object({
          roomId: z.string(),
          accountId: z.string(),
          count: z.int(),
          oldestAt: z.int(),
          newestAt: z.int(),
          finished: z.boolean().meta({ description: "The game has finished, so its replay can be watched." }),
        }),
      ),
      names: z.record(z.string(), z.string()),
      next: z.string().nullable().meta({ description: "The next page's `cursor`, or null." }),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "rate_limited"]) }),
  ]),
);

/** A chat channel. A string to the document, since shared's `ChannelId` is a union of template types; only ever sent, never parsed. */
const ChannelIdSchema = z.string() as unknown as z.ZodType<ChannelId>;

const ReportContextMessageSchema = z.object({
  id: z.int(),
  channel: ChannelIdSchema,
  seq: z.int(),
  from: z.string().nullable(),
  character: CharacterIdSchema.optional(),
  at: z.int().optional(),
  cycle: z.int(),
  text: z.string().meta({ description: "The filtered text. Empty on a system message." }),
  system: z.boolean().optional(),
  viaCamera: z.literal(true).optional(),
  cited: z.literal(true).optional().meta({ description: "The reported message." }),
});

export const StaffReportGroupResponseSchema = named(
  "StaffReportGroupResponse",
  "Every open or closed report against one account in one game, newest first; a message report with its stored chat context. Staff only (`view_reports`); each read is audited.",
  z.union([
    z.object({
      ok: z.literal(true),
      reports: z.array(
        StaffReportSchema.extend({
          channel: ChannelIdSchema.nullable(),
          context: z.array(ReportContextMessageSchema).nullable(),
          writing: z
            .object({ text: z.string(), at: z.int() })
            .nullable()
            .meta({ description: "A reported joke's or post-it's filtered text, and when it was written." }),
        }),
      ),
      names: z.record(z.string(), z.string()),
      linkable: z.array(z.object({ sanctionId: z.int(), kind: z.enum(SANCTION_KINDS), issuedAt: z.int() })),
    }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "rate_limited"]) }),
  ]),
);

export const StaffCloseReportsRequestSchema = named(
  "StaffCloseReportsRequest",
  "Close reports of one group (`close_reports`): as upheld and linked to `sanctionId`, a sanction of that account that isn't lifted, or as dismissed when it is null. Send the ids that were on screen, so one filed since stays open.",
  z.object({
    roomId: z.string().min(1).max(64),
    accountId: accountIdSchema,
    reportIds: reportIdsSchema.min(1),
    sanctionId: z.int().positive().nullable(),
  }),
);
export type StaffCloseReportsRequestBody = z.infer<typeof StaffCloseReportsRequestSchema>;

export function parseStaffCloseReports(value: unknown): StaffCloseReportsRequestBody | null {
  const result = StaffCloseReportsRequestSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const StaffCloseReportsResponseSchema = named(
  "StaffCloseReportsResponse",
  "`closed`: how many were still open. One closed already keeps its first outcome, moderator and time.",
  z.union([
    z.object({ ok: z.literal(true), closed: z.int() }),
    z.object({ ok: z.literal(false), reason: z.enum(["signed_out", "forbidden", "invalid", "rate_limited"]) }),
  ]),
);

// ---- Errors any route may answer

export const SiteBannedSchema = named(
  "SiteBanned",
  "The account is site-banned (#659): refused on staff routes and on every mutating route but its notices and sanctions (403).",
  z.object({ ok: z.literal(false), error: z.literal("site_banned"), reason: z.literal("site_banned") }),
);

export const RateLimitedSchema = named(
  "RateLimited",
  "Too many requests from this address or account (429, with Retry-After).",
  z.object({ ok: z.literal(false), error: z.literal("rate_limited"), reason: z.literal("rate_limited") }),
);

export const NotFoundSchema = named("NotFound", "No such route, setup or game (a running game, or another account's single-player game, answers this too).", z.object({ error: z.literal("not_found") }));

// ---- The schemas hold to shared's types

/** True when each of A and B is assignable to the other. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Expect<T extends true> = T;

/** Never used: compiling it is the check (see the top of this file). */
export type SchemasMatchShared = [
  Expect<Same<z.infer<typeof MeResponseSchema>, MeResponse>>,
  Expect<Same<z.infer<typeof SignupResponseSchema>, SignupResponse>>,
  Expect<Same<z.infer<typeof RenameResponseSchema>, RenameResponse>>,
  Expect<Same<z.infer<typeof DoubleMushOddsResponseSchema>, DoubleMushOddsResponse>>,
  Expect<Same<z.infer<typeof SetupListResponseSchema>, SetupListResponse>>,
  Expect<Same<z.infer<typeof SetupLookupResponseSchema>, SetupLookupResponse>>,
  Expect<Same<z.infer<typeof PostSetupRequestSchema>, PostSetupRequest>>,
  Expect<Same<z.infer<typeof PostSetupResponseSchema>, PostSetupResponse>>,
  Expect<Same<z.infer<typeof FinishedGameSchema>, FinishedGame>>,
  Expect<Same<z.infer<typeof FinishedGameStatsSchema>, FinishedGameStats>>,
  Expect<Same<z.infer<typeof FinishedGamesResponseSchema>, FinishedGamesResponse>>,
  Expect<Same<z.infer<typeof WatchableShipsResponseSchema>, WatchableShipsResponse>>,
  Expect<Same<z.infer<typeof PublicProfileSchema>, PublicProfile>>,
  Expect<Same<z.infer<typeof ReplayIndexSchema>, ReplayIndex>>,
  Expect<Same<z.infer<typeof StaffGrantRequestSchema>, StaffGrantRequest>>,
  Expect<Same<z.infer<typeof StaffRevokeRequestSchema>, StaffRevokeRequest>>,
  Expect<Same<z.infer<typeof StaffListResponseSchema>, StaffListResponse>>,
  Expect<Same<z.infer<typeof StaffGrantResponseSchema>, StaffGrantResponse>>,
  Expect<Same<z.infer<typeof StaffRevokeResponseSchema>, StaffRevokeResponse>>,
  Expect<Same<z.infer<typeof StaffAuditResponseSchema>, StaffAuditResponse>>,
  Expect<Same<z.infer<typeof StaffShipsResponseSchema>, StaffShipsResponse>>,
  Expect<Same<z.infer<typeof StaffRetireShipRequestSchema>, StaffRetireShipRequest>>,
  Expect<Same<z.infer<typeof StaffRetireShipResponseSchema>, StaffRetireShipResponse>>,
  Expect<Same<z.infer<typeof StaffRetiredShipsResponseSchema>, StaffRetiredShipsResponse>>,
  Expect<Same<z.infer<typeof SubmitReportRequestSchema>, SubmitReportRequest>>,
  Expect<Same<z.infer<typeof SubmitReportResponseSchema>, SubmitReportResponse>>,
  Expect<Same<z.infer<typeof ReportSeatsResponseSchema>, ReportSeatsResponse>>,
  Expect<Same<z.infer<typeof NotificationsResponseSchema>, NotificationsResponse>>,
  Expect<Same<z.infer<typeof MarkNotificationsReadRequestSchema>, MarkNotificationsReadRequest>>,
  Expect<Same<z.infer<typeof MarkNotificationsReadResponseSchema>, MarkNotificationsReadResponse>>,
  Expect<Same<z.infer<typeof TestNotificationResponseSchema>, TestNotificationResponse>>,
  Expect<Same<z.infer<typeof MySanctionsResponseSchema>, MySanctionsResponse>>,
  Expect<Same<z.infer<typeof AppealSanctionRequestSchema>, AppealSanctionRequest>>,
  Expect<Same<z.infer<typeof AppealSanctionResponseSchema>, AppealSanctionResponse>>,
  Expect<Same<z.infer<typeof StaffGameResponseSchema>, StaffGameResponse>>,
  Expect<Same<z.infer<typeof StaffDisqualifyRequestSchema>, StaffDisqualifyRequest>>,
  Expect<Same<z.infer<typeof StaffDisqualifyResponseSchema>, StaffDisqualifyResponse>>,
  Expect<Same<z.infer<typeof StaffReverseDisqualificationRequestSchema>, StaffReverseDisqualificationRequest>>,
  Expect<Same<z.infer<typeof StaffReverseDisqualificationResponseSchema>, StaffReverseDisqualificationResponse>>,
  Expect<Same<z.infer<typeof StaffAppealsResponseSchema>, StaffAppealsResponse>>,
  Expect<Same<z.infer<typeof StaffResolveAppealRequestSchema>, StaffResolveAppealRequest>>,
  Expect<Same<z.infer<typeof StaffResolveAppealResponseSchema>, StaffResolveAppealResponse>>,
  Expect<Same<z.infer<typeof StaffReportsResponseSchema>, StaffReportsResponse>>,
  Expect<Same<z.infer<typeof StaffReportGroupResponseSchema>, StaffReportGroupResponse>>,
  Expect<Same<z.infer<typeof StaffCloseReportsRequestSchema>, StaffCloseReportsRequest>>,
  Expect<Same<z.infer<typeof StaffCloseReportsResponseSchema>, StaffCloseReportsResponse>>,
  Expect<Same<z.infer<typeof StaffPlayerSearchResponseSchema>, StaffPlayerSearchResponse>>,
  Expect<Same<z.infer<typeof StaffPlayerResponseSchema>, StaffPlayerResponse>>,
  Expect<Same<z.infer<typeof StaffCheckDiscordRequestSchema>, StaffCheckDiscordRequest>>,
  Expect<Same<z.infer<typeof StaffCheckDiscordResponseSchema>, StaffCheckDiscordResponse>>,
  Expect<Same<z.infer<typeof StaffIssueSanctionRequestSchema>, StaffIssueSanctionRequest>>,
  Expect<Same<z.infer<typeof StaffIssueSanctionResponseSchema>, StaffIssueSanctionResponse>>,
  Expect<Same<z.infer<typeof StaffRevokeSanctionRequestSchema>, StaffRevokeSanctionRequest>>,
  Expect<Same<z.infer<typeof StaffRevokeSanctionResponseSchema>, StaffRevokeSanctionResponse>>,
  Expect<Same<z.infer<typeof StaffRetryRoomResponseSchema>, StaffRetryRoomResponse>>,
  Expect<Same<z.infer<typeof AcknowledgeWarningResponseSchema>, AcknowledgeWarningResponse>>,
  Expect<Same<z.infer<typeof SiteBannedSchema>, SiteBannedResponse>>,
];
