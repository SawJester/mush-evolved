import { describe, expect, it } from "vitest";
import { CHAT_PAGE, roomChannel } from "../src/chat.ts";
import { fullViewFor, stateOfFull, type FullView } from "../src/fullView.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { ICARUS_CRAFT, lostPlace, spacePlace } from "../src/patrol.ts";
import { busiestRoom, CAMERA_STAY_MS, publicSpectatorPage, publicSpectatorPageSource, publicSpectatorView } from "../src/publicSpectator.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, ChannelId, ChatMessage, GameState } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const HERE = "LABORATORY";
const ELSEWHERE = "REFECTORY";

/** p0 is the Mush; `rooms` places p0, p1, ... in order. */
function ship(...rooms: string[]): GameState {
  const s = createGame(makeSeats(rooms.length), testConfig({ startInventory: [ITRACKIE_ITEM] }), 1, { p0: "mush" });
  s.players.forEach((p, i) => (p.room = rooms[i]!));
  return s;
}

const full = (s: GameState): FullView => fullViewFor(s, null);

describe("busiestRoom", () => {
  const order = Object.keys(ship(HERE, HERE).config.rooms);
  const [first, second] = [HERE, ELSEWHERE].sort((a, b) => order.indexOf(a) - order.indexOf(b)) as [string, string];

  it("picks the room with the most living people, and the first in ship order on a tie", () => {
    expect(busiestRoom(ship(first, second, second), null).room).toBe(second);
    expect(busiestRoom(ship(second, first), null).room).toBe(first);
  });

  it("doesn't count the dead or anyone off the ship", () => {
    const s = ship(HERE, ELSEWHERE, ELSEWHERE);
    player(s, "p1").alive = false;
    player(s, "p2").alive = false;
    expect(busiestRoom(s, null).room).toBe(HERE);
    expect(busiestRoom(ship(HERE, ICARUS_CRAFT, ICARUS_CRAFT), null).room).toBe(HERE);
    expect(busiestRoom(ship(HERE, "PATROL_SHIP_A_0", "PATROL_SHIP_A_0"), null).room).toBe(HERE);
    expect(busiestRoom(ship(HERE, lostPlace("p1"), spacePlace("p2")), null).room).toBe(HERE);
  });

  it("stays on a tie, and moves for strictly more people", () => {
    const at = { room: second, since: 0 };
    const tie = { ...ship(first, second), now: CAMERA_STAY_MS };
    expect(busiestRoom(tie, at)).toBe(at);
    const more = { ...ship(first, first, second), now: CAMERA_STAY_MS };
    expect(busiestRoom(more, at)).toEqual({ room: first, since: CAMERA_STAY_MS });
  });

  it("moves at most once a minute of game time", () => {
    const at = { room: second, since: 1000 };
    const s = ship(first, first, second);
    expect(busiestRoom({ ...s, now: 1000 + CAMERA_STAY_MS - 1 }, at)).toBe(at);
    expect(busiestRoom({ ...s, now: 1000 + CAMERA_STAY_MS }, at).room).toBe(first);
  });

  it("stays where it is when nobody is aboard", () => {
    const s = { ...ship(ICARUS_CRAFT, ICARUS_CRAFT), now: CAMERA_STAY_MS };
    const at = { room: ELSEWHERE, since: 0 };
    expect(busiestRoom(s, at)).toBe(at);
    expect(order).toContain(busiestRoom(s, null).room);
  });
});

describe("publicSpectatorView", () => {
  it("shows the room as a plain human in it sees it", () => {
    const s = ship(HERE, HERE, HERE, ELSEWHERE);
    player(s, "p1").skills = [];
    const seat = viewFor(s, "p1");
    const view = publicSpectatorView(full(s), HERE)!;
    for (const key of ["roomItems", "roomEquipment", "hostiles", "doors", "roomOnFire", "log", "chat", "alerts", "ship"] as const) {
      expect(view[key], key).toEqual(seat[key]);
    }
    expect(view.players.filter((p) => p.id !== "p1")).toEqual(seat.players);
  });

  it("gives nothing to act or post with", () => {
    const view = publicSpectatorView(full(ship(HERE, HERE)), HERE)!;
    expect(view.actions).toEqual([]);
    expect(view.chatChannels).toEqual([]);
    expect(view.announceFrom).toEqual({ itrackie: false, megaphone: false });
    expect([view.canSharePlanets, view.canSharePlants, view.canSharePilgred, view.canShareProjects, view.canShareTrades]).toEqual([false, false, false, false, false]);
  });

  it("names people elsewhere only with ACTOPI on", () => {
    const s = ship(HERE, HERE, ELSEWHERE);
    s.bios.actopi = false;
    const off = publicSpectatorView(full(s), HERE)!;
    expect(off.players.find((p) => p.id === "p2")?.room).toBeUndefined();
    expect(off.unidentified).toEqual([ELSEWHERE]);
    s.bios.actopi = true;
    const on = publicSpectatorView(full(s), HERE)!;
    expect(on.players.find((p) => p.id === "p2")?.room).toBe(ELSEWHERE);
    expect(on.unidentified).toEqual([]);
  });

  describe("busy bars", () => {
    const busy = (s: GameState, action: Action) => {
      player(s, "p0").current = { action, since: 1, until: 2, adjustment: { ap: 0, mp: 0 } };
      return publicSpectatorView(full(s), HERE)!.players.find((p) => p.id === "p0")!.busy;
    };
    const secret: Action = { type: "sabotage", equipment: "x" };
    const open: Action = { type: "repair", equipment: "x" };

    it("hides a secret action nobody is there to witness", () => {
      expect(busy(ship(HERE, ELSEWHERE), secret)).toBeUndefined();
      const deadWitness = ship(HERE, HERE);
      player(deadWitness, "p1").alive = false;
      expect(busy(deadWitness, secret)).toBeUndefined();
    });

    it("shows a witnessed secret action, and a public one always", () => {
      expect(busy(ship(HERE, HERE), secret)).toEqual({ since: 1, until: 2 });
      expect(busy(ship(HERE, ELSEWHERE), open)).toEqual({ since: 1, until: 2 });
    });
  });

  it("is null once the game has ended, whose view names accounts and roles", () => {
    const s = ship(HERE, HERE);
    endGame(s, "humans", "humans_dead");
    expect(viewFor(s, "p1").crew).not.toBeNull();
    expect(publicSpectatorView(full(s), HERE)).toBeNull();
    expect(publicSpectatorPage(full(s), HERE, "global", 0)).toBeNull();
  });
});

