import { describe, expect, it } from "vitest";
import { roomChannel } from "../src/chat.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { publicEquipmentView } from "../src/equipmentView.ts";
import { fullViewFor, seatStarts, stateOfFull, type FullView } from "../src/fullView.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { publicItemView } from "../src/itemView.ts";
import { moderateName } from "../src/moderation.ts";
import { startGame, type GameSetup } from "../src/replay.ts";
import { seatViewFor } from "../src/rules.ts";
import {
  OBSERVER_ID,
  replayChatPage,
  replayChatSearch,
  replayPlayerNames,
  replayRoomChatAccess,
  roomPublicStep,
  roomViewFor,
  streamsOf,
} from "../src/replayView.ts";
import { searchableChat } from "../src/chatSearch.ts";
import { STATE_VERSION } from "../src/viewHistory.ts";
import type { Equipment, GameState, ItemState, LogEntry } from "../src/types.ts";
import { seat } from "./randomGame.ts";
import { noHunters, noIncidents } from "./support.ts";

const setup: GameSetup = {
  seats: Array.from({ length: 4 }, (_, i) => seat(i)),
  config: noHunters(noIncidents({ ...DEFAULT_CONFIG, manualCycles: true })),
  seed: 652,
  rulesVersion: "test",
};

const launchState = startGame(setup);
const base = fullViewFor(launchState, seatStarts(launchState));

function richFull(): FullView {
  const mush = base.players.find((p) => p.role === "mush")!;
  const human = base.players.find((p) => p.role === "human" && p.id !== mush.id)!;
  const deadMush = base.players.find((p) => p.id !== mush.id && p.id !== human.id)!;
  const targetRoom = "HYDRO_GARDEN";
  const otherRoom = "BRIDGE";

  const players = base.players.map((p) => {
    if (p.id === mush.id) {
      return {
        ...p,
        room: targetRoom,
        alive: true,
        name: "Alice",
        isBot: false,
        statuses: ["ninja"],
        mushSkills: ["trapper", "ninja"],
        spot: { kind: "door" as const, door: `${targetRoom}:${otherRoom}` },
        current: { action: { type: "sabotage" as const, equipment: "e-garden" }, since: 100, until: 200 },
      };
    }
    if (p.id === human.id) {
      return {
        ...p,
        room: otherRoom,
        alive: true,
        name: "Bob",
        isBot: false,
      };
    }
    if (p.id === deadMush.id) {
      return {
        ...p,
        room: otherRoom,
        alive: false,
        role: "mush" as const,
        alpha: false,
        isBot: true,
        name: "BotName",
      };
    }
    return { ...p, room: otherRoom, alive: true };
  });

  const hiddenItem: ItemState = {
    id: "i-hidden",
    type: "cooked_ration",
    at: { kind: "room", id: targetRoom },
    hiddenBy: mush.id,
    spores: 2,
    jelly: 1,
    shield: 10,
    spoil: "hazardous",
    mush: true,
  };
  const visibleItem: ItemState = {
    id: "i-visible",
    type: "cooked_ration",
    at: { kind: "room", id: targetRoom },
    spores: 1,
    jelly: 2,
    shield: 15,
    spoil: "unstable",
    mush: true,
  };
  const privateItem: ItemState = {
    id: "i-private",
    type: "cooked_ration",
    at: { kind: "room", id: targetRoom },
    privateTo: mush.id,
  };
  const equip: Equipment = { id: "e-garden", type: "COMMAND_TERMINAL", broken: false, jelly: 2, shield: 20 };

  const log: LogEntry[] = [
    { id: 1, seq: 0, cycle: 1, room: targetRoom, key: "entered", params: { name: mush.character, room: otherRoom }, visibleTo: "all" },
    { id: 2, seq: 1, cycle: 10, room: targetRoom, key: "entered", params: { name: mush.character, room: otherRoom }, visibleTo: "all" },
    { id: 3, seq: 0, cycle: 10, room: targetRoom, key: "tookSpore", visibleTo: [mush.id], kind: "private" },
    { id: 4, seq: 0, cycle: 10, room: targetRoom, key: "delogged", visibleTo: "all", maskedActor: mush.character },
    { id: 5, seq: 0, cycle: 10, room: targetRoom, key: "swallowed", visibleTo: [], defaced: true },
    { id: 6, seq: 0, cycle: 10, key: "shipEvent", visibleTo: "all" },
    { id: 7, seq: 0, cycle: 10, room: otherRoom, key: "otherRoomLine", visibleTo: "all" },
  ];

  return {
    ...base,
    cycle: 10,
    bios: { ...base.bios, actopi: false },
    players,
    contamination: { ...base.contamination, [human.id]: 1 },
    // The human in the other room carries their iTrackie, which is what places them (#802).
    items: [hiddenItem, visibleItem, privateItem, { id: "i-itrackie", type: ITRACKIE_ITEM, at: { kind: "player", id: human.id }, privateTo: human.id }],
    equipment: { ...base.equipment, [targetRoom]: [equip] },
    hostiles: [{ id: "h-mush", kind: "vermin", room: targetRoom, hp: 2, maxHp: 2, mush: true }],
    trappedRooms: [targetRoom],
    fairyRings: [{ room: targetRoom, by: mush.id }],
    fires: [targetRoom, otherRoom],
    reports: [{ kind: "fire", room: targetRoom, at: 100, by: mush.id }],
    brokenDoors: [`${targetRoom}:${otherRoom}`],
    projects: { ...base.projects },
    log,
    channels: [{ id: "pc-1", name: "Secret", members: [mush.id, human.id], createdBy: mush.id, day: 1, cycleOfDay: 1 }],
    chat: [
      { id: 1, seq: 0, cycle: 10, channel: roomChannel(targetRoom), from: mush.id, isBot: false, text: "in room" },
      { id: 2, seq: 0, cycle: 10, channel: "global", from: human.id, isBot: false, text: "global msg" },
      { id: 3, seq: 0, cycle: 10, channel: "mush", from: mush.id, isBot: false, text: "mush secret" },
      { id: 4, seq: 0, cycle: 10, channel: "pc-1", from: mush.id, isBot: false, text: "private msg" },
      { id: 5, seq: 0, cycle: 10, channel: "graveyard", from: deadMush.id, isBot: true, text: "dead msg" },
    ],
    chatSeq: { [roomChannel(targetRoom)]: 1, global: 1, mush: 1, "pc-1": 1, graveyard: 1 },
  };
}

