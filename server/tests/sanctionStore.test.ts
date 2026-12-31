import { beforeEach, describe, expect, it } from "vitest";
import { accountStanding } from "@mush2/shared";
import { AccountStore, sha256Hex, type SqlDatabase } from "../src/accountStore.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { IN_FORCE, SanctionStore, standingOfRows } from "../src/sanctionStore.ts";
import { issueTicket } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_000_000;

let db: SqlDatabase;
let accounts: AccountStore;
let notices: NotificationStore;
let store: SanctionStore;
let mod: string;
let otherMod: string;
let player: string;

async function makeAccount(name: string): Promise<string> {
  const res = await accounts.createAccount(name, "google", `sub-${name}`, 1000);
  if (!res.ok) throw new Error(res.reason);
  return res.account.id;
}

const asMod = (actor: string | null, at = T0, action: "sanction" | "resolve_appeal" | "disqualify" = "sanction") =>
  actor === null ? issueTicket(null, `operator:${action}`, at) : issueTicket(actor, action, at);

/** A store whose batches are counted, to show that both racers of a concurrent test got past their checks. */
function countingStore(): { store: SanctionStore; batches: () => number } {
  let n = 0;
  const counted: SqlDatabase = { prepare: (q) => db.prepare(q), batch: (st) => (n++, db.batch(st)) };
  return { store: new SanctionStore(counted, undefined, () => 0.5), batches: () => n };
}

async function count(table: string): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
}

async function issue(kind: Parameters<SanctionStore["issueSanction"]>[1]["kind"], extra: Partial<Parameters<SanctionStore["issueSanction"]>[1]> = {}, at = T0) {
  const res = await store.issueSanction(asMod(mod, at), { accountId: player, kind, ruleCode: "1.2", ...extra });
  if (!res.ok) throw new Error(res.reason);
  return res.sanction;
}

beforeEach(async () => {
  db = migratedDatabase();
  accounts = new AccountStore(db);
  notices = new NotificationStore(db);
  store = new SanctionStore(db, undefined, () => 0.5);
  mod = await makeAccount("Mod");
  otherMod = await makeAccount("Other");
  player = await makeAccount("Player");
});

