import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { attackWithHeldWeapon } from "../src/actions/attack.ts";
import { breakEquipment } from "../src/breakage.ts";
import { roomChannel, sendChat, toggleCheckbox } from "../src/chat.ts";
import { exportChatNow } from "../src/chatExport.ts";
import { chatMatcher, matchesChat, searchableChat, searchChatNow } from "../src/chatSearch.ts";
import { killPlayer } from "../src/death.ts";
import { addDisease } from "../src/diseases.ts";
import { CAMERA_EQUIPMENT, cameraEquipmentId, EQUIPMENT_TYPES } from "../src/equipment.ts";
import { startFire } from "../src/fire.ts";
import { fullViewFor } from "../src/fullView.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { logPrivate, logPublic, logSecret } from "../src/log.ts";
import { mergeLogRead } from "../src/logRead.ts";
import { swapMinds } from "../src/mind.ts";
import { normalizePlayer } from "../src/normalizeState.ts";
import { reportContextScan } from "../src/playerReports.ts";
import { publicSpectatorView } from "../src/publicSpectator.ts";
import { rabiesBite } from "../src/rabiesBite.ts";
import { applyInput } from "../src/replay.ts";
import { replayChatAccess, replayChatPage, replayChatSearch, revealFor, roomViewFor } from "../src/replayView.ts";
import { applyAction, chatPageView, createGame, viewFor } from "../src/rules.ts";
import { CHARACTER_SKILLS, SKILLS, skillStatus } from "../src/skills.ts";
import { spectatorState, spectatorViewFor } from "../src/spectatorView.ts";
import type { Action, GameState, PlayerId, RoomId } from "../src/types.ts";
import { settleWatching, watchedRoom } from "../src/watching.ts";
import { clone, makeSeats, must, mustApply, offered, option, player, testConfig } from "./support.ts";

const HOME = "LABORATORY";
const AWAY = "REFECTORY";
const THIRD = "COMMAND_CENTER";

const addCamera = (s: GameState, room: RoomId): void => void (s.equipment[room] ??= []).push({ id: cameraEquipmentId(room), type: CAMERA_EQUIPMENT });
const cameraIn = (s: GameState, room: RoomId) => s.equipment[room]!.find((e) => e.type === CAMERA_EQUIPMENT)!;

