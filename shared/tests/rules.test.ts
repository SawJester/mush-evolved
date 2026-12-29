import { describe, expect, it } from "vitest";
import { CHAT_PAGE, MAX_CHAT_LENGTH, sendChat } from "../src/chat.ts";
import { DEFAULT_CONFIG, SHIP_ROOMS } from "../src/config.ts";
import { deepFreeze } from "../src/helpers.ts";
import { convert, cure } from "../src/infection.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { logCovert, logPrivate, logPublic, logSecret } from "../src/log.ts";
import { swapMinds } from "../src/mind.ts";
import { apGain, mpGain, moveCost, movementRules, MODIFIERS } from "../src/modifiers.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { tick } from "../src/queue.ts";
import { applyInput } from "../src/replay.ts";
import { applyAction, createGame, newCycle, viewFor } from "../src/rules.ts";
import { installCameraIn } from "./cameras.ts";
import { CHAT_CHANNELS, type Action, type ChatChannel, type GameState, type MovementRules, type PlayerId } from "../src/types.ts";
import { makeSeats, player, mustApply, noCharacterModifiers, offered, testConfig, leaveITrackie } from "./support.ts";

const seats = makeSeats(8, "others");
// End cycle (`ready`) on, so these tests can also pass a cycle the testing way.
// MP starts empty here, so these tests see a move convert AP (the start MP is checked in "createGame").
const newGame = (seed = 42) =>
  createGame(seats, noCharacterModifiers(testConfig({ mushCount: 2, startInventory: [ITRACKIE_ITEM], manualCycles: true, startMp: 0 })), seed);

const move = (to: string): Action => ({ type: "move", to });

describe("createGame", () => {
  it("is deterministic for a given seed", () => {
    expect(newGame(7)).toEqual(newGame(7));
  });

  it("starts everyone with 12 MP", () => {
    const start = createGame(seats, { ...DEFAULT_CONFIG, manualCycles: true }, 42);
    for (const p of start.players) expect(p.mp).toBe(12);
  });

  it("starts everyone at full HP and half morale", () => {
    for (const p of newGame().players) expect(p).toMatchObject({ hp: 14, morale: 7 });
  });

  it("starts everyone in the laboratory", () => {
    expect(newGame().players.every((p) => p.room === "LABORATORY")).toBe(true);
  });

  it("assigns the configured number of Mush", () => {
    const mush = newGame().players.filter((p) => p.role === "mush");
    expect(mush).toHaveLength(DEFAULT_CONFIG.mushCount);
  });
});

describe("ship map", () => {
  const rooms = DEFAULT_CONFIG.rooms;

  it("has a way back through every door", () => {
    for (const [from, targets] of Object.entries(rooms)) {
      for (const to of targets) expect(rooms[to], `${from} -> ${to}`).toContain(from);
    }
  });

  it("can reach every room from the start room", () => {
    const seen = new Set([DEFAULT_CONFIG.startRoom]);
    for (const room of seen) for (const next of rooms[room] ?? []) seen.add(next);
    expect([...seen].sort()).toEqual(SHIP_ROOMS.map((r) => r.id).sort());
  });
});