describe("issueSanction", () => {
  it("writes the sanction, the player's notice and the audit row together", async () => {
    const s = await issue("game_ban", { reason: "Spam", staffNote: "third time", durationMs: DAY, kickedRoomId: "room-1" });
    expect(s).toMatchObject({ kind: "game_ban", ruleCode: "1.2", reason: "Spam", staffNote: "third time", expiresAt: T0 + DAY, issuedBy: mod, kicked: true, kickedRoomId: "room-1" });
    const [notice] = await notices.list(player);
    expect(notice).toMatchObject({
      kind: "sanction",
      params: { sanctionId: s.id, sanctionKind: "game_ban", ruleCode: "1.2", reason: "Spam", expiresAt: T0 + DAY, resetName: null, kicked: true },
    });
    const audit = await db.prepare("SELECT actor_id, action, target_account, target_room, outcome, detail FROM staff_audit").all();
    expect(audit.results).toEqual([
      { actor_id: mod, action: "sanction", target_account: player, target_room: "room-1", outcome: "sanction_issued", detail: `game_ban (1.2) #${s.id}` },
    ]);
  });

  it("gives concurrent issues their own ids, each notice and audit row naming its own sanction", async () => {
    const results = await Promise.all(
      [player, otherMod, player].map((accountId, i) => store.issueSanction(asMod(mod, T0 + i), { accountId, kind: "warning", ruleCode: "3.1", reason: `r${i}` })),
    );
    const ids = results.map((r) => (r.ok ? r.sanction.id : 0));
    expect(new Set(ids).size).toBe(3);
    const rows = await db.prepare("SELECT account_id, params FROM notifications ORDER BY id").all<{ account_id: string; params: string }>();
    const named = rows.results.map((r) => [r.account_id, JSON.parse(r.params).sanctionId, JSON.parse(r.params).reason]);
    expect(named).toEqual([
      [player, ids[0], "r0"],
      [otherMod, ids[1], "r1"],
      [player, ids[2], "r2"],
    ]);
    const details = await db.prepare("SELECT detail FROM staff_audit ORDER BY id").all<{ detail: string }>();
    expect(details.results.map((r) => r.detail)).toEqual(ids.map((id) => `warning (3.1) #${id}`));
  });

  it("writes nothing when the batch fails", async () => {
    // An extra insert for an account that doesn't exist fails its foreign key, so the whole batch rolls back.
    const ghost = issueTicket(mod, "sanction", T0);
    const failing = new SanctionStore(
      {
        prepare: (q) => db.prepare(q),
        batch: (statements) => db.batch([...statements, db.prepare("INSERT INTO notifications (account_id, kind, params, created_at) VALUES ('nobody', 'test', '{}', 1)")]),
      },
      undefined,
      () => 0.5,
    );
    await expect(failing.issueSanction(ghost, { accountId: player, kind: "warning", ruleCode: "1.2" })).rejects.toThrow();
    expect(await count("sanctions")).toBe(0);
    expect(await count("notifications")).toBe(0);
    expect(await count("staff_audit")).toBe(0);
  });

  it("refuses (and audits) self-sanctions, unknown rules and malformed kinds", async () => {
    const t = asMod(mod);
    expect(await store.issueSanction(t, { accountId: mod, kind: "warning", ruleCode: "1.2" })).toEqual({ ok: false, reason: "self_sanction" });
    expect(await store.issueSanction(t, { accountId: player, kind: "warning", ruleCode: "rule-99" })).toEqual({ ok: false, reason: "invalid_rule" });
    expect(await store.issueSanction(t, { accountId: player, kind: "warning", ruleCode: "1.2", durationMs: DAY })).toEqual({ ok: false, reason: "invalid_sanction" });
    expect(await store.issueSanction(t, { accountId: player, kind: "warning", ruleCode: "1.2", kickedRoomId: "r" })).toEqual({ ok: false, reason: "invalid_sanction" });
    expect(await store.issueSanction(t, { accountId: player, kind: "kick", ruleCode: "1.2" })).toEqual({ ok: false, reason: "invalid_sanction" });
    expect(await store.issueSanction(t, { accountId: "nobody", kind: "warning", ruleCode: "1.2" })).toEqual({ ok: false, reason: "no_account" });
    // A kind from outside the type (a bad request) is refused at runtime too.
    expect(await store.issueSanction(t, { accountId: player, kind: "mute" as never, ruleCode: "1.2" })).toEqual({ ok: false, reason: "invalid_sanction" });
    expect(await count("sanctions")).toBe(0);
    expect(await count("notifications")).toBe(0);
    expect(await count("staff_audit")).toBe(7);
  });

  it("resets the name to a free random one, logs it and clears the rename lock", async () => {
    expect(await accounts.rename(player, "Renamed", T0 - 1000)).toBe("ok");
    // The name the fixed random would pick first is taken, so it tries again.
    await makeAccount("Orbit1450");
    let calls = 0;
    store = new SanctionStore(db, undefined, () => (calls++ < 2 ? 0.05 : 0.5));
    const s = await issue("name_reset");
    expect(s.resetName).toBe("Signal5500");
    const account = await db.prepare("SELECT display_name, renamed_at FROM accounts WHERE id = ?").bind(player).first<{ display_name: string; renamed_at: number | null }>();
    expect(account).toEqual({ display_name: s.resetName, renamed_at: null });
    expect((await accounts.nameHistory(player)).at(-1)).toEqual({ oldName: "Renamed", newName: s.resetName, at: T0 });
    expect((await notices.list(player))[0]).toMatchObject({ params: { sanctionKind: "name_reset", resetName: s.resetName } });
    // No more audit rows than the one sanction.
    expect(await count("staff_audit")).toBe(1);
  });
});