describe("publicSpectatorPage", () => {
  const message = (channel: ChannelId, seq: number, id = seq + 1): ChatMessage => ({ id, seq, cycle: 1, channel, from: "p1", isBot: false, text: `${channel} ${seq}` });

  /** A delayed view with `count` global messages, of which it holds the last two pages. */
  function delayed(count: number): { view: FullView; all: ChatMessage[] } {
    const s = ship(HERE, HERE, ELSEWHERE);
    const all = Array.from({ length: count }, (_, i) => message("global", i));
    s.chat = all.filter((m) => m.seq >= (Math.floor((count - 1) / CHAT_PAGE) - 1) * CHAT_PAGE);
    s.chatSeq = { global: count };
    s.nextChatId = count + 1;
    return { view: full(s), all };
  }

  it("serves recent pages from the delayed view and older ones from storage", () => {
    const { view, all } = delayed(3 * CHAT_PAGE + 5);
    const source = (page: number) => publicSpectatorPageSource(view, HERE, "global", page);
    expect([0, 1, 2, 3, 4].map(source)).toEqual(["stored", "stored", "state", "state", null]);
    expect([-1, 0.5, Number.NaN].map(source)).toEqual([null, null, null]);
    expect(publicSpectatorPage(view, HERE, "global", 3)?.map((m) => m.seq)).toEqual(all.slice(3 * CHAT_PAGE).map((m) => m.seq));
    expect(publicSpectatorPage(view, HERE, "global", 0)).toBeNull();
    const stored = publicSpectatorPage(view, HERE, "global", 0, all.slice(0, CHAT_PAGE))!;
    expect(stored).toHaveLength(CHAT_PAGE);
    expect(stored.some((m) => "id" in m)).toBe(false);
  });

  it("drops messages newer than the delayed view from a page stored later", () => {
    const { view, all } = delayed(3 * CHAT_PAGE);
    const later = { ...message("global", 7, view.nextChatId), text: "newer" };
    const page = publicSpectatorPage(view, HERE, "global", 0, [...all.slice(0, 7), later])!;
    expect(page.map((m) => m.seq)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("draws the delayed view's ticks", () => {
    const { view, all } = delayed(3 * CHAT_PAGE);
    const typed = { ...all[0]!, text: "- [ ] water" };
    const mark = (checked: number[]): FullView => ({ ...view, chatMarks: { "global:0": { from: "p1", tasks: [0], checked } } });
    expect(publicSpectatorPage(mark([]), HERE, "global", 0, [typed])![0]!.text).toBe("- [ ] water");
    expect(publicSpectatorPage(mark([0]), HERE, "global", 0, [typed])![0]!.text).toBe("- [x] water");
  });

  it("refuses every channel the view doesn't list, and serves every one it does", () => {
    const s = ship(HERE, HERE, ELSEWHERE);
    s.channels.push({ id: "pc-1", name: "x", members: ["p1"], createdBy: "p1", day: 1, cycleOfDay: 1 });
    const readable = publicSpectatorView(full(s), HERE)!.readChannels;
    const hidden: ChannelId[] = ["mush", "graveyard", "pc-1", roomChannel(ELSEWHERE)];
    const channels = [...readable, ...hidden];
    s.chat = channels.map((c, i) => message(c, 0, i + 1));
    s.chatSeq = Object.fromEntries(channels.map((c) => [c, 1]));
    s.nextChatId = channels.length + 1;
    expect(readable).toContain(roomChannel(HERE));
    for (const c of readable) expect(publicSpectatorPage(full(s), HERE, c, 0), c).toHaveLength(1);
    for (const c of hidden) expect(publicSpectatorPage(full(s), HERE, c, 0), c).toBeNull();
  });

  it("never reads the RNG the full view leaves out", () => {
    expect(() => stateOfFull(full(ship(HERE, HERE))).rng).toThrow();
    expect(() => publicSpectatorView(full(ship(HERE, HERE)), HERE)).not.toThrow();
  });
});