describe("applyAction", () => {
  it("moves along an edge, converting 1 AP into 3 MP when MP is empty", () => {
    const next = mustApply(newGame(), "p0", move("CORRIDOR_A"));
    const p0 = player(next, "p0");
    expect(p0.room).toBe("CORRIDOR_A");
    expect(p0.ap).toBe(DEFAULT_CONFIG.startAp - 1);
    expect(p0.mp).toBe(2);
  });

  it("spends MP before AP: three moves cost one AP, the fourth converts again", () => {
    let state = newGame();
    for (const to of ["CORRIDOR_A", "LABORATORY", "CORRIDOR_A"]) state = mustApply(state, "p0", move(to));
    expect(player(state, "p0")).toMatchObject({ ap: DEFAULT_CONFIG.startAp - 1, mp: 0 });
    state = mustApply(state, "p0", move("LABORATORY"));
    expect(player(state, "p0")).toMatchObject({ ap: DEFAULT_CONFIG.startAp - 2, mp: 2 });
  });

  it("offers no moves with neither MP nor AP left", () => {
    const state = newGame();
    Object.assign(player(state, "p0"), { ap: 0, mp: 0 });
    expect(offered(state, "p0").some((a) => a.type === "move")).toBe(false);
  });

  describe("days", () => {
    const endCycle = (st: GameState) =>
      st.players.filter((p) => p.alive).reduce((s2, p) => mustApply(s2, p.id, { type: "ready" }), st);
    const morale = (st: GameState, id: PlayerId) => player(st, id).morale;

    it("starts on day 1, cycle 1 and derives the day from the cycle", () => {
      const v = viewFor(newGame(), "p0");
      expect([v.day, v.cycleOfDay]).toEqual([1, 1]);
    });

    it("costs every living player the daily morale loss only when a day ends", () => {
      let state = newGame();
      const start = morale(state, "p0");
      for (let i = 0; i < DEFAULT_CONFIG.cyclesPerDay - 1; i++) state = endCycle(state);
      expect(viewFor(state, "p0").cycleOfDay).toBe(DEFAULT_CONFIG.cyclesPerDay);
      expect(morale(state, "p0")).toBe(start);
      state = endCycle(state);
      const v = viewFor(state, "p0");
      expect([v.day, v.cycleOfDay]).toEqual([2, 1]);
      expect(state.players.every((p) => p.morale === start - DEFAULT_CONFIG.moralePerDay)).toBe(true);
    });

    it("never takes morale below 0 and skips the dead", () => {
      let state = newGame();
      player(state, "p0").morale = 0;
      player(state, "p1").alive = false;
      const dead = morale(state, "p1");
      for (let i = 0; i < DEFAULT_CONFIG.cyclesPerDay; i++) state = endCycle(state);
      expect(morale(state, "p0")).toBe(0);
      expect(morale(state, "p1")).toBe(dead);
    });
  });

  it("keeps MP across cycles and gains mpPerCycle, up to the cap", () => {
    let state = mustApply(newGame(), "p0", move("CORRIDOR_A"));
    const mp = player(state, "p0").mp;
    for (const s of seats) state = mustApply(state, s.id, { type: "ready" });
    expect(player(state, "p0").mp).toBe(Math.min(player(state, "p0").maxMp, mp + state.config.mpPerCycle));
  });

  it("a broken Gravity Simulator takes 1 MP off each cycle change and each conversion, never below 0", () => {
    const base = newGame();
    const broken = structuredClone(base);
    const sim = Object.values(broken.equipment).flat().find((e) => e.type === "GRAVITY_SIMULATOR")!;
    sim.broken = true;
    const p = player(base, "p0");
    expect(movementRules(broken, p).mpPerConversion).toBe(movementRules(base, p).mpPerConversion - 1);
    expect(mpGain(broken, p)).toBe(mpGain(base, p) - 1);
    broken.config = { ...broken.config, mpPerCycle: 0 };
    expect(mpGain(broken, p)).toBe(0);
  });

  it("rejects moves to non-adjacent rooms without changing state", () => {
    const moved = mustApply(newGame(), "p0", { type: "move", to: "CORRIDOR_A" });
    const result = applyAction(moved, "p0", { type: "move", to: "REFECTORY" });
    expect(result.ok).toBe(false);
  });

  it("does not mutate the input state", () => {
    const state = newGame();
    const before = JSON.parse(JSON.stringify(state));
    mustApply(state, "p0", { type: "move", to: "CORRIDOR_A" });
    expect(state).toEqual(before);
  });

  it("never writes to a deep-frozen state.config", () => {
    const state = newGame();
    deepFreeze(state.config);
    const afterAction = mustApply(state, "p0", { type: "move", to: "CORRIDOR_A" });
    expect(afterAction.config).toBe(state.config);
    const afterInput = applyInput(afterAction, { type: "action", by: "p1", action: { type: "move", to: "CORRIDOR_A" }, at: 1000 });
    expect(afterInput.ok).toBe(true);
    if (!afterInput.ok) return;
    const afterTick = tick(afterInput.state, 10_000_000);
    expect(afterTick.ok).toBe(true);
    if (!afterTick.ok) return;
    const afterChat = sendChat(afterTick.state, "p0", "global", "hello");
    expect(afterChat.ok).toBe(true);
    if (!afterChat.ok) return;
    const afterCycle = newCycle(afterChat.state, 10_000_001);
    expect(afterCycle.ok).toBe(true);
    if (!afterCycle.ok) return;
    expect(afterCycle.state.config).toBe(state.config);
  });

  it("advances the cycle once everyone is ready, adding 1 AP to what is left", () => {
    let state = mustApply(newGame(), "p0", { type: "move", to: "CORRIDOR_A" });
    for (const s of seats) state = mustApply(state, s.id, { type: "ready" });
    expect(state.cycle).toBe(2);
    expect(player(state, "p0").ap).toBe(8); // started 8, spent 1, gained 1
    expect(state.players.filter((p) => p.id !== "p0").every((p) => p.ap === 9 && !p.ready)).toBe(true);
  });

  it("never gains AP past the cap of 12", () => {
    let state = newGame();
    for (let cycle = 0; cycle < 6; cycle++) for (const s of seats) state = mustApply(state, s.id, { type: "ready" });
    expect(state.cycle).toBe(7);
    expect(state.players.every((p) => p.ap === 12)).toBe(true);
    expect(viewFor(state, "p0").maxAp).toBe(12);
  });

  it("gains 2 AP per cycle while lying down", () => {
    let state = newGame();
    player(state, "p0").modifiers.push("lying_down");
    for (const s of seats) state = mustApply(state, s.id, { type: "ready" });
    expect(player(state, "p0").ap).toBe(10);
    expect(player(state, "p1").ap).toBe(9);
    expect(apGain(state, player(state, "p0"))).toBe(2);
  });
});

