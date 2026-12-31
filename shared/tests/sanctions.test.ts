import { describe, expect, it } from "vitest";
import { checkDisplayName } from "../src/accounts.ts";
import { readNotification } from "../src/notifications.ts";
import { bodyOf, swapMinds } from "../src/mind.ts";
import { applyInput } from "../src/replay.ts";
import { createGame } from "../src/rules.ts";
import {
  type AccountStanding,
  accountStanding,
  APPEAL_COOLDOWN_MS,
  appealBlock,
  appealCooldownUntil,
  type AppealFacts,
  computeStanding,
  type PlayerSanction,
  standingRefusal,
  countViolations,
  ESCALATION_LADDER,
  FORGIVENESS_PERIOD_MS,
  FREE_INACTIVITY_GAMES,
  inactivityGames,
  isForgiven,
  pickRandomDisplayName,
  RESET_NAME_WORDS,
  type SanctionFacts,
  type SanctionKind,
  suggestNextSanction,
} from "../src/sanctions.ts";
import { maySanction } from "../src/staff.ts";
import { makeSeats, must, testConfig } from "./support.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 10_000 * DAY;

let nextId = 1;
function s(kind: SanctionKind, over: Partial<SanctionFacts> = {}): SanctionFacts {
  return { id: nextId++, kind, issuedAt: NOW - DAY, expiresAt: null, acknowledgedAt: null, revokedAt: null, roomId: null, ...over };
}

describe("forgiveness", () => {
  it("forgives a violation once the period has passed since it was issued", () => {
    const w = s("warning", { issuedAt: NOW - FORGIVENESS_PERIOD_MS });
    expect(isForgiven(w, NOW)).toBe(true);
    expect(isForgiven(w, NOW - 1)).toBe(false);
    // The period is read at call time.
    expect(isForgiven(s("warning", { issuedAt: NOW - 2 * DAY }), NOW, DAY)).toBe(true);
  });

  it("never forgives a ban still in force", () => {
    const old = NOW - 2 * FORGIVENESS_PERIOD_MS;
    expect(isForgiven(s("site_ban", { issuedAt: old }), NOW)).toBe(false); // permanent
    expect(isForgiven(s("game_ban", { issuedAt: old, expiresAt: NOW + DAY }), NOW)).toBe(false);
    expect(isForgiven(s("game_ban", { issuedAt: old, expiresAt: old + DAY }), NOW)).toBe(true);
    // A revoked permanent ban is no longer in force.
    expect(isForgiven(s("site_ban", { issuedAt: old, revokedAt: old + DAY }), NOW)).toBe(true);
  });
});

describe("computeStanding", () => {
  it("is ok with no blocks", () => {
    expect(computeStanding([], NOW)).toEqual({ status: "ok", siteBan: null, gameBan: null, unacknowledgedWarning: null });
    // Expired, revoked and acknowledged things don't block.
    const history = [
      s("game_ban", { expiresAt: NOW }),
      s("site_ban", { revokedAt: NOW - 1 }),
      s("warning", { acknowledgedAt: NOW - 1 }),
      s("inactivity_warning", { revokedAt: NOW - 1 }),
      s("name_reset"),
      s("kick"),
    ];
    expect(computeStanding(history, NOW).status).toBe("ok");
  });

  it("puts a site ban before a game ban before a warning, and reports each", () => {
    const warning = s("warning");
    const game = s("game_ban", { expiresAt: NOW + DAY });
    const site = s("site_ban", { expiresAt: NOW + 2 * DAY });
    expect(computeStanding([warning], NOW)).toMatchObject({ status: "unacknowledged_warning", unacknowledgedWarning: { sanctionId: warning.id } });
    expect(computeStanding([warning, game], NOW).status).toBe("game_ban");
    const all = computeStanding([warning, game, site], NOW);
    expect(all).toEqual({
      status: "site_ban",
      siteBan: { sanctionId: site.id, until: NOW + 2 * DAY },
      gameBan: { sanctionId: game.id, until: NOW + DAY },
      unacknowledgedWarning: { sanctionId: warning.id },
    });
  });

  it("reports the longest active ban, a permanent one first", () => {
    const short = s("game_ban", { expiresAt: NOW + DAY });
    const long = s("game_ban", { expiresAt: NOW + 30 * DAY });
    expect(computeStanding([short, long], NOW).gameBan).toEqual({ sanctionId: long.id, until: NOW + 30 * DAY });
    const permanent = s("game_ban");
    expect(computeStanding([long, permanent, short], NOW).gameBan).toEqual({ sanctionId: permanent.id, until: null });
  });

  it("counts an inactivity warning as a warning to acknowledge", () => {
    expect(computeStanding([s("inactivity_warning")], NOW).status).toBe("unacknowledged_warning");
  });
});