/** p0 is the Watchman and p1 is with them at HOME; p2 and p3 are at AWAY. Cameras at HOME and AWAY. All human but p3. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig({ startInventory: [ITRACKIE_ITEM] }), 3, { p3: "mush" });
  s.players.forEach((p, i) => (p.room = i < 2 ? HOME : AWAY));
  player(s, "p0").skills = ["watchman"];
  addCamera(s, HOME);
  addCamera(s, AWAY);
  return s;
}

const WATCH: Action = { type: "watch", room: AWAY };
const STOP: Action = { type: "stop_watching" };
const act = (s: GameState, by: PlayerId, action: Action): GameState => must(applyInput(s, { type: "action", by, action, at: 1000 }));
const watching = (s = ship()): GameState => act(s, "p0", WATCH);
const say = (s: GameState, by: PlayerId, room: RoomId, text: string): GameState => must(applyInput(s, { type: "chat", by, channel: roomChannel(room), text }));
const logKeys = (s: GameState, id: PlayerId): string[] => viewFor(s, id).log.map((e) => e.key);
const settled = (s: GameState): RoomId | undefined => watchedRoom(settleWatching(s), player(settleWatching(s), "p0"));

describe("the Watchman skill", () => {
  it("works, and is on no character's list", () => {
    expect(SKILLS).toContain("watchman");
    expect(skillStatus("watchman")).toBe("full");
    expect(Object.values(CHARACTER_SKILLS).flat()).not.toContain("watchman");
  });
});

describe("Watch", () => {
  it("lists every other room with a camera, free, instant and private", () => {
    const s = ship();
    addCamera(s, THIRD);
    expect(offered(s, "p0").filter((a) => a.type === "watch").map((a) => a.type === "watch" && a.room).sort()).toEqual([THIRD, AWAY].sort());
    expect(option(s, "p0", WATCH)!.cost).toEqual({ ap: 0, mp: 0 });
    expect([ACTIONS.watch.timed, ACTIONS.watch.visibility, ACTIONS.watch.recorded]).toEqual([false, "private", false]);
    expect([ACTIONS.stop_watching.timed, ACTIONS.stop_watching.visibility, ACTIONS.stop_watching.recorded]).toEqual([false, "private", false]);
  });

  it("is hidden without the skill or an installed camera here; a carried one doesn't count", () => {
    const s = ship();
    player(s, "p0").skills = [];
    expect(option(s, "p0", { type: "watch" })).toBeUndefined();
    const none = ship();
    none.equipment[HOME] = none.equipment[HOME]!.filter((e) => e.type !== CAMERA_EQUIPMENT);
    none.items.push({ id: "cam", type: "camera", at: { kind: "player", id: "p0" } });
    expect(option(none, "p0", { type: "watch" })).toBeUndefined();
    expect(applyAction(none, "p0", WATCH).ok).toBe(false);
  });

  it("shows disabled with a broken camera here, a broken one there, or none anywhere else", () => {
    const here = ship();
    cameraIn(here, HOME).broken = true;
    expect(option(here, "p0", WATCH)!.lacks).toEqual(["broken"]);
    const there = ship();
    cameraIn(there, AWAY).broken = true;
    expect(option(there, "p0", WATCH)!.lacks).toEqual(["cameraBroken"]);
    const none = ship();
    none.equipment[AWAY] = none.equipment[AWAY]!.filter((e) => e.type !== CAMERA_EQUIPMENT);
    expect(option(none, "p0", { type: "watch" })!.lacks).toEqual(["noOtherCamera"]);
    for (const s of [here, there, none]) expect(applyAction(s, "p0", WATCH).ok).toBe(false);
  });

  it("refuses your own room, a room with no camera, and names that are no room", () => {
    for (const room of [HOME, THIRD, "constructor", "__proto__", "nowhere"]) expect(applyAction(ship(), "p0", { type: "watch", room }).ok).toBe(false);
  });

  it("switches rooms while watching, and stops", () => {
    const s = watching();
    addCamera(s, THIRD);
    expect(option(s, "p0", WATCH)).toBeUndefined();
    const other = act(s, "p0", { type: "watch", room: THIRD });
    expect(viewFor(other, "p0").watching?.room).toBe(THIRD);
    expect(viewFor(other, "p0").readChannels).not.toContain(roomChannel(AWAY));
    expect(viewFor(act(other, "p0", STOP), "p0").watching).toBeNull();
    expect(offered(ship(), "p0")).not.toContainEqual(STOP);
  });
});

describe("acting while watching", () => {
  const seenBy = (s: GameState) => viewFor(s, "p0").watching?.room;

  it("offers everything as usual, and any timed action ends it as soon as it is queued", () => {
    const s = watching();
    const types = (st: GameState) => new Set(offered(st, "p0").map((a) => a.type).filter((t) => t !== "watch" && t !== "stop_watching"));
    expect(types(s)).toEqual(types(ship()));
    for (const action of [{ type: "search" }, { type: "guard" }, { type: "punch", target: "p1" }] as Action[]) {
      const after = act(s, "p0", action);
      expect(player(after, "p0").current?.action, action.type).toEqual(action);
      expect(seenBy(after), action.type).toBeUndefined();
    }
  });

  it("isn't ended by a refused action", () => {
    const s = watching();
    expect(applyInput(s, { type: "action", by: "p0", action: { type: "punch", target: "p2" }, at: 1000 }).ok).toBe(false);
    expect(seenBy(s)).toBe(AWAY);
  });

  it("is ended by going to a terminal, and by using one", () => {
    const s = clone(watching());
    const terminal = s.equipment[HOME]!.find((e) => EQUIPMENT_TYPES[e.type]?.terminal)!;
    expect(seenBy(act(s, "p0", { type: "access", equipment: terminal.id }))).toBeUndefined();
    expect(Object.values(ACTIONS).filter((a) => a.terminal && !a.endsWatching)).toEqual([]);
  });

  it("goes on through picking a skill, chat, and the other instant actions", () => {
    const s = clone(watching());
    const pick = offered(s, "p0").find((a) => a.type === "pick_skill")!;
    expect(seenBy(act(s, "p0", pick))).toBe(AWAY);
    expect(seenBy(say(s, "p0", HOME, "hello"))).toBe(AWAY);
    for (const type of ["ready", "watch", "claim_slot", "withdraw_slot", "mark_done", "cancel_plan"] as const) expect(ACTIONS[type].endsWatching, type).toBe(false);
  });
});

describe("what ends it", () => {
  it("ends when they leave the room, however it happens, even for another room with a camera", () => {
    const s = watching();
    addCamera(s, THIRD);
    player(s, "p0").room = THIRD;
    expect(settled(s)).toBeUndefined();
    // Once settled, going back doesn't resume it.
    const back = clone(settleWatching(s));
    player(back, "p0").room = HOME;
    expect(viewFor(back, "p0").watching).toBeNull();
  });

  it("ends when either camera breaks or goes, and when the skill does", () => {
    for (const room of [HOME, AWAY]) {
      const broken = clone(watching());
      breakEquipment(broken, cameraIn(broken, room));
      expect(settled(broken)).toBeUndefined();
      const gone = clone(watching());
      gone.equipment[room] = gone.equipment[room]!.filter((e) => e.type !== CAMERA_EQUIPMENT);
      expect(settled(gone)).toBeUndefined();
    }
    const unskilled = clone(watching());
    player(unskilled, "p0").skills = [];
    expect(settled(unskilled)).toBeUndefined();
  });

  it("ends at the end of the input that uninstalls the camera", () => {
    let s = watching();
    player(s, "p2").skills = ["paranoid"];
    s = act(s, "p2", { type: "uninstall", equipment: cameraEquipmentId(AWAY) } as Action);
    s = must(applyInput(s, { type: "tick", at: 60_000 }));
    expect(s.equipment[AWAY]!.some((e) => e.type === CAMERA_EQUIPMENT)).toBe(false);
    expect(player(s, "p0").watching).toBeUndefined();
  });

  it("ends by death, a fire starting in their room, and being attacked, hit or miss; not by a fire elsewhere", () => {
    const dead = clone(watching());
    killPlayer(dead, player(dead, "p0"), "injury");
    expect(player(dead, "p0").watching).toBeUndefined();
    const far = clone(watching());
    startFire(far, AWAY);
    expect(viewFor(far, "p0").watching).toMatchObject({ room: AWAY, roomOnFire: true });
    startFire(far, HOME);
    expect(viewFor(far, "p0").watching).toBeNull();
    const seen = new Set<boolean>();
    for (let rng = 1; rng < 40; rng++) {
      const s = clone(watching());
      s.rng = rng * 7919;
      const hit = mustApply(s, "p1", { type: "punch", target: "p0" });
      expect(player(hit, "p0").watching).toBeUndefined();
      seen.add(player(hit, "p0").hp < player(s, "p0").hp);
    }
    expect([...seen].sort()).toEqual([false, true]);
  });

  it("ends by a Space Rabies carrier's weapon and bite, hit or miss; only the weapon drags them out of bed", () => {
    const outcomes = { weapon: new Set<boolean>(), bite: new Set<boolean>() };
    for (let rng = 1; rng < 80; rng++) {
      for (const by of ["weapon", "bite"] as const) {
        const s = clone(watching());
        s.rng = rng * 7919;
        s.items.push({ id: "k", type: "knife", at: { kind: "player", id: "p1" } });
        const victim = player(s, "p0");
        victim.modifiers.push("lying_down");
        victim.lyingIn = "bed";
        const { hp } = victim;
        const lines = s.log.length;
        if (by === "weapon") attackWithHeldWeapon(s, player(s, "p1"));
        else rabiesBite(s, player(s, "p1"));
        if (s.log.length === lines) continue; // half the time there is no bite
        expect(victim.watching, by).toBeUndefined();
        expect(victim.lyingIn, by).toBe(by === "weapon" ? undefined : "bed");
        outcomes[by].add(victim.hp < hp);
      }
    }
    for (const seen of Object.values(outcomes)) expect([...seen].sort()).toEqual([false, true]);
  });

  it("ends for both bodies of a Transfer", () => {
    const s = clone(watching());
    swapMinds(s, player(s, "p0"), player(s, "p3"));
    expect([player(s, "p0").watching, player(s, "p3").watching]).toEqual([undefined, undefined]);
  });

  it("takes the room and its chat away at once", () => {
    let s = say(watching(), "p2", AWAY, "secret plan");
    logPublic(s, AWAY, "test");
    expect(viewFor(s, "p0").chat.some((m) => m.text === "secret plan")).toBe(true);
    s = act(s, "p0", STOP);
    const after = viewFor(s, "p0");
    expect(after.chat.some((m) => m.text === "secret plan")).toBe(false);
    expect(after.log.some((e) => e.room === AWAY)).toBe(false);
    expect(chatPageView(s, "p0", roomChannel(AWAY), 0)).toBeNull();
    expect(sendChat(s, "p0", roomChannel(AWAY), "still here?")).toEqual({ ok: false, error: "cant_post" });
  });
});

describe("what a Watchman sees", () => {
  it("shows the watched room's people, contents and log, and their own room's as before", () => {
    const s = clone(watching());
    s.items.push({ id: "w1", type: "wrench", at: { kind: "room", id: AWAY } });
    player(s, "p2").statuses.push("dirty");
    logPublic(s, AWAY, "awayLine");
    logPublic(s, HOME, "homeLine");
    const v = viewFor(s, "p0");
    expect(v.you.room).toBe(HOME);
    expect(v.watching?.roomItems.map((i) => i.id)).toContain("w1");
    expect(v.watching?.roomEquipment.map((e) => e.id)).toEqual(s.equipment[AWAY]!.map((e) => e.id));
    expect(v.players.find((p) => p.id === "p2")).toMatchObject({ room: AWAY, statuses: viewFor(s, "p3").players.find((p) => p.id === "p2")!.statuses });
    expect(v.players.find((p) => p.id === "p1")?.room).toBe(HOME);
    expect(logKeys(s, "p0")).toEqual(expect.arrayContaining(["awayLine", "homeLine"]));
    expect(v.log.every((e) => e.room === undefined || e.room === HOME || e.room === AWAY || e.visibleTo !== "all")).toBe(true);
  });

  it("sees move directions and 16 cycles there and at home as a Tracker", () => {
    const s = clone(watching());
    for (const room of [HOME, AWAY]) logPublic(s, room, "left", { name: player(s, "p1").character, room: THIRD });
    const seen = (room: RoomId) => viewFor(s, "p0").log.find((e) => e.room === room && e.key === "left")?.params?.room;
    expect([seen(HOME), seen(AWAY)]).toEqual([THIRD, THIRD]);
    s.cycle += s.config.logWindow.tracker - 1;
    expect([seen(HOME), seen(AWAY)]).toEqual([THIRD, THIRD]);
    s.cycle += 1;
    expect([seen(HOME), seen(AWAY)]).toEqual([undefined, undefined]);
  });

  it("sees no private or unrevealed line, private status, hidden item or role there, nor anything of an unwatched room", () => {
    const s = clone(watching());
    player(s, "p1").room = THIRD;
    addCamera(s, THIRD);
    logPrivate(s, "p2", "privateLine");
    logPublic(s, THIRD, "thirdLine");
    // Sabotaging the camera itself isn't caught by it: with nobody else there, only the actor sees it.
    player(s, "p2").room = THIRD;
    logSecret(s, "p3", "sabotageLine", { equipment: CAMERA_EQUIPMENT });
    player(s, "p3").statuses.push("made_up_private_status");
    s.items.push({ id: "hid", type: "wrench", at: { kind: "room", id: AWAY }, hiddenBy: "p3" });
    s.items.push({ id: "third", type: "wrench", at: { kind: "room", id: THIRD } });
    const v = viewFor(s, "p0");
    for (const key of ["privateLine", "sabotageLine", "thirdLine"]) expect(logKeys(s, "p0")).not.toContain(key);
    const p3 = v.players.find((p) => p.id === "p3")!;
    expect(p3.statuses).not.toContain("made_up_private_status");
    expect(p3.mush).toBeUndefined();
    expect(p3.mushSkills).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain('"hid"');
    expect(JSON.stringify(v)).not.toContain('"third"');
    expect(v.readChannels).not.toContain(roomChannel(THIRD));
  });

  it("places people there by sight: an iTrackie left there with its owner gone is a wrong marker", () => {
    const s = clone(watching());
    s.items.find((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p1")!.at = { kind: "room", id: AWAY };
    const v = viewFor(s, "p0");
    expect(v.players.find((p) => p.id === "p1")?.room).toBe(HOME);
    expect(v.invalidMarkers.map((m) => m.room)).toEqual([AWAY]);
    expect(v.unidentified).toEqual([]);
  });

  it("sees nothing there in a coma", () => {
    const s = clone(watching());
    player(s, "p0").statusCycles.coma = 3;
    player(s, "p0").statuses.push("coma");
    expect(viewFor(s, "p0").watching).toBeNull();
    expect(viewFor(s, "p0").readChannels).toEqual([]);
  });

  it("counts new lines there, and lets them be marked read only while watched", () => {
    const s = clone(watching());
    const before = viewFor(s, "p0").logSeen;
    logPublic(s, AWAY, "test");
    // Apart from their own count, which so never drops when the watching ends.
    expect(viewFor(s, "p0")).toMatchObject({ logSeen: before, watching: { logSeen: 1 } });
    logPublic(s, HOME, "test");
    expect(viewFor(s, "p0")).toMatchObject({ logSeen: before + 1, watching: { logSeen: 1 } });
    const scope = `r:${AWAY}` as const;
    const none = { body: "p0", read: {} };
    expect(mergeLogRead(s, player(s, "p0"), none, { [scope]: 1 }).raised).toEqual({ [scope]: 1 });
    const over = act(s, "p0", STOP);
    expect(mergeLogRead(over, player(over, "p0"), none, { [scope]: 1 }).raised).toEqual({});
  });
});

// Owner, 2026-12-26: the Tracker's sight also holds where the Watchman stands, watching or not.
describe("a Watchman in a room with a camera", () => {
  /** p1 left HOME for THIRD, took off in a ship, and stands at the door they came in by; p0 isn't watching anything. */
  function home(): GameState {
    const s = ship();
    const name = player(s, "p1").character;
    logPublic(s, HOME, "left", { name, room: THIRD });
    logPublic(s, HOME, "patrolTakeoff", { name, room: "made_up_ship" });
    player(s, "p1").spot = { kind: "door", door: THIRD };
    return s;
  }
  /** What p0 learns of p1's moves: the log lines' rooms, the door they stand at, and the log window. */
  const sight = (s: GameState) => {
    const v = viewFor(s, "p0");
    return {
      moves: v.log.filter((e) => e.room === HOME && /^(left|patrolTakeoff)/.test(e.key)).map((e) => [e.key, e.params?.room]),
      spot: v.players.find((p) => p.id === "p1")?.spot,
      window: v.logWindows.room,
    };
  };
  const plain = (s: GameState) => ({ moves: [["leftRoom", undefined], ["patrolTakeoffShip", undefined]], spot: undefined, window: s.config.logWindow.cycles });

  it("sees moves, ships, door spots and 16 cycles as a Tracker", () => {
    const s = home();
    expect(sight(s)).toEqual({ moves: [["left", THIRD], ["patrolTakeoff", "made_up_ship"]], spot: { kind: "door", door: THIRD }, window: s.config.logWindow.tracker });
    s.cycle += s.config.logWindow.tracker - 1;
    expect(sight(s).moves).toHaveLength(2);
    s.cycle += 1;
    expect(sight(s).moves).toEqual([]);
  });

  it("sees none of it with the camera broken or missing, or without the skill", () => {
    const broken = home();
    cameraIn(broken, HOME).broken = true;
    const none = home();
    none.equipment[HOME] = none.equipment[HOME]!.filter((e) => e.type !== CAMERA_EQUIPMENT);
    const unskilled = home();
    player(unskilled, "p0").skills = [];
    for (const s of [broken, none, unskilled]) expect(sight(s)).toEqual(plain(s));
  });

  it("keeps a private line from another room undirected", () => {
    const s = home();
    logPrivate(s, "p0", "left", { name: player(s, "p0").character, room: THIRD });
    s.log.at(-1)!.room = AWAY;
    expect(viewFor(s, "p0").log.at(-1)).toMatchObject({ key: "leftRoom", room: AWAY });
    expect(viewFor(s, "p0").log.at(-1)?.params?.room).toBeUndefined();
  });

  it("ends with their death, whatever becomes of the camera", () => {
    const s = home();
    player(s, "p0").alive = false;
    player(s, "p0").deathCutoff = { room: HOME, log: s.nextLogId, chat: 0 };
    const before = viewFor(s, "p0");
    expect(sight(s)).toEqual(plain(s));
    cameraIn(s, HOME).broken = true;
    expect(viewFor(s, "p0").log).toEqual(before.log);
  });
});