describe("moveCost", () => {
  const rules: MovementRules = { mpPerMove: 1, apPerConversion: 1, mpPerConversion: 3, mpCap: 12 };

  it("uses MP when there is enough", () => {
    expect(moveCost(rules, { ap: 0, mp: 1 })).toEqual({ ap: 0, mpAfter: 0 });
  });

  it("converts AP when MP is short", () => {
    expect(moveCost(rules, { ap: 1, mp: 0  })).toEqual({ ap: 1, mpAfter: 2 });
  });

  it("never converts past the MP cap", () => {
    expect(moveCost({ ...rules, mpPerMove: 2, mpCap: 2 }, { ap: 1, mp: 1  })).toEqual({ ap: 1, mpAfter: 0 });
  });

  it("is unaffordable without MP or enough AP", () => {
    expect(moveCost(rules, { ap: 0, mp: 0  })).toBeNull();
    expect(moveCost({ ...rules, mpPerMove: 5, mpPerConversion: 3 }, { ap: 4, mp: 0 })).toBeNull();
  });
});

describe("modifiers", () => {
  it("fold a player's modifiers over the base movement rules, in order", () => {
    const state = newGame();
    player(state, "p0").modifiers = ["double", "plusOne"];
    const registry = {
      double: { movement: (r: MovementRules) => ({ ...r, mpPerConversion: r.mpPerConversion * 2 }) },
      plusOne: { movement: (r: MovementRules) => ({ ...r, mpPerConversion: r.mpPerConversion + 1 }) },
    };
    expect(movementRules(state, player(state, "p0"), registry).mpPerConversion).toBe(7);
    expect(movementRules(state, player(state, "p1"), registry)).toEqual(DEFAULT_CONFIG.movement);
  });

  it("change what a move actually costs", () => {
    MODIFIERS["test:richConversion"] = { movement: (r) => ({ ...r, mpPerConversion: 5 }) };
    try {
      const state = newGame();
      player(state, "p0").modifiers = ["test:richConversion"];
      expect(player(mustApply(state, "p0", move("CORRIDOR_A")), "p0").mp).toBe(4);
    } finally {
      delete MODIFIERS["test:richConversion"];
    }
  });
});