describe("escalation", () => {
  it("climbs the ladder with each unforgiven, unrevoked violation", () => {
    const history: SanctionFacts[] = [];
    expect(suggestNextSanction(history, NOW)).toEqual({ kind: "warning" });
    history.push(s("warning", { acknowledgedAt: NOW }));
    expect(suggestNextSanction(history, NOW)).toEqual({ kind: "game_ban", durationMs: DAY });
    history.push(s("game_ban", { expiresAt: NOW - 1 }));
    expect(suggestNextSanction(history, NOW)).toEqual({ kind: "game_ban", durationMs: 7 * DAY });
    history.push(s("game_ban", { expiresAt: NOW - 1 }), s("site_ban", { expiresAt: NOW - 1 }));
    expect(suggestNextSanction(history, NOW)).toEqual({ kind: "game_ban", durationMs: null });
    // It stays at the top.
    history.push(s("warning"));
    expect(suggestNextSanction(history, NOW)).toEqual(ESCALATION_LADDER.at(-1));
  });

  it("doesn't count forgiven or revoked violations", () => {
    const history = [s("warning", { issuedAt: NOW - FORGIVENESS_PERIOD_MS }), s("game_ban", { expiresAt: NOW - 1, revokedAt: NOW - 2 })];
    expect(countViolations(history, NOW)).toBe(0);
    expect(suggestNextSanction(history, NOW)).toEqual({ kind: "warning" });
  });

  it("doesn't count a standalone name reset or kick; a ban that kicked counts once", () => {
    expect(countViolations([s("name_reset"), s("kick"), s("kick")], NOW)).toBe(0);
    // A ban paired with a kick is a single row.
    expect(countViolations([s("game_ban", { expiresAt: NOW + DAY })], NOW)).toBe(1);
  });

  it("counts inactivity warnings from the third game on, per game", () => {
    const inGame = (room: string) => s("inactivity_warning", { roomId: room, acknowledgedAt: NOW });
    expect(countViolations([inGame("a"), inGame("b")], NOW)).toBe(0);
    // Two warnings in the same game are one game.
    expect(countViolations([inGame("a"), inGame("b"), inGame("b")], NOW)).toBe(0);
    expect(countViolations([inGame("a"), inGame("b"), inGame("c")], NOW)).toBe(1);
    expect(countViolations([inGame("a"), inGame("b"), inGame("c"), inGame("d")], NOW)).toBe(2);
    // Revoked or forgiven ones don't count toward the three.
    const revoked = s("inactivity_warning", { roomId: "x", revokedAt: NOW });
    const forgiven = s("inactivity_warning", { roomId: "y", issuedAt: NOW - FORGIVENESS_PERIOD_MS });
    expect(countViolations([inGame("a"), inGame("b"), revoked, forgiven], NOW)).toBe(0);
  });

  it("counts the inactivity-warned games staff see highlighted from the third on (#660)", () => {
    const inGame = (room: string | null) => s("inactivity_warning", { roomId: room });
    expect(inactivityGames([inGame("a"), inGame("a"), inGame("b")], NOW)).toBe(2);
    const third = [inGame("a"), inGame("b"), inGame(null)];
    expect(inactivityGames(third, NOW)).toBe(FREE_INACTIVITY_GAMES + 1);
    // Revoked and forgiven ones, and other kinds, are left out.
    const left = [s("inactivity_warning", { roomId: "x", revokedAt: NOW }), s("inactivity_warning", { roomId: "y", issuedAt: NOW - FORGIVENESS_PERIOD_MS }), s("warning", { roomId: "z" })];
    expect(inactivityGames([inGame("a"), ...left], NOW)).toBe(1);
  });
});

describe("maySanction (#660)", () => {
  it("lets staff act only on accounts of a lower rank, and the operator on anyone", () => {
    expect(maySanction(["moderator"], [])).toBe(true);
    expect(maySanction(["admin"], ["moderator"])).toBe(true);
    expect(maySanction(["moderator"], ["moderator"])).toBe(false);
    expect(maySanction(["moderator"], ["admin"])).toBe(false);
    expect(maySanction(["admin"], ["admin"])).toBe(false);
    expect(maySanction(null, ["admin"])).toBe(true);
  });
});

