import { describe, expect, it, vi } from "vitest";
import type { KickResult, RenameSeatResult } from "../src/GameRoom.ts";
import { enforceLive, type LiveRoomDeps, type LiveSanction } from "../src/sanctionEnforcement.ts";
import { forgivenessPeriod } from "../src/sanctionStore.ts";
import { FORGIVENESS_PERIOD_MS } from "@mush2/shared";

// `liveRoomDepsFor` reaches the rooms through partyserver, which needs the Workers runtime; these tests pass their own.
vi.mock("partyserver", () => ({}));

/** Rooms that record what they were asked, answering `kick` and `rename`. */
function rooms(current: string | null, kick: KickResult = "kicked", rename: RenameSeatResult = "renamed") {
  const calls: string[] = [];
  const deps: LiveRoomDeps = {
    currentShip: async () => current,
    kick: async (roomId, accountId) => (calls.push(`kick ${roomId} ${accountId}`), kick),
    renameSeat: async (roomId, accountId, name) => (calls.push(`rename ${roomId} ${accountId} ${name}`), rename),
    checkStanding: async (roomId, accountId) => (calls.push(`check ${roomId} ${accountId}`), "flagged"),
    dropVote: async (accountId) => void calls.push(`dropVote ${accountId}`),
  };
  return { deps, calls };
}

const base: LiveSanction = { accountId: "acct", kind: "warning", kickedRoomId: null, resetName: null };

describe("enforceLive (#659)", () => {
  it("always kicks a site-banned player off the ship they are aboard, and off the named room", async () => {
    const { deps, calls } = rooms("current");
    expect(await enforceLive({ ...base, kind: "site_ban" }, deps)).toBe(true);
    // Flagged before the kick, so a kick that fails still refuses the next connect; and the vote goes.
    expect(calls).toEqual(["check current acct", "kick current acct", "dropVote acct"]);
    const other = rooms("current");
    await enforceLive({ ...base, kind: "site_ban", kickedRoomId: "named" }, other.deps);
    expect(other.calls.filter((c) => c.startsWith("kick")).sort()).toEqual(["kick current acct", "kick named acct"]);
  });

  it("kicks for a kick or a game ban only from the named room, and a game ban without one kicks nobody", async () => {
    const kick = rooms("current");
    await enforceLive({ ...base, kind: "kick", kickedRoomId: "named" }, kick.deps);
    expect(kick.calls).toEqual(["kick named acct"]);
    const ban = rooms("current");
    await enforceLive({ ...base, kind: "game_ban", kickedRoomId: "named" }, ban.deps);
    expect(ban.calls).toEqual(["kick named acct", "dropVote acct"]);
    const { deps, calls } = rooms("current");
    expect(await enforceLive({ ...base, kind: "game_ban" }, deps)).toBe(true);
    expect(calls).toEqual(["dropVote acct"]);
  });

  it("renames the seat on the current ship for a name reset; nothing with no ship", async () => {
    const { deps, calls } = rooms("current");
    await enforceLive({ ...base, kind: "name_reset", resetName: "Comet42" }, deps);
    expect(calls).toEqual(["rename current acct Comet42"]);
    const none = rooms(null);
    expect(await enforceLive({ ...base, kind: "name_reset", resetName: "Comet42" }, none.deps)).toBe(true);
    expect(none.calls).toEqual([]);
  });

  it("flags the current ship to check a warned player's standing on their next connect, and nothing else", async () => {
    for (const kind of ["warning", "inactivity_warning"] as const) {
      const { deps, calls } = rooms("current");
      expect(await enforceLive({ ...base, kind }, deps)).toBe(true);
      expect(calls).toEqual(["check current acct"]);
    }
    const none = rooms(null);
    expect(await enforceLive(base, none.deps)).toBe(true);
    expect(none.calls).toEqual([]);
  });

  it("answers false when the ship to flag or a lobby can't be reached, and still does the rest", async () => {
    const down = rooms("current");
    down.deps.checkStanding = async () => "unavailable";
    expect(await enforceLive(base, down.deps)).toBe(false);
    for (const answer of ["not_aboard", "single_player"] as const) {
      const { deps } = rooms("current");
      deps.checkStanding = async () => answer;
      expect(await enforceLive(base, deps)).toBe(true);
    }
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    const lobby = rooms("current");
    lobby.deps.dropVote = async () => {
      throw new Error("RPC down");
    };
    expect(await enforceLive({ ...base, kind: "site_ban" }, lobby.deps)).toBe(false);
    expect(lobby.calls).toEqual(["check current acct", "kick current acct"]);
  });

  it("answers false when a room fails or throws, so staff can retry; a kick already done counts as done", async () => {
    expect(await enforceLive({ ...base, kind: "site_ban" }, rooms("current", "failed").deps)).toBe(false);
    expect(await enforceLive({ ...base, kind: "site_ban" }, rooms("current", "unavailable").deps)).toBe(false);
    expect(await enforceLive({ ...base, kind: "site_ban" }, rooms("current", "not_aboard").deps)).toBe(true);
    expect(await enforceLive({ ...base, kind: "name_reset", resetName: "X1" }, rooms("current", "kicked", "failed").deps)).toBe(false);
    vi.spyOn(console, "warn").mockImplementationOnce(() => {});
    const { deps } = rooms("current");
    deps.kick = async () => {
      throw new Error("RPC down");
    };
    expect(await enforceLive({ ...base, kind: "kick", kickedRoomId: "named" }, deps)).toBe(false);
  });
});

describe("forgivenessPeriod (#658, #659)", () => {
  it("reads whole days from config, and falls back to 4 years otherwise", () => {
    expect(forgivenessPeriod({ SANCTION_FORGIVENESS_DAYS: "30" })).toBe(30 * 24 * 60 * 60 * 1000);
    for (const bad of [undefined, "", "0", "-3", "1.5", "abc"]) expect(forgivenessPeriod({ SANCTION_FORGIVENESS_DAYS: bad })).toBe(FORGIVENESS_PERIOD_MS);
  });
});