describe("room log", () => {
  const texts = (state: GameState, id: PlayerId) => viewFor(state, id).log.map((e) => e.key + (e.params ? ` ${JSON.stringify(e.params)}` : ""));

  it("shows a room's public history only to players in that room, including what happened before they came", () => {
    let state = mustApply(newGame(), "p1", move("CORRIDOR_A")); // p1: lab -> corridor
    // Without Tracker, no direction (logWindow.test.ts).
    expect(texts(state, "p0")).toContain('leftRoom {"name":"chun"}');
    expect(texts(state, "p0")).not.toContain('enteredRoom {"name":"chun"}');
    state = mustApply(state, "p0", move("CORRIDOR_A"));
    expect(texts(state, "p0")).toContain('enteredRoom {"name":"chun"}');
    expect(texts(state, "p0")).not.toContain("Player 1 left for Corridor front.");
  });

  it("always shows ship-wide entries", () => {
    const start = newGame();
    logPublic(start, undefined, "shipWide");
    const state = mustApply(start, "p0", move("CORRIDOR_A"));
    expect(texts(state, "p0")).toContain("shipWide");
  });

  it("never shows private entries to anyone else", () => {
    const state = newGame();
    logPrivate(state, "p0", "you feel watched");
    expect(texts(state, "p0")).toContain("you feel watched");
    expect(texts(state, "p1")).not.toContain("you feel watched");
  });

  it("makes secret actions room history only when someone else witnessed them", () => {
    let state = newGame(); // everyone in the lab
    logSecret(state, "p0", "witnessed");
    expect(texts(state, "p1")).toContain("witnessed");

    state = mustApply(state, "p0", move("CORRIDOR_A")); // p0 alone in the corridor
    logSecret(state, "p0", "unseen");
    expect(texts(state, "p0")).toContain("unseen");
    state = mustApply(state, "p1", move("CORRIDOR_A")); // arriving later doesn't reveal it
    expect(texts(state, "p1")).not.toContain("unseen");
  });

  it("makes secret actions room history when a camera is in the room, even unwitnessed and despite hideFrom", () => {
    let state = newGame();
    installCameraIn(state, "CORRIDOR_A");
    state = mustApply(state, "p0", move("CORRIDOR_A"));
    logSecret(state, "p0", "filmed");
    state = mustApply(state, "p1", move("CORRIDOR_A"));
    expect(texts(state, "p1")).toContain("filmed");
    logSecret(state, "p0", "filmedVictim", undefined, "p1");
    expect(texts(state, "p1")).toContain("filmedVictim");
  });

  it("shows covert actions only to the actor unless a camera is in the room", () => {
    let state = newGame(); // everyone in the lab, no camera
    installCameraIn(state, "CORRIDOR_A");
    logCovert(state, "p0", "covert");
    expect(texts(state, "p0")).toContain("covert");
    expect(texts(state, "p1")).not.toContain("covert");

    state = mustApply(state, "p0", move("CORRIDOR_A")); // the camera installed above is here
    logCovert(state, "p0", "filmed");
    expect(texts(state, "p1")).not.toContain("filmed"); // other rooms never see it
    state = mustApply(state, "p1", move("CORRIDOR_A"));
    expect(texts(state, "p1")).toContain("filmed");
  });
});

describe("chat", () => {
  const mustChat = (state: GameState, id: PlayerId, text: string) => {
    const r = sendChat(state, id, "global", text);
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };

  it("posts trimmed global messages that everyone sees, labeled with sender and bot status", () => {
    const state = mustChat(newGame(), "p1", "  hello  ");
    for (const s of seats) {
      expect(viewFor(state, s.id).chat).toEqual([
        { seq: 0, cycle: 1, channel: "global", from: "p1", isBot: true, text: "hello" },
      ]);
    }
  });

  it("rejects empty and over-long messages without changing state", () => {
    const state = newGame();
    expect(sendChat(state, "p0", "global", "   ").ok).toBe(false);
    expect(sendChat(state, "p0", "global", "x".repeat(MAX_CHAT_LENGTH + 1)).ok).toBe(false);
    expect(state.chat).toEqual([]);
  });

  it("keeps each channel's open page and the one before it, without touching other channels", () => {
    const r = sendChat(newGame(), "p0", "botany", "water the plants");
    if (!r.ok) throw new Error(r.error);
    let state = r.state;
    for (let i = 0; i < 3 * CHAT_PAGE + 5; i++) state = mustChat(state, "p0", `m${i}`);
    const global = state.chat.filter((m) => m.channel === "global");
    expect(global.map((m) => m.seq)).toEqual(Array.from({ length: CHAT_PAGE + 5 }, (_, i) => 2 * CHAT_PAGE + i));
    expect(state.chat.some((m) => m.channel === "botany")).toBe(true);
    expect(viewFor(state, "p1").chatCounts).toEqual({ global: 3 * CHAT_PAGE + 5, botany: 1 });
  });

  it("is closed to dead players", () => {
    const state = newGame();
    player(state, "p0").alive = false;
    expect(sendChat(state, "p0", "global", "boo").ok).toBe(false);
    expect(viewFor(state, "p0").chatChannels).toEqual(["graveyard"]);
  });
});