describe("standing", () => {
  it("follows bans, warnings, acknowledgement and revocation", async () => {
    expect((await store.standing(player, T0)).status).toBe("ok");
    const warning = await issue("warning");
    expect((await store.standing(player, T0)).status).toBe("unacknowledged_warning");
    // Only the player's own warning, once.
    expect(await store.acknowledgeWarning(otherMod, warning.id, T0)).toBe(false);
    expect(await store.acknowledgeWarning(player, warning.id, T0)).toBe(true);
    expect(await store.acknowledgeWarning(player, warning.id, T0)).toBe(false);
    expect((await store.standing(player, T0)).status).toBe("ok");

    const ban = await issue("game_ban", { durationMs: DAY });
    expect(await store.acknowledgeWarning(player, ban.id, T0)).toBe(false);
    expect(await store.standing(player, T0 + 1)).toMatchObject({ status: "game_ban", gameBan: { sanctionId: ban.id, until: T0 + DAY } });
    expect((await store.standing(player, T0 + DAY)).status).toBe("ok");
    const site = await issue("site_ban");
    expect((await store.standing(player, T0 + 1)).status).toBe("site_ban");
    expect(await store.revokeSanction(asMod(otherMod), site.id, "mistake")).toBe("revoked");
    expect(await store.revokeSanction(asMod(otherMod), site.id, "again")).toBe("already_revoked");
    expect((await store.standing(player, T0 + 1)).status).toBe("game_ban");
    expect((await notices.list(player))[0]).toMatchObject({ kind: "sanction_revoked", params: { sanctionId: site.id, viaAppeal: false } });
  });
});

describe("what players see", () => {
  it("never includes who acted or the staff note", async () => {
    await issue("game_ban", { staffNote: "internal", durationMs: DAY });
    const s = await issue("warning", { staffNote: "internal" });
    await store.revokeSanction(asMod(otherMod), s.id, "staff reason");
    const json = JSON.stringify([await store.forPlayer(player), await notices.list(player)]);
    for (const leak of [mod, otherMod, "internal", "staff reason", "issuedBy", "revokedBy", "staffNote", "resolvedBy"]) expect(json).not.toContain(leak);
  });
});

describe("dossier", () => {
  it("shows everything to staff, forgiven records included, with the suggested next step", async () => {
    store = new SanctionStore(db, 10 * DAY, () => 0.5);
    await issue("warning", {}, T0);
    await issue("game_ban", { durationMs: DAY }, T0 + 20 * DAY);
    const dossier = await store.playerDossier(asMod(otherMod, T0 + 21 * DAY, "sanction"), player);
    expect(dossier.sanctions.map((s) => [s.kind, s.forgiven, s.issuedBy])).toEqual([
      ["warning", true, mod],
      ["game_ban", false, mod],
    ]);
    // Only the ban counts, one violation: the next step is the 1-day ban.
    expect(dossier.suggestion).toEqual({ kind: "game_ban", durationMs: DAY });
  });
});