describe("posting through the camera", () => {
  const posted = () => say(watching(), "p0", AWAY, "- [ ] I see you");

  it("keeps the sender in the state and shows the camera to everyone, the sender included", () => {
    const s = posted();
    expect(s.chat.at(-1)).toMatchObject({ from: "p0", viaCamera: true });
    for (const id of ["p0", "p2", "p3"]) {
      const m = viewFor(s, id).chat.find((c) => c.text.includes("I see you"))!;
      expect(m).toMatchObject({ from: null, viaCamera: true, isBot: false });
      expect(JSON.stringify([m, chatPageView(s, id, roomChannel(AWAY), 0), exportChatNow(s, id, roomChannel(AWAY), () => undefined)])).not.toContain('"p0"');
    }
    expect(viewFor(s, "p1").chat.some((c) => c.text.includes("I see you"))).toBe(false);
    expect(say(watching(), "p0", HOME, "hello").chat.at(-1)?.viaCamera).toBeUndefined();
  });

  it("keeps the letters Missing Teeth drops, which would tell whose message it is", () => {
    const s = clone(watching());
    addDisease(s, player(s, "p0"), "missing_teeth_injury");
    expect(say(s, "p0", AWAY, "It is still lit").chat.at(-1)?.text).toBe("It is still lit");
    expect(say(s, "p0", HOME, "It is still lit").chat.at(-1)?.text).not.toBe("It is still lit");
  });

  it("can't be unmasked by searching for an author, nor by its checkbox", () => {
    const s = posted();
    for (const id of ["p0", "p2"]) {
      expect(searchChatNow(s, id, { query: "", author: "p0" }, () => undefined).hits).toEqual([]);
      expect(searchChatNow(s, id, { query: "see you" }, () => undefined).hits).toMatchObject([{ from: null, viaCamera: true }]);
    }
    const seq = s.chat.at(-1)!.seq;
    expect(toggleCheckbox(s, "p0", roomChannel(AWAY), seq, 0)).toEqual(toggleCheckbox(s, "p2", roomChannel(AWAY), seq, 0));
  });

  it("is in the all-seeing replay that follows its sender, whose view shows the watched room", () => {
    const s = posted();
    const { view } = revealFor(fullViewFor(s, null), "p0");
    expect(view.watching?.room).toBe(AWAY);
    expect(view.readChannels).toEqual(expect.arrayContaining([roomChannel(HOME), roomChannel(AWAY)]));
    expect(view.chatCounts[roomChannel(AWAY)]).toBe(1);
  });

  it("is reported with its sender and that it went through a camera", () => {
    const s = posted();
    const step = reportContextScan(s, player(s, "p2"), roomChannel(AWAY), s.chat.at(-1)!.seq).next();
    expect(step.done && step.value?.context.find((m) => m.cited)).toMatchObject({ from: "p0", viaCamera: true });
  });

  it("is masked in every replay but the all-seeing one", () => {
    const s = posted();
    const full = fullViewFor(s, null);
    const mine = (chat: { text: string; from: PlayerId | null }[]) => chat.filter((m) => m.text.includes("I see you")).map((m) => m.from);
    expect(mine(roomViewFor(full, AWAY, false).view.chat)).toEqual([null]);
    expect(mine(publicSpectatorView(full, AWAY)!.chat)).toEqual([null]);
    expect(mine(roomViewFor(full, AWAY, true).view.chat)).toEqual(["p0"]);
    expect(mine(revealFor(full, "p2").view.chat)).toEqual(["p0"]);
    const folded = searchableChat(s.chat);
    for (const [allSeeing, from] of [[true, "p0"], [false, null]] as const) {
      const access = replayChatAccess(full, "p2", allSeeing);
      expect(mine(replayChatPage(full, s.chat, roomChannel(AWAY), 0, access))).toEqual([from]);
      expect(replayChatSearch(full, folded, { query: "", author: "p0" }, access).hits).toHaveLength(allSeeing ? 1 : 0);
    }
    expect(matchesChat(s.chat.at(-1)!, chatMatcher({ query: "", author: "p0" })!)).toBe(false);
  });
});