describe("iTrackie and feature threads", () => {
  const myITrackie = (state: GameState, id: PlayerId) =>
    viewFor(state, id).inventory.find((i) => i.type === ITRACKIE_ITEM)!.id;
  const mustChat = (state: GameState, id: PlayerId, channel: ChatChannel, text: string) => {
    const r = sendChat(state, id, channel, text);
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };

  it("starts everyone carrying an iTrackie in one of their slots", () => {
    const state = newGame();
    for (const s of seats) {
      const view = viewFor(state, s.id);
      expect(view.inventory.map((i) => i.type)).toEqual([ITRACKIE_ITEM]);
      expect(view.chatChannels.filter((c) => c !== "mush" && !c.startsWith("room-"))).toEqual([...CHAT_CHANNELS]);
    }
  });

  it("posts to a feature thread that every iTrackie holder reads, tagged with its channel", () => {
    const state = mustChat(newGame(), "p1", "pilgred", "need a wrench");
    for (const s of seats) {
      expect(viewFor(state, s.id).chat).toEqual([
        { seq: 0, cycle: 1, channel: "pilgred", from: "p1", isBot: true, text: "need a wrench" },
      ]);
    }
  });

  it("closes global chat and every thread, reading and posting, once your iTrackie is in another room", () => {
    let state = mustChat(newGame(), "p1", "global", "hello");
    player(state, "p0").role = "human";
    state = mustChat(state, "p1", "botany", "plants");
    state = leaveITrackie(state, "p0");

    const view = viewFor(state, "p0");
    expect(view.chatChannels).toEqual([`room-${view.you.room}`]);
    expect(view.chat).toEqual([]);
    for (const channel of CHAT_CHANNELS) expect(sendChat(state, "p0", channel, "hi").ok).toBe(false);
    expect(JSON.stringify(view)).not.toContain("plants");
    expect(JSON.stringify(view)).not.toContain("hello");
  });

  it("works from your room's floor for you alone: closed when you leave it, the full history when you're back (owner, 2026-12-28)", () => {
    let state = mustChat(newGame(), "p1", "research", "old news");
    const dropped = myITrackie(state, "p2");
    const read = () => viewFor(state, "p2").chat.map((m) => m.text);
    state = mustApply(state, "p2", { type: "drop", item: dropped });
    expect(read()).toEqual(["old news"]);
    expect(sendChat(state, "p2", "global", "hi").ok).toBe(true);
    const home = player(state, "p2").room;
    player(state, "p2").room = "REFECTORY";
    expect(read()).toEqual([]);
    player(state, "p2").room = home;
    expect(read()).toEqual(["old news"]);
    // Broken, it opens nothing; taken by someone else in the room, neither.
    const broken = structuredClone(state);
    broken.items.find((i) => i.id === dropped)!.broken = true;
    expect(viewFor(broken, "p2").chatChannels).not.toContain("global");
    state = mustApply(state, "p1", { type: "take", item: dropped });
    expect(read()).toEqual([]);
  });

  it("parses every channel and rejects unknown ones", () => {
    const chat = (channel: unknown) => parseGameMessage(JSON.stringify({ type: "chat", channel, text: "hi" }));
    for (const channel of [...CHAT_CHANNELS, "mush", "graveyard"]) expect(chat(channel)).toEqual({ type: "chat", channel, text: "hi" });
    for (const bad of ["private", "", 1, null, "__proto__"]) expect(chat(bad)).toBeNull();
  });
});