describe("appeals", () => {
  it("allows one open appeal, then a 7-day cooldown after a rejection", async () => {
    const s = await issue("game_ban", { durationMs: DAY });
    expect(await store.createAppeal(otherMod, s.id, "not mine", T0)).toEqual({ ok: false, reason: "not_found" });
    const first = await store.createAppeal(player, s.id, "please", T0);
    expect(first.ok).toBe(true);
    expect(await store.createAppeal(player, s.id, "again", T0)).toEqual({ ok: false, reason: "already_open" });
    if (!first.ok) return;
    expect(await store.resolveAppeal(asMod(otherMod, T0 + 1, "resolve_appeal"), first.appealId, false, "no")).toBe("rejected");
    expect(await store.resolveAppeal(asMod(otherMod, T0 + 2, "resolve_appeal"), first.appealId, true, null)).toBe("not_open");
    expect((await notices.list(player))[0]).toMatchObject({ kind: "appeal_rejected", params: { sanctionId: s.id } });
    expect(await store.createAppeal(player, s.id, "again", T0 + 1 + 7 * DAY - 1)).toEqual({ ok: false, reason: "appeal_cooldown" });
    // Even after the ban expired, the player may appeal to clear their record.
    expect((await store.createAppeal(player, s.id, "again", T0 + 1 + 7 * DAY)).ok).toBe(true);
  });

  it("needs a reviewer other than the issuer or the sanctioned account; the operator may break glass", async () => {
    // A moderator sanctioned by another moderator can't resolve their own appeal either.
    const s = await issue("warning");
    const appeal = await store.createAppeal(player, s.id, "please", T0);
    if (!appeal.ok) throw new Error(appeal.reason);
    expect(await store.resolveAppeal(asMod(mod, T0, "resolve_appeal"), appeal.appealId, true, null)).toBe("not_independent");
    expect(await store.resolveAppeal(asMod(player, T0, "resolve_appeal"), appeal.appealId, true, null)).toBe("not_independent");
    const refused = await db.prepare("SELECT outcome FROM staff_audit WHERE outcome LIKE 'refused:%'").all<{ outcome: string }>();
    expect(refused.results.map((r) => r.outcome)).toEqual(["refused:not_independent", "refused:not_independent"]);

    expect(await store.resolveAppeal(asMod(null, T0 + 5, "resolve_appeal"), appeal.appealId, true, "overturned")).toBe("accepted");
    const [row] = await store.forPlayer(player);
    expect(row).toMatchObject({ id: s.id, revokedAt: T0 + 5 });
    expect((await store.standing(player, T0 + 5)).status).toBe("ok");
    expect((await notices.list(player))[0]).toMatchObject({ kind: "sanction_revoked", params: { sanctionId: s.id, viaAppeal: true } });
    const revoked = await db.prepare("SELECT revoked_via_appeal_id AS a FROM sanctions WHERE id = ?").bind(s.id).first<{ a: number }>();
    expect(revoked).toEqual({ a: appeal.appealId });
    expect(await store.createAppeal(player, s.id, "more", T0 + 6)).toEqual({ ok: false, reason: "already_revoked" });
  });

  it("lets only one of two concurrent resolutions take effect", async () => {
    const s = await issue("warning");
    const appeal = await store.createAppeal(player, s.id, "please", T0);
    if (!appeal.ok) throw new Error(appeal.reason);
    const racing = countingStore();
    const results = await Promise.all([
      racing.store.resolveAppeal(asMod(otherMod, T0 + 1, "resolve_appeal"), appeal.appealId, true, null),
      racing.store.resolveAppeal(asMod(null, T0 + 1, "resolve_appeal"), appeal.appealId, false, null),
    ]);
    expect(racing.batches()).toBe(2);
    expect(results.filter((r) => r === "not_open")).toHaveLength(1);
    const won = results.find((r) => r !== "not_open");
    const status = await db.prepare("SELECT status FROM sanction_appeals WHERE id = ?").bind(appeal.appealId).first<{ status: string }>();
    expect(status!.status).toBe(won);
    // The sanction is lifted exactly when the acceptance won, and only the winner notified and was audited as acting.
    const [row] = await store.forPlayer(player);
    expect(row!.revokedAt !== null).toBe(won === "accepted");
    expect((await notices.list(player)).map((n) => n.kind)).toEqual([won === "accepted" ? "sanction_revoked" : "appeal_rejected", "sanction"]);
    const outcomes = await db.prepare("SELECT outcome FROM staff_audit WHERE action LIKE '%resolve_appeal' ORDER BY id").all<{ outcome: string }>();
    expect(outcomes.results.map((r) => r.outcome).sort()).toEqual([`appeal_${won}`, "refused:not_open"].sort());
  });

  it("reverses the sanction's disqualifications when accepted, unless told not to", async () => {
    const s = await issue("warning");
    const disqualified = await store.disqualify(asMod(mod, T0, "disqualify"), { roomId: "r1", players: [{ seat: "p1", accountId: player }], sanctionId: s.id });
    await store.disqualify(asMod(mod, T0, "disqualify"), { roomId: "r2", players: [{ seat: "p1", accountId: player }] });
    const appeal = await store.createAppeal(player, s.id, "please", T0);
    if (!appeal.ok || !disqualified.ok) throw new Error("setup");
    const { appeals } = await store.listAppeals(asMod(otherMod, T0, "resolve_appeal"), "open", null);
    expect(appeals[0]).toMatchObject({ id: appeal.appealId, activeDisqualifications: 1, sanction: { id: s.id } });
    expect(await store.resolveAppeal(asMod(otherMod, T0 + 1, "resolve_appeal"), appeal.appealId, true, null)).toBe("accepted");
    expect(await store.activeDisqualifications("r1")).toEqual([]);
    // One that isn't linked to the sanction stays.
    expect(await store.activeDisqualifications("r2")).toHaveLength(1);
    const audit = await db.prepare("SELECT detail FROM staff_audit WHERE outcome = 'appeal_accepted'").first<{ detail: string }>();
    expect(audit!.detail).toBe(`appeal ${appeal.appealId} of ${s.id}; reversed disqualifications ${disqualified.ids[0]}`);

    const kept = await issue("warning");
    await store.disqualify(asMod(mod, T0, "disqualify"), { roomId: "r3", players: [{ seat: "p1", accountId: player }], sanctionId: kept.id });
    const second = await store.createAppeal(player, kept.id, "please", T0);
    if (!second.ok) throw new Error(second.reason);
    expect(await store.resolveAppeal(asMod(otherMod, T0 + 1, "resolve_appeal"), second.appealId, true, null, false)).toBe("accepted");
    expect(await store.activeDisqualifications("r3")).toHaveLength(1);
  });

  it("shows the player the note on an answered appeal, but not the staff reason on a closed one", async () => {
    const answered = await issue("warning");
    const first = await store.createAppeal(player, answered.id, "one", T0);
    if (!first.ok) throw new Error(first.reason);
    await store.resolveAppeal(asMod(otherMod, T0 + 1, "resolve_appeal"), first.appealId, false, "for the player");
    const lifted = await issue("warning");
    await store.createAppeal(player, lifted.id, "two", T0 + 2);
    await store.revokeSanction(asMod(otherMod, T0 + 3), lifted.id, "staff only");
    const appeals = await store.appealsForPlayer(player);
    expect(appeals.map((a) => [a.status, a.resolutionNote])).toEqual([["closed", null], ["rejected", "for the player"]]);
    expect(JSON.stringify(appeals)).not.toContain(otherMod);
  });

  it("closes an open appeal when the sanction is revoked directly", async () => {
    const s = await issue("game_ban", { durationMs: DAY });
    const appeal = await store.createAppeal(player, s.id, "please", T0);
    if (!appeal.ok) throw new Error(appeal.reason);
    expect(await store.revokeSanction(asMod(otherMod, T0 + 1), s.id, "mistake")).toBe("revoked");
    const closed = await db.prepare("SELECT status, resolved_at AS at FROM sanction_appeals WHERE id = ?").bind(appeal.appealId).first();
    expect(closed).toEqual({ status: "closed", at: T0 + 1 });
    expect(await store.resolveAppeal(asMod(otherMod, T0 + 2, "resolve_appeal"), appeal.appealId, false, null)).toBe("not_open");
    expect((await notices.list(player)).map((n) => n.kind)).toEqual(["sanction_revoked", "sanction"]);
  });
});