describe("pickRandomDisplayName", () => {
  it("makes <Word><number> names that pass the name check", () => {
    for (const r of [0, 0.25, 0.5, 0.999999]) {
      const name = pickRandomDisplayName(() => r);
      expect(name).toMatch(/^[A-Z][a-z]+\d{4}$/);
      expect(checkDisplayName(name)).toEqual({ ok: true, name });
    }
    for (const word of RESET_NAME_WORDS) expect(checkDisplayName(`${word}9999`).ok).toBe(true);
  });
});

describe("sanction notices", () => {
  it("reads back their params and refuses other shapes", () => {
    const params = { sanctionId: 3, sanctionKind: "game_ban", ruleCode: "1.2", reason: null, expiresAt: 5, resetName: null, kicked: true };
    expect(readNotification("sanction", JSON.stringify(params))).toEqual({ kind: "sanction", params });
    // A staff-only field never belongs in a notice, so a row carrying one is unreadable.
    expect(readNotification("sanction", JSON.stringify({ ...params, issuedBy: "x" })).kind).toBe("unknown");
    expect(readNotification("sanction_revoked", JSON.stringify({ sanctionId: 3, sanctionKind: "warning", viaAppeal: true })).kind).toBe("sanction_revoked");
    expect(readNotification("appeal_rejected", JSON.stringify({ sanctionId: 3, sanctionKind: "mute" })).kind).toBe("unknown");
    const issued = { roomId: "r1", ruleCode: null, reason: "x" };
    expect(readNotification("disqualification_issued", JSON.stringify(issued))).toEqual({ kind: "disqualification_issued", params: issued });
    expect(readNotification("disqualification_issued", JSON.stringify({ ...issued, issuedBy: "x" })).kind).toBe("unknown");
    expect(readNotification("disqualification_reversed", JSON.stringify({ roomId: "r1", reverseReason: "x" })).kind).toBe("unknown");
  });
});

describe("renamePlayer", () => {
  it("renames the seat's player, following them across a Transfer", () => {
    let state = createGame(makeSeats(4), testConfig(), 5, { p0: "mush" });
    state = must(applyInput(state, { type: "renamePlayer", player: "p0", name: "Comet1234" }));
    expect(state.players.find((p) => p.id === "p0")!.name).toBe("Comet1234");
    // After a Transfer the seat plays another body; the rename reaches that body.
    const swapped = structuredClone(state);
    swapMinds(swapped, swapped.players.find((p) => p.id === "p0")!, swapped.players.find((p) => p.id === "p1")!);
    expect(bodyOf(swapped, "p0")).toBe("p1");
    const renamed = must(applyInput(swapped, { type: "renamePlayer", player: "p0", name: "Orbit2000" }));
    expect(renamed.players.find((p) => p.id === "p1")!.name).toBe("Orbit2000");
    expect(renamed.players.find((p) => p.id === "p0")!.name).toBe(swapped.players.find((p) => p.id === "p0")!.name);
  });

  it("is deterministic and refuses an unknown seat or a finished game", () => {
    const state = createGame(makeSeats(4), testConfig(), 5);
    const input = { type: "renamePlayer", player: "p2", name: "Nova1000" } as const;
    expect(must(applyInput(state, input))).toEqual(must(applyInput(state, input)));
    expect(applyInput(state, { type: "renamePlayer", player: "nobody", name: "Nova1000" }).ok).toBe(false);
    expect(applyInput({ ...state, phase: "ended" }, input).ok).toBe(false);
  });
});