describe("nobody else can tell", () => {
  it("changes nothing in any other seat's view: starting, watching, new lines there, and stopping", () => {
    const plain = ship();
    const others = ["p1", "p2", "p3"];
    // `now` is the rules' clock, never sent.
    const views = (s: GameState) => others.map((id) => viewFor(s, id));
    const on = watching(plain);
    expect(views(on)).toEqual(views(plain));
    expect(on.log).toEqual(plain.log);
    const [withLine, plainLine] = [clone(on), clone(plain)];
    for (const s of [withLine, plainLine]) logPublic(s, AWAY, "test");
    expect(views(withLine)).toEqual(views(plainLine));
    expect(views(act(on, "p0", STOP))).toEqual(views(plain));
  });

  it("hides it from a dead Mush teammate watching them, chat and line count included", () => {
    const base = ship();
    player(base, "p0").role = "mush";
    const on = clone(watching(base));
    const off = clone(base);
    for (const s of [on, off]) {
      const dead = player(s, "p3");
      dead.alive = false;
      dead.deathCutoff = { room: THIRD, log: 0, chat: 0 };
      logPublic(s, AWAY, "test");
    }
    const talked = say(on, "p2", AWAY, "overheard");
    expect(viewFor(talked, "p0").chat.some((m) => m.text === "overheard")).toBe(true);
    const view = spectatorViewFor(talked, "p0", "p3", "teammate")!;
    expect(view).toEqual(spectatorViewFor(say(off, "p2", AWAY, "overheard"), "p0", "p3", "teammate"));
    expect(view.watching).toBeNull();
    expect(chatPageView(spectatorState(talked, "p0"), "p0", roomChannel(AWAY), 0)).toBeNull();
  });

  it("doesn't tell a dead Mush teammate that an `@everyone` went through the camera", () => {
    const s = clone(watching());
    player(s, "p0").role = "mush";
    const dead = player(s, "p3");
    dead.alive = false;
    dead.deathCutoff = { room: THIRD, log: 0, chat: 0 };
    const posted = say(s, "p0", AWAY, "@everyone come here");
    expect(viewFor(posted, "p0").you.everyoneCycle).toBe(posted.cycle);
    expect(spectatorViewFor(posted, "p0", "p3", "teammate")).toEqual(spectatorViewFor(s, "p0", "p3", "teammate"));
  });

  it("never sends the stored field, even to its owner", () => {
    expect(viewFor(watching(), "p0").you).not.toHaveProperty("watching");
  });
});

describe("storage and replays", () => {
  it("survives a load", () => {
    const s = watching();
    const stored = clone(s).players[0]!;
    expect(normalizePlayer(stored, "drop" as never, { config: s.config } as never, s.cycle).watching).toEqual({ from: HOME, room: AWAY, seen: 0 });
  });

  it("replays to the same state", () => {
    const run = () => {
      let s = say(watching(), "p0", AWAY, "hello");
      s = act(s, "p0", { type: "search" });
      s = must(applyInput(s, { type: "tick", at: 60_000 }));
      s = must(applyInput(s, { type: "action", by: "p0", action: WATCH, at: 70_000 }));
      return must(applyInput(s, { type: "cycle", at: 100_000 }));
    };
    expect(run()).toEqual(run());
    expect(viewFor(run(), "p0").watching?.room).toBe(AWAY);
  });
});