describe("revokeSanction", () => {
  it("revokes, notifies and audits once when two staff revoke at the same time", async () => {
    const s = await issue("warning");
    const racing = countingStore();
    const results = await Promise.all([racing.store.revokeSanction(asMod(otherMod, T0 + 1), s.id, null), racing.store.revokeSanction(asMod(null, T0 + 1), s.id, null)]);
    expect(racing.batches()).toBe(2);
    expect(results.sort()).toEqual(["already_revoked", "revoked"]);
    expect((await notices.list(player)).map((n) => n.kind)).toEqual(["sanction_revoked", "sanction"]);
    const outcomes = await db.prepare("SELECT outcome FROM staff_audit WHERE outcome LIKE '%revoked' ORDER BY id").all<{ outcome: string }>();
    expect(outcomes.results.map((r) => r.outcome).sort()).toEqual(["refused:already_revoked", "sanction_revoked"]);
  });
});

describe("disqualifications", () => {
  it("allows one active disqualification per game and per seat, and reversal", async () => {
    const t = asMod(mod, T0, "disqualify");
    const game = await store.disqualify(t, { roomId: "r1", players: null, ruleCode: "2.1", reason: "OGI" });
    expect(game.ok).toBe(true);
    expect(await store.disqualify(t, { roomId: "r1", players: null })).toEqual({ ok: false, reason: "already_disqualified" });
    const seat = await store.disqualify(t, { roomId: "r1", players: [{ seat: "p3", accountId: player }] });
    expect(seat.ok).toBe(true);
    expect(await store.disqualify(t, { roomId: "r1", players: [{ seat: "p3", accountId: player }] })).toEqual({ ok: false, reason: "already_disqualified" });
    expect(await store.disqualify(t, { roomId: "r1", players: [] })).toEqual({ ok: false, reason: "invalid_disqualification" });
    expect((await store.activeDisqualifications("r1")).map((d) => d.seat)).toEqual([null, "p3"]);

    if (!game.ok) return;
    // A whole game's is reversed only if the game reached a real ending.
    await db
      .prepare("INSERT INTO games (room_id, language, single_player, started_at, ended_at, cycles, winner, ending, rules_version) VALUES ('r1', 'en', 0, 1, 2, 3, 'humans', 'sol', 'test')")
      .run();
    expect(await store.reverseDisqualification(t, game.ids[0]!, "appeal")).toBe("reversed");
    expect(await store.reverseDisqualification(t, game.ids[0]!, "appeal")).toBe("already_reversed");
    // A reversed one no longer blocks a new one.
    expect((await store.disqualify(t, { roomId: "r1", players: null })).ok).toBe(true);
  });
});