describe("viewFor (hidden information)", () => {
  it("never exposes other players' roles or the RNG state", () => {
    const state = newGame();
    for (const s of seats) {
      const view = viewFor(state, s.id);
      for (const other of view.players) expect(other).not.toHaveProperty("role");
      const json = JSON.stringify(view);
      expect(json).not.toContain('"rng"');
      // Only the viewer's own role appears anywhere in the serialized view.
      expect(json.match(/"role"/g)).toHaveLength(1);
    }
  });

  it("tells Mush which other players are Mush (living or dead), and tells humans all dead Mush and the living alpha Mush count", () => {
    const state = newGame();
    const alphas = state.players.filter((p) => p.role === "mush");
    expect(alphas).toHaveLength(2);
    const humans = state.players.filter((p) => p.role === "human");
    // Convert one human into a living beta Mush, and another into a dead beta Mush.
    convert(state, humans[0]!);
    convert(state, humans[1]!);
    humans[1]!.alive = false;
    // One alpha Mush dies; one stays alive.
    alphas[0]!.alive = false;
    const allMushIds = [alphas[0]!.id, alphas[1]!.id, humans[0]!.id, humans[1]!.id].sort();
    const deadMushIds = [alphas[0]!.id, humans[1]!.id].sort();
    for (const p of state.players) {
      const view = viewFor(state, p.id);
      expect(view.livingAlphaMush).toBe(1);
      const flagged = view.players.filter((o) => o.mush).map((o) => o.id).sort();
      if (p.role === "mush") expect(flagged).toEqual(allMushIds.filter((id) => id !== p.id));
      else expect(flagged).toEqual(deadMushIds);
    }
    // Curing the remaining living alpha Mush drops livingAlphaMush to 0, and if they die later they are not flagged as dead Mush.
    cure(state, alphas[1]!);
    expect(viewFor(state, humans[2]!.id).livingAlphaMush).toBe(0);
    alphas[1]!.alive = false;
    expect(viewFor(state, humans[2]!.id).players.filter((o) => o.mush).map((o) => o.id).sort()).toEqual(deadMushIds);
  });

  it("preserves livingAlphaMush on Body Transfer and hides it during pre-selection or coma", () => {
    const state = newGame();
    const alpha = state.players.find((p) => p.role === "mush" && p.alpha)!;
    const human = state.players.find((p) => p.role === "human")!;
    const observer = state.players.find((p) => p.role === "human" && p.id !== human.id)!;
    expect(viewFor(state, observer.id).livingAlphaMush).toBe(2);
    swapMinds(state, alpha, human);
    expect(viewFor(state, observer.id).livingAlphaMush).toBe(2);
    // If the old body (now human) dies, it is not flagged as dead Mush; if the new body (now alpha Mush) dies, it is.
    alpha.alive = false;
    expect(viewFor(state, observer.id).players.filter((o) => o.mush)).toEqual([]);
    expect(viewFor(state, observer.id).livingAlphaMush).toBe(2);
    human.alive = false;
    expect(viewFor(state, observer.id).players.filter((o) => o.mush).map((o) => o.id)).toEqual([human.id]);
    expect(viewFor(state, observer.id).livingAlphaMush).toBe(1);
    // Comatose viewer sees 0 and no players.
    observer.statusCycles.coma = 2;
    expect(viewFor(state, observer.id).livingAlphaMush).toBe(0);
    // Pre-selection sees 0.
    state.preselection = true;
    delete observer.statusCycles.coma;
    expect(viewFor(state, observer.id).livingAlphaMush).toBe(0);
  });

  it("never exposes anyone's account name, own included: people are known by character", () => {
    let state = newGame();
    const here = player(state, "p1").room;
    for (const p of state.players) p.room = here;
    state = mustApply(state, "p1", move(DEFAULT_CONFIG.rooms[here]![0]!));
    // A chat message stored by an older build still carries the sender's name; it must not go out either.
    state.chat.push({ id: 99, cycle: 1, channel: "global", from: "p2", name: "Player 2", isBot: true, text: "hi" } as GameState["chat"][number]);
    for (const s of seats) {
      const view = viewFor(state, s.id);
      expect(view.you).not.toHaveProperty("name");
      for (const other of view.players) expect(other).not.toHaveProperty("name");
      expect(JSON.stringify(view)).not.toContain("Player ");
    }
    expect(viewFor(state, "p0").log.map((e) => e.params)).toContainEqual(expect.objectContaining({ name: "chun" }));
  });

  describe("ACTOPI", () => {
    // p1 and p2 share a room with p0; p3 and p4 are elsewhere, in different rooms; the rest stay put.
    const spread = (actopi: boolean): GameState => {
      const state = newGame();
      state.bios.actopi = actopi;
      const rooms = Object.keys(DEFAULT_CONFIG.rooms);
      const here = player(state, "p0").room;
      const [a, b] = rooms.filter((r) => r !== here);
      for (const p of state.players) p.room = here;
      player(state, "p3").room = a!;
      player(state, "p4").room = b!;
      return state;
    };

    it("starts off; while on, tells everyone where everyone is", () => {
      expect(newGame().bios.actopi).toBe(false);
      const state = spread(true);
      const view = viewFor(state, "p0");
      expect(view.unidentified).toEqual([]);
      for (const other of view.players) expect(other.room).toBe(player(state, other.id).room);
    });

    it("off: shows room-only dots for people elsewhere, and who is in your own room", () => {
      const state = spread(false);
      const view = viewFor(state, "p0");
      const [a, b] = [player(state, "p3").room, player(state, "p4").room];
      expect(view.unidentified).toEqual([a, b].sort());
      for (const other of view.players) {
        if (other.id === "p3" || other.id === "p4") expect(other).not.toHaveProperty("room");
        else expect(other.room).toBe(player(state, "p0").room);
      }
    });

    it("off: nothing in the view links a far-away person to a room", () => {
      const state = spread(false);
      const json = JSON.stringify(viewFor(state, "p0"));
      const { room: a } = player(state, "p3");
      // Their room is only ever sent as a bare entry of `unidentified`, never next to their id, name or character.
      const entry = JSON.stringify(viewFor(state, "p0").players.find((p) => p.id === "p3"));
      expect(entry).not.toContain(a);
      expect(json).toContain(a);
    });

    it("off: the order of the dots doesn't follow seat order", () => {
      const state = spread(false);
      const [a, b] = [player(state, "p3").room, player(state, "p4").room];
      player(state, "p3").room = b;
      player(state, "p4").room = a;
      expect(viewFor(state, "p0").unidentified).toEqual([a, b].sort());
    });

    it("off: your own room's people stay identified, and you never appear as a dot", () => {
      const state = spread(false);
      const view = viewFor(state, "p3");
      // The six people in the original room, plus p4, all strangers to p3.
      expect(view.unidentified).toEqual([...Array(6).fill(player(state, "p0").room), player(state, "p4").room].sort());
      expect(view.players.filter((p) => p.room !== undefined)).toHaveLength(0);
    });
  });

  it("shows HP and morale only to their owner", () => {
    const state = newGame();
    for (const s of seats) {
      const view = viewFor(state, s.id);
      expect(view.you).toMatchObject({ hp: 14, morale: 7 });
      expect(view).toMatchObject({ maxHp: 14, maxMorale: 14 });
      for (const other of view.players) {
        expect(other).not.toHaveProperty("hp");
        expect(other).not.toHaveProperty("morale");
      }
      // Drugs, fruits and consumables list their own hp/morale effects; `caps` is keyed by stat (your own caps, #267).
      const json = JSON.stringify({ ...view, drugEffects: null, fruitEffects: null, consumeEffects: null, caps: null });
      expect(json.match(/"hp"/g)).toHaveLength(1);
      expect(json.match(/"morale"/g)).toHaveLength(1);
    }
  });

  it("shows every other player's character", () => {
    const view = viewFor(newGame(), "p0");
    for (const other of view.players) {
      expect(other.character).toBe(seats.find((s) => s.id === other.id)!.character);
    }
  });

  it("filters private log entries", () => {
    const state = newGame();
    state.log.push({ id: state.nextLogId++, cycle: 1, key: "secret", visibleTo: ["p1"] });
    expect(viewFor(state, "p1").log.some((e) => e.key === "secret")).toBe(true);
    expect(viewFor(state, "p2").log.some((e) => e.key === "secret")).toBe(false);
  });
});