describe("accountStanding and standingRefusal (#659)", () => {
  const sanction = (id: number, kind: PlayerSanction["kind"], over: Partial<PlayerSanction> = {}): PlayerSanction => ({
    id,
    kind,
    ruleCode: "1.2",
    reason: null,
    issuedAt: 100 + id,
    expiresAt: null,
    acknowledgedAt: null,
    revokedAt: null,
    resetName: null,
    kicked: false,
    ...over,
  });

  it("reports the longest active bans with their rule and reason, and every pending warning oldest first", () => {
    const standing = accountStanding(
      [
        sanction(1, "game_ban", { expiresAt: 500, reason: "short" }),
        sanction(2, "game_ban", { expiresAt: 900, reason: "long" }),
        sanction(3, "site_ban", { expiresAt: 150 }),
        sanction(5, "inactivity_warning"),
        sanction(4, "warning", { reason: "Be kind" }),
        sanction(6, "warning", { acknowledgedAt: 200 }),
        sanction(7, "warning", { revokedAt: 200 }),
        sanction(8, "site_ban", { revokedAt: 200 }),
      ],
      300,
    );
    expect(standing).toEqual({
      siteBan: null,
      gameBan: { sanctionId: 2, until: 900, ruleCode: "1.2", reason: "long" },
      pendingWarnings: [
        { sanctionId: 4, kind: "warning", ruleCode: "1.2", reason: "Be kind", issuedAt: 104 },
        { sanctionId: 5, kind: "inactivity_warning", ruleCode: "1.2", reason: null, issuedAt: 105 },
      ],
    });
  });

  const clean: AccountStanding = { siteBan: null, gameBan: null, pendingWarnings: [] };
  const ban = { sanctionId: 1, until: null, ruleCode: "1.2", reason: null };
  const warning = { sanctionId: 2, kind: "warning" as const, ruleCode: "1.2", reason: null, issuedAt: 0 };

  it("blocks nothing for a clean standing", () => {
    for (const what of ["board", "resume", "vote"] as const) expect(standingRefusal(clean, what)).toBeNull();
  });

  it("a site ban blocks boarding, resuming and voting", () => {
    for (const what of ["board", "resume", "vote"] as const) expect(standingRefusal({ ...clean, siteBan: ban, pendingWarnings: [warning] }, what)).toBe("site_banned");
  });

  it("a game ban blocks boarding and voting, not resuming", () => {
    const s = { ...clean, gameBan: ban };
    expect([standingRefusal(s, "board"), standingRefusal(s, "resume"), standingRefusal(s, "vote")]).toEqual(["game_banned", null, "game_banned"]);
  });

  it("a pending warning blocks boarding and resuming, not voting", () => {
    const s = { ...clean, pendingWarnings: [warning] };
    expect([standingRefusal(s, "board"), standingRefusal(s, "resume"), standingRefusal(s, "vote")]).toEqual(["warning_unacknowledged", "warning_unacknowledged", null]);
  });
});

describe("appealCooldownUntil (#662)", () => {
  const appeal = (status: AppealFacts["status"], resolvedAt: number | null, sanctionId = 1): AppealFacts => ({ sanctionId, status, resolvedAt });

  it("holds the player back until exactly 7 days after the rejection", () => {
    const appeals = [appeal("rejected", NOW)];
    const until = NOW + APPEAL_COOLDOWN_MS;
    expect(APPEAL_COOLDOWN_MS).toBe(7 * DAY);
    expect(appealCooldownUntil(appeals, 1, until - 1)).toBe(until);
    expect(appealCooldownUntil(appeals, 1, until)).toBeNull();
  });

  it("counts from the latest rejection, in any order", () => {
    const appeals = [appeal("rejected", NOW), appeal("rejected", NOW - 30 * DAY)];
    expect(appealCooldownUntil(appeals, 1, NOW + DAY)).toBe(NOW + APPEAL_COOLDOWN_MS);
  });

  it("ignores other sanctions and appeals that weren't rejected", () => {
    const appeals = [appeal("rejected", NOW, 2), appeal("open", null), appeal("accepted", NOW), appeal("closed", NOW)];
    expect(appealCooldownUntil(appeals, 1, NOW)).toBeNull();
    expect(appealCooldownUntil([], 1, NOW)).toBeNull();
  });
});

describe("appealBlock (#662)", () => {
  const sanction = { issuedBy: "issuer", accountId: "player" };
  const moderator = (accountId: string) => ({ accountId, roles: ["moderator"] as const });
  const admin = (accountId: string) => ({ accountId, roles: ["admin"] as const });

  it("lets another moderator resolve a player's appeal", () => {
    expect(appealBlock(moderator("other"), sanction, [])).toBeNull();
  });

  it("refuses the issuer and the sanctioned account, whatever their rank", () => {
    expect(appealBlock(admin("issuer"), sanction, [])).toBe("not_independent");
    expect(appealBlock(admin("player"), sanction, ["moderator"])).toBe("not_independent");
  });

  it("needs a higher rank than the sanctioned account", () => {
    expect(appealBlock(moderator("other"), sanction, ["moderator"])).toBe("outranked");
    expect(appealBlock(admin("other"), sanction, ["admin"])).toBe("outranked");
    expect(appealBlock(admin("other"), sanction, ["moderator"])).toBeNull();
  });

  it("lets the operator resolve any appeal", () => {
    expect(appealBlock(null, sanction, ["admin"])).toBeNull();
    expect(appealBlock(null, { issuedBy: null, accountId: "player" }, [])).toBeNull();
  });
});