describe("roomViewFor (#652)", () => {
  it("works on an empty room at any step in both modes", () => {
    const emptyRoom = "ALPHA_BAY";
    const full: FullView = { ...base, players: base.players.map((p) => ({ ...p, room: "BRIDGE" })) };
    for (const allSeeing of [true, false]) {
      const { view, reveal } = roomViewFor(full, emptyRoom, allSeeing);
      expect(view.you.id).toBe(OBSERVER_ID);
      expect(view.you.room).toBe(emptyRoom);
      expect(view.players.filter((p) => p.room === emptyRoom)).toEqual([]);
      expect(allSeeing ? reveal !== null : reveal === null).toBe(true);
    }
  });

  it("all-seeing mode exposes hidden items, secret attributes, traps, fairy rings, all locations/fires/broken doors, all log lines and channels", () => {
    const full = richFull();
    const targetRoom = "HYDRO_GARDEN";
    const streams = streamsOf(full);
    const { view, reveal } = roomViewFor(full, targetRoom, true, streams);

    expect(reveal).not.toBeNull();
    expect(view.you.id).toBe(OBSERVER_ID);
    expect(view.you.room).toBe(targetRoom);
    expect(view.actions).toEqual([]);
    expect(view.chatChannels).toEqual([]);

    // Hidden + private items + secret attributes on items/equipment/hostiles/room.
    expect(view.roomItems.map((i) => i.id)).toEqual(["i-hidden", "i-visible", "i-private"]);
    expect(view.roomItems.find((i) => i.id === "i-hidden")?.hidden).toBe(true);
    expect(view.roomItems.find((i) => i.id === "i-visible")?.spores).toBe(1);
    expect(view.roomEquipment[0]?.jelly).toBe(2);
    expect(view.roomEquipment[0]?.shield).toBe(20);
    expect(view.hostiles[0]?.mush).toBe(true);
    expect(view.roomTrapped).toBe(true);
    expect(view.roomFairyRing).toBe(true);

    // All living crew locations, all fires, all broken doors, door spot, busy bar even for ninja/secret.
    expect(view.unidentified).toEqual([]);
    expect(view.players.every((p) => !p.alive || p.room !== undefined)).toBe(true);
    expect(view.burningRooms).toEqual(["HYDRO_GARDEN", "BRIDGE"]);
    expect(view.brokenDoors.length).toBeGreaterThan(0);
    const mushView = view.players.find((p) => p.room === targetRoom)!;
    expect(mushView.mush).toBe(true);
    expect(mushView.spot?.kind).toBe("door");
    expect(mushView.busy).toEqual({ since: 100, until: 200 });

    // Log: all visibilities in room (including old cycle, private, defaced) + ship-wide public; excludes other rooms.
    expect(view.log.map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(view.log.find((e) => e.id === 2)?.key).toBe("entered");

    // Chat: room + all ship-wide + private + mush + graveyard.
    expect(view.readChannels).toContain(roomChannel(targetRoom));
    expect(view.readChannels).toContain("mush");
    expect(view.readChannels).toContain("graveyard");
    expect(view.readChannels).toContain("pc-1");
    expect(view.chat.map((m) => m.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it("room public mode enforces public visibility only and strips all hidden data", () => {
    const full = richFull();
    const targetRoom = "HYDRO_GARDEN";
    const { view, reveal } = roomViewFor(full, targetRoom, false, streamsOf(full));

    expect(reveal).toBeNull();
    expect(view.you.id).toBe(OBSERVER_ID);

    // Hidden and private items excluded; secret attributes stripped from visible item, equipment, hostile, room.
    expect(view.roomItems.map((i) => i.id)).toEqual(["i-visible"]);
    expect(view.roomItems[0]).toEqual(publicItemView(full as unknown as GameState, full.items[1]!));
    expect(view.roomItems[0]?.spores).toBeUndefined();
    expect(view.roomItems[0]?.jelly).toBeUndefined();
    expect(view.roomItems[0]?.shield).toBeUndefined();
    expect(view.roomItems[0]?.spoil).toBeUndefined();
    expect(view.roomItems[0]?.mush).toBeUndefined();
    expect(view.roomEquipment[0]).toEqual(publicEquipmentView(full as unknown as GameState, full.equipment[targetRoom]![0]!));
    expect(view.roomEquipment[0]?.jelly).toBeUndefined();
    expect(view.roomEquipment[0]?.shield).toBeUndefined();
    expect(view.hostiles[0]?.mush).toBeUndefined();
    expect(view.roomTrapped).toBe(false);
    expect(view.roomFairyRing).toBe(false);

    // Normal public ship visibility: ACTOPI off -> other rooms' living crew unidentified; reported fires only; undetected broken doors hidden.
    expect(view.unidentified.length).toBeGreaterThan(0);
    expect(view.burningRooms).toEqual(["HYDRO_GARDEN"]);
    expect(view.brokenDoors).toEqual([]);

    // Living Mush not flagged; dead Mush flagged; no Tracker door spot; no busy bar for ninja/secret.
    const livingMush = view.players.find((p) => p.room === targetRoom)!;
    expect(livingMush.mush).toBeUndefined();
    expect(livingMush.mushSkills).toBeUndefined();
    expect(livingMush.spot).toBeUndefined();
    expect(livingMush.busy).toBeUndefined();
    const deadMush = view.players.find((p) => !p.alive)!;
    expect(deadMush.mush).toBe(true);

    // Log: visibleTo === "all" only, within config.logWindow.cycles, undirected move keys, no maskedActor/defaced.
    expect(view.log.map((e) => e.id)).toEqual([2, 4, 6]);
    expect(view.log.find((e) => e.id === 2)?.key).toBe("enteredRoom");
    expect(view.log.find((e) => e.id === 2)?.params?.room).toBeUndefined();
    expect(view.log.find((e) => e.id === 4)?.maskedActor).toBeUndefined();

    // Chat: room + public ship-wide only; no Mush, private, or graveyard.
    expect(view.readChannels).toContain(roomChannel(targetRoom));
    expect(view.readChannels).toContain("global");
    expect(view.readChannels).not.toContain("mush");
    expect(view.readChannels).not.toContain("graveyard");
    expect(view.readChannels).not.toContain("pc-1");
    expect(view.privateChannels).toEqual([]);
    expect(view.chat.map((m) => m.id)).toEqual([1, 2]);
  });

  it("room public mode busy bars match live activitySeen (public, secret, covert on camera, never ninja)", () => {
    const full = richFull();
    const targetRoom = "HYDRO_GARDEN";
    const human = full.players.find((p) => p.role === "human")!;
    const withAction = (action: NonNullable<GameState["players"][number]["current"]>["action"], camera = false): FullView => ({
      ...full,
      players: full.players.map((p) =>
        p.id === human.id ? { ...p, room: targetRoom, alive: true, current: { action, since: 50, until: 150 } } : p,
      ),
      equipment: camera
        ? { ...full.equipment, [targetRoom]: [...(full.equipment[targetRoom] ?? []), { id: "e-cam", type: "CAMERA", broken: false }] }
        : full.equipment,
    });

    // Public action -> shown.
    expect(roomViewFor(withAction({ type: "repair", equipment: "e-garden" }), targetRoom, false).view.players.find((p) => p.id === human.id)?.busy).toEqual({ since: 50, until: 150 });
    // Secret action (non-ninja) -> shown, matching live activitySeen.
    expect(roomViewFor(withAction({ type: "sabotage", equipment: "e-garden" }), targetRoom, false).view.players.find((p) => p.id === human.id)?.busy).toEqual({ since: 50, until: 150 });
    // Covert action -> hidden without camera, shown with working camera.
    expect(roomViewFor(withAction({ type: "trap_room" }, false), targetRoom, false).view.players.find((p) => p.id === human.id)?.busy).toBeUndefined();
    expect(roomViewFor(withAction({ type: "trap_room" }, true), targetRoom, false).view.players.find((p) => p.id === human.id)?.busy).toEqual({ since: 50, until: 150 });
  });

  // `roomViewFor` copies `viewFor`'s visibility rules (#652): room-public mode must show a room exactly as a plain human
  // standing in it sees it. A rule added to `viewFor` but not to `roomViewFor` fails here.
  it("room public mode matches what a plain living human in the room sees", () => {
    const rich = richFull();
    const targetRoom = "HYDRO_GARDEN";
    const witness = rich.players.find((p) => p.role === "human" && p.alive)!;
    const worker = rich.players.find((p) => p.alive && p.id !== witness.id && p.room !== targetRoom)!;
    const full: FullView = {
      ...rich,
      players: rich.players.map((p) =>
        p.id === witness.id
          ? { ...p, room: targetRoom, skills: [], current: null }
          : p.id === worker.id
            ? { ...p, room: targetRoom, current: { action: { type: "repair" as const, equipment: "e-garden" }, since: 50, until: 150 } }
            : p,
      ),
    };
    const seat = seatViewFor(stateOfFull(full), witness.id);
    const { view } = roomViewFor(full, targetRoom, false);

    for (const key of ["roomItems", "roomEquipment", "hostiles", "doors", "roomOnFire", "roomDefaced", "roomCeasefire", "roomTrapped", "roomFairyRing"] as const) {
      expect(view[key], key).toEqual(seat[key]);
    }
    // Everyone but the witness (a seat view leaves itself out of `players`), here and elsewhere.
    expect(view.players.filter((p) => p.id !== witness.id)).toEqual(seat.players);
    expect(view.players.find((p) => p.id === worker.id)?.busy).toEqual({ since: 50, until: 150 });
    // The room's public lines and the ship-wide ones; the witness has no private lines of their own here.
    expect(view.log).toEqual(seat.log);
  });

  it("replayPlayerNames returns moderated names for humans and null for bots", () => {
    const full = richFull();
    const names = replayPlayerNames(full);
    const livingMush = full.players.find((p) => p.room === "HYDRO_GARDEN")!;
    const deadBot = full.players.find((p) => !p.alive)!;
    expect(names[livingMush.id]).toBe(moderateName("Alice"));
    expect(names[deadBot.id]).toBeNull();
  });

  describe("roomPublicStep (#654)", () => {
    const targetRoom = "HYDRO_GARDEN";
    const otherRoom = "BRIDGE";
    const build = { rulesVersion: "test", stateVersion: STATE_VERSION };

    it("counts public log lines and room chat, but ignores private log lines and other rooms", () => {
      const prev = richFull();
      const maxLogId = prev.log.reduce((m, e) => Math.max(m, e.id), 0);
      const maxChatId = prev.chat.reduce((m, c) => Math.max(m, c.id), 0);
      const mush = prev.players.find((p) => p.room === targetRoom)!;

      // Private log line in targetRoom -> NOT publicly visible.
      const privateLog: FullView = {
        ...prev,
        log: [...prev.log, { id: maxLogId + 1, cycle: prev.cycle, room: targetRoom, visibleTo: [mush.id], key: "extractedSpore", actor: mush.id }],
      };
      expect(roomPublicStep({ view: privateLog, build }, prev, targetRoom)).toBe(false);

      // Public log line in targetRoom -> publicly visible.
      const publicLog: FullView = {
        ...prev,
        log: [...prev.log, { id: maxLogId + 2, cycle: prev.cycle, room: targetRoom, visibleTo: "all", key: "repaired", actor: mush.id }],
      };
      expect(roomPublicStep({ view: publicLog, build }, prev, targetRoom)).toBe(true);
      expect(roomPublicStep({ view: publicLog, build }, prev, otherRoom)).toBe(false);

      // Room chat in targetRoom -> publicly visible.
      const roomMsg: FullView = {
        ...prev,
        chat: [...prev.chat, { id: maxChatId + 1, channel: roomChannel(targetRoom), seq: 99, cycle: prev.cycle, from: mush.id, text: "hello" }],
      };
      expect(roomPublicStep({ view: roomMsg, build }, prev, targetRoom)).toBe(true);
      expect(roomPublicStep({ view: roomMsg, build }, prev, otherRoom)).toBe(false);
    });

    it("counts entering/leaving and visible walks, but ignores covert door listening and stealth toggles", () => {
      const rich = richFull();
      const mover = rich.players.find((p) => p.alive && p.room === otherRoom)!;
      const inRoom = rich.players.find((p) => p.alive && p.room === targetRoom)!;
      const prev: FullView = {
        ...rich,
        players: rich.players.map((p) => (p.id === inRoom.id ? { ...p, spot: { kind: "cell" as const, x: 1, y: 1 } } : p)),
      };

      // Entering targetRoom -> publicly visible in both rooms.
      const entered: FullView = {
        ...prev,
        players: prev.players.map((p) => (p.id === mover.id ? { ...p, room: targetRoom } : p)),
      };
      expect(roomPublicStep({ view: entered, build }, prev, targetRoom)).toBe(true);
      expect(roomPublicStep({ view: entered, build }, prev, otherRoom)).toBe(true);

      // Visible cell walk in targetRoom -> publicly visible.
      const walked: FullView = {
        ...prev,
        players: prev.players.map((p) => (p.id === inRoom.id ? { ...p, spot: { kind: "cell", x: 3, y: 4 } } : p)),
      };
      expect(roomPublicStep({ view: walked, build }, prev, targetRoom)).toBe(true);

      // Covert door-listening spot -> NOT publicly visible.
      const listening: FullView = {
        ...prev,
        players: prev.players.map((p) => (p.id === inRoom.id ? { ...p, spot: { kind: "door", door: otherRoom } } : p)),
      };
      expect(roomPublicStep({ view: listening, build }, prev, targetRoom)).toBe(false);

      // Stealth status toggle (ninja) -> NOT publicly visible.
      const toggledNinja: FullView = {
        ...prev,
        players: prev.players.map((p) => (p.id === inRoom.id ? { ...p, statuses: [...p.statuses, "ninja"] } : p)),
      };
      expect(roomPublicStep({ view: toggledNinja, build }, prev, targetRoom)).toBe(false);
    });

    it("counts publicly visible busy bars, but ignores covert/ninja actions", () => {
      const actor = base.players.find((p) => p.alive)!;
      const prev: FullView = {
        ...base,
        players: base.players.map((p) => (p.id === actor.id ? { ...p, room: targetRoom, statuses: [], current: null } : p)),
      };

      // Public action bar starts -> publicly visible.
      const publicBusy: FullView = {
        ...prev,
        players: prev.players.map((p) =>
          p.id === actor.id ? { ...p, current: { action: { type: "repair", equipment: "e-garden" }, since: 50, until: 150 } } : p,
        ),
      };
      expect(roomPublicStep({ view: publicBusy, build }, prev, targetRoom)).toBe(true);

      // Covert action bar without camera -> NOT publicly visible.
      const covertBusy: FullView = {
        ...prev,
        players: prev.players.map((p) =>
          p.id === actor.id ? { ...p, current: { action: { type: "trap_room" }, since: 50, until: 150 } } : p,
        ),
      };
      expect(roomPublicStep({ view: covertBusy, build }, prev, targetRoom)).toBe(false);

      // Ninja doing a public action -> NOT publicly visible.
      const ninjaBusy: FullView = {
        ...prev,
        players: prev.players.map((p) =>
          p.id === actor.id
            ? { ...p, role: "mush", mushSkills: ["ninja"], statuses: ["ninja"], current: { action: { type: "repair", equipment: "e-garden" }, since: 50, until: 150 } }
            : p,
        ),
      };
      expect(roomPublicStep({ view: ninjaBusy, build }, prev, targetRoom)).toBe(false);
    });
  });

  describe("replayRoomChatAccess (#654)", () => {
    it("allows room + public ship channels in room-public mode and everything in all-seeing", () => {
      const full: FullView = { ...richFull(), nextChatId: 10 };
      const targetRoom = "HYDRO_GARDEN";
      const searchable = searchableChat(full.chat);

      const pubAccess = replayRoomChatAccess(full, targetRoom, false);
      expect(replayChatSearch(full, searchable, { query: "in room" }, pubAccess).hits.map((m) => m.id)).toEqual([1]);
      expect(replayChatSearch(full, searchable, { query: "global msg" }, pubAccess).hits.map((m) => m.id)).toEqual([2]);
      expect(replayChatSearch(full, searchable, { query: "mush secret" }, pubAccess).hits).toEqual([]);
      expect(replayChatSearch(full, searchable, { query: "private msg" }, pubAccess).hits).toEqual([]);
      expect(replayChatPage(full, full.chat, "mush", 0, pubAccess)).toEqual([]);
      expect(replayChatPage(full, full.chat, roomChannel(targetRoom), 0, pubAccess).map((m) => m.id)).toEqual([1]);

      const allAccess = replayRoomChatAccess(full, targetRoom, true);
      expect(replayChatSearch(full, searchable, { query: "mush secret" }, allAccess).hits.map((m) => m.id)).toEqual([3]);
      expect(replayChatPage(full, full.chat, "mush", 0, allAccess).map((m) => m.id)).toEqual([3]);
    });
  });
});