describe("account deletion (#310)", () => {
  it("detaches the records instead of deleting them", async () => {
    const s = await issue("warning");
    await store.createAppeal(player, s.id, "please", T0);
    await store.disqualify(asMod(mod, T0, "disqualify"), { roomId: "r1", players: [{ seat: "p1", accountId: player }] });
    await db.prepare("DELETE FROM identities WHERE account_id = ?").bind(player).run();
    await db.prepare("DELETE FROM name_history WHERE account_id = ?").bind(player).run();
    await db.prepare("DELETE FROM accounts WHERE id = ?").bind(player).run();
    for (const table of ["sanctions", "sanction_appeals", "disqualifications"]) {
      expect(await db.prepare(`SELECT account_id AS a FROM ${table}`).first()).toEqual({ a: null });
    }
  });
});

describe("the standing read (#659)", () => {
  it("answers as the account's whole record does, reading only the sanctions in force", async () => {
    const acked = await issue("warning", {}, T0);
    expect(await store.acknowledgeWarning(player, acked.id, T0 + 1)).toBe(true);
    const revoked = await issue("game_ban", { durationMs: null }, T0 + 2);
    expect(await store.revokeSanction(asMod(otherMod, T0 + 3), revoked.id, null)).toBe("revoked");
    await issue("game_ban", { durationMs: DAY }, T0 + 4);
    await issue("site_ban", { durationMs: 3 * DAY }, T0 + 5);
    await issue("kick", { kickedRoomId: "room-1" }, T0 + 6);
    await issue("name_reset", {}, T0 + 7);
    await issue("inactivity_warning", {}, T0 + 8);
    for (const now of [T0 + 10, T0 + 2 * DAY, T0 + 4 * DAY]) {
      expect(await store.accountStanding(player, now)).toEqual(accountStanding(await store.forPlayer(player), now));
    }
    const { results } = await db.prepare(`SELECT id FROM sanctions WHERE account_id = ? AND ${IN_FORCE}`).bind(player).all<{ id: number }>();
    expect(results).toHaveLength(3);
  });

  it("reads the same through a session, in a batch with the session's account, and nothing for an expired session", async () => {
    await issue("game_ban", { durationMs: null });
    const sessionKey = await sha256Hex(await accounts.createSession(player, T0 + DAY));
    const [account, sanctions] = await db.batch([accounts.sessionAccountStatement(sessionKey, T0), store.inForceBySessionStatement(sessionKey, T0)]);
    expect(account!.results).toEqual([{ id: player, displayName: "Player" }]);
    expect(standingOfRows(sanctions!.results ?? [], T0)).toEqual(await store.accountStanding(player, T0));
    const [gone, none] = await db.batch([accounts.sessionAccountStatement(sessionKey, T0 + DAY), store.inForceBySessionStatement(sessionKey, T0 + DAY)]);
    expect(gone!.results).toEqual([]);
    expect(none!.results).toEqual([]);
  });

  it("uses the sanctions_in_force index, by account and by session", async () => {
    const plan = async (sql: string) => JSON.stringify((await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind("x", 0).all<{ detail: string }>()).results.map((r) => r.detail));
    expect(await plan(`SELECT * FROM sanctions WHERE account_id = ? AND ${IN_FORCE} AND ? = 0`)).toContain("USING INDEX sanctions_in_force");
    expect(await plan(`SELECT * FROM sanctions WHERE account_id = (SELECT account_id FROM sessions WHERE id_hash = ? AND expires_at > ?) AND ${IN_FORCE}`)).toContain(
      "USING INDEX sanctions_in_force",
    );
  });
});
