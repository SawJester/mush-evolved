import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { createChannel, sendChat } from "../src/chat.ts";
import { exportChatNow } from "../src/chatExport.ts";
import { searchChatNow } from "../src/chatSearch.ts";
import { killPlayer } from "../src/death.ts";
import { addDisease } from "../src/diseases.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { applyAction, chatPageView, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { makeSeats, must, mustApply, nextDay, noCharacterModifiers, offered, option, player, testConfig } from "./support.ts";

const TERMINAL = "COMMAND_CENTER:COM_CENTER";
const base = noCharacterModifiers(testConfig());

/** p0 is a Mush with Radio Piracy at the Com center; p1 (the target), p2 and p3 are humans elsewhere. */
function ship(): GameState {
  const s = createGame(makeSeats(4), base, 7);
  for (const p of s.players) p.room = "LABORATORY";
  player(s, "p0").room = "COMMAND_CENTER";
  player(s, "p0").role = "mush";
  player(s, "p0").mushSkills = ["radio_piracy"];
  for (const id of ["p1", "p2", "p3"]) player(s, id).role = "human";
  s.items = s.items.filter((i) => i.type !== ITRACKIE_ITEM);
  for (const p of s.players) s.items.push({ id: `it-${p.id}`, type: ITRACKIE_ITEM, at: { kind: "player", id: p.id }, owner: p.id });
  return s;
}

const hackAction = (target: PlayerId): Action => ({ type: "radio_piracy", equipment: TERMINAL, target });
const hack = (s: GameState, target: PlayerId = "p1"): GameState => mustApply(s, "p0", hackAction(target));
const itrackie = (s: GameState, id: PlayerId): string => s.items.find((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === id)!.id;
const reset = (s: GameState, id: PlayerId = "p1"): GameState => mustApply(s, id, { type: "factory_reset", item: itrackie(s, id) });
const chat = (s: GameState, by: PlayerId, channel: string, text: string): GameState => must(sendChat(s, by, channel as never, text));
const spoof = (s: GameState, channel: string, text: string, as: PlayerId = "p1") => applyInput(s, { type: "chat", by: "p0", channel: channel as never, text, as });
const texts = (s: GameState, id: PlayerId, channel: string): string[] =>
  viewFor(s, id)
    .chat.filter((m) => m.channel === channel && m.from !== null)
    .map((m) => m.text);
/** p1 opens a private channel with p2 and posts in it; returns the state and the channel id. */
function privateChannel(s: GameState): { s: GameState; channel: string } {
  const opened = must(createChannel(s, "p1", "secret", ["p2"]));
  const channel = opened.channels.at(-1)!.id;
  return { s: chat(opened, "p1", channel, "before"), channel };
}

describe("radio piracy", () => {
  it("costs 3 AP, factory reset 1 AP; both private, and the hack never rings myco alarms", () => {
    expect([base.radioPiracy.cost.ap, base.factoryReset.cost.ap]).toEqual([3, 1]);
    expect(option(ship(), "p0", hackAction("p1"))!.cost).toEqual({ ap: base.radioPiracy.cost.ap, mp: 0 });
    expect(option(ship(), "p1", { type: "factory_reset" })!.cost).toEqual({ ap: base.factoryReset.cost.ap, mp: 0 });
    expect(ACTIONS.radio_piracy.visibility).toBe("private");
    expect(ACTIONS.factory_reset.visibility).toBe("private");
    expect(ACTIONS.radio_piracy.tags).not.toContain("spore");
    expect(player(hack(ship()), "p0").ap).toBe(player(ship(), "p0").ap - base.radioPiracy.cost.ap);
  });

  it("targets any other living player anywhere, Mush included; only a Mush with the skill at the Com center; once a day", () => {
    const s = ship();
    player(s, "p2").role = "mush";
    const targets = offered(s, "p0")
      .filter((a) => a.type === "radio_piracy")
      .map((a) => (a as { target: string }).target);
    expect(targets.sort()).toEqual(["p1", "p2", "p3"]);
    expect(applyAction(s, "p0", hackAction("p0")).ok).toBe(false);
    // Not a human, not without the skill, not away from the terminal; a refusal changes nothing.
    player(s, "p3").room = "COMMAND_CENTER";
    player(s, "p3").mushSkills = ["radio_piracy"];
    expect(applyAction(s, "p3", hackAction("p1")).ok).toBe(false);
    const away = ship();
    player(away, "p0").room = "LABORATORY";
    expect(applyAction(away, "p0", hackAction("p1"))).toMatchObject({ ok: false });
    const noSkill = ship();
    player(noSkill, "p0").mushSkills = [];
    expect(option(noSkill, "p0", hackAction("p1"))).toBeUndefined();
    // Once a day per hacker, back the next day.
    const once = hack(ship());
    expect(applyAction(once, "p0", hackAction("p2")).ok).toBe(false);
    expect(option(once, "p0", hackAction("p2"))).toBeUndefined();
    const tomorrow = nextDay(once);
    expect(option(tomorrow, "p0", hackAction("p2"))).toBeDefined();
  });

  it("gives the hacker a private line and tells nobody else; the target's view doesn't change", () => {
    const before = ship();
    const s = hack(before);
    expect(s.log.at(-1)).toMatchObject({ key: "radioHacked", visibleTo: ["p0"] });
    for (const id of ["p1", "p2", "p3"]) expect(JSON.stringify(viewFor(s, id))).not.toContain("radio");
    expect(viewFor(s, "p0").radioHack).toEqual({ target: "p1", channels: viewFor(s, "p1").chatChannels.filter((c) => !c.startsWith("room-")) });
    expect(JSON.stringify(viewFor(s, "p0"))).not.toContain("chatSeq");
  });

  it("reads the target's private channels from the hack on, never earlier history", () => {
    const { s: open, channel } = privateChannel(ship());
    expect(viewFor(open, "p0").readChannels).not.toContain(channel);
    const s = chat(hack(open), "p2", channel, "after");
    const v = viewFor(s, "p0");
    expect(v.readChannels).toContain(channel);
    expect(texts(s, "p0", channel)).toEqual(["after"]);
    expect(v.privateChannels.find((c) => c.id === channel)).toMatchObject({ name: "secret", tapped: true });
    // Earlier messages (p2's join line, then one) are unheard (never unread) and their page is refused if it is older.
    expect(v.chatUnheard?.[channel as never]).toEqual([[0, 2]]);
    expect(chatPageView(s, "p0", channel as never, 0)!.map((m) => m.text)).toEqual(["after"]);
    // Plans stay the members'; the members see no `tapped` mark.
    expect(viewFor(s, "p1").privateChannels.find((c) => c.id === channel)!.tapped).toBeUndefined();
    // A channel the target joins later reads from the hack on too.
    const later = must(createChannel(s, "p2", "", ["p1"]));
    const second = later.channels.at(-1)!.id;
    expect(texts(chat(later, "p2", second, "hi"), "p0", second)).toEqual(["hi"]);
  });

  it("lets a search find the target's private channel only from the hack on (#617)", () => {
    const { s: open, channel } = privateChannel(ship());
    const s = chat(hack(open), "p2", channel, "after");
    const found = searchChatNow(s, "p0", { query: "after" }, () => undefined).hits.map((m) => m.text);
    expect(found).toEqual(["after"]);
    expect(searchChatNow(s, "p0", { query: "before" }, () => undefined).hits).toEqual([]);
    expect(searchChatNow(reset(s), "p0", { query: "after" }, () => undefined).hits).toEqual([]);
  });

  it("exports the target's private channel only from the hack on (#701)", () => {
    const { s: open, channel } = privateChannel(ship());
    const s = chat(hack(open), "p2", channel, "after");
    const lines = exportChatNow(s, "p0", channel as never, () => undefined)!;
    expect(lines.map((m) => m.text)).toEqual(["after"]);
    expect(lines[0]!.seq).toBe(2);
    // Hack ended: the same refusal as any channel you can't read.
    expect(exportChatNow(reset(s), "p0", channel as never, () => undefined)).toBeNull();
  });

  it("posts as the target where they can post; everyone but the target sees it, and it is never unread for them", () => {
    const { s: open, channel } = privateChannel(hack(ship()));
    for (const c of ["global", channel]) {
      const r = spoof(open, c, "trust me");
      expect(r.ok).toBe(true);
      const s = (r as { state: GameState }).state;
      const last = s.chat.at(-1)!;
      expect(last).toMatchObject({ from: "p1", isBot: player(s, "p1").isBot, text: "trust me" });
      expect(texts(s, "p0", c)).toContain("trust me");
      expect(texts(s, "p2", c)).toContain("trust me");
      expect(texts(s, "p1", c)).not.toContain("trust me");
      expect(chatPageView(s, "p1", c as never, 0)!.some((m) => m.text === "trust me")).toBe(false);
      expect(viewFor(s, "p1").chatUnheard?.[c as never]).toEqual([[last.seq, last.seq + 1]]);
    }
    // Not in the Mush channel, not where the target can't post, not as anyone else.
    expect(spoof(open, "mush", "x").ok).toBe(false);
    expect(spoof(open, "global", "x", "p2").ok).toBe(false);
    const p3channel = must(createChannel(open, "p3", "", ["p2"]));
    expect(spoof(p3channel, p3channel.channels.at(-1)!.id, "x").ok).toBe(false);
  });

  it("writes the spoof as the target would: their Torn Tongue refuses it, their Missing Teeth drop letters", () => {
    const mute = hack(ship());
    addDisease(mute, player(mute, "p1"), "torn_tongue_injury");
    expect(spoof(mute, "global", "hello")).toMatchObject({ ok: false, error: "cant_speak" });
    const teeth = hack(ship());
    addDisease(teeth, player(teeth, "p1"), "missing_teeth_injury");
    const spoofed = spoof(teeth, "global", "Fast Delivery");
    expect(spoofed.ok && spoofed.state.chat.at(-1)!.text).toBe("a eiery");
    // The hacker's own injuries don't matter.
    const hackerMute = hack(ship());
    addDisease(hackerMute, player(hackerMute, "p0"), "torn_tongue_injury");
    expect(spoof(hackerMute, "global", "hello").ok).toBe(true);
  });

  it("goes quiet without the hacker's own iTrackie, and comes back with it", () => {
    const { s: open, channel } = privateChannel(hack(ship()));
    const bare = structuredClone(open);
    bare.items = bare.items.filter((i) => i.id !== itrackie(open, "p0"));
    expect(viewFor(bare, "p0").radioHack).toBeUndefined();
    expect(viewFor(bare, "p0").readChannels).not.toContain(channel);
    expect(spoof(bare, "global", "x").ok).toBe(false);
    expect(player(bare, "p0").radioHack).toBeDefined();
  });

  it("factory reset ends every hack on the resetter; the same line either way, and the hacker learns it was lost", () => {
    const clean = reset(ship());
    const hacked = reset(hack(ship()));
    const line = (s: GameState) => s.log.filter((e) => e.visibleTo !== "all" && (e.visibleTo as string[]).includes("p1")).at(-1);
    expect(line(clean)).toMatchObject({ key: "factoryReset", visibleTo: ["p1"] });
    expect({ ...line(hacked), id: 0 }).toEqual({ ...line(clean), id: 0 });
    expect(player(hacked, "p0").radioHack).toBeUndefined();
    expect(hacked.log.find((e) => e.key === "radioHackLost")).toMatchObject({ visibleTo: ["p0"], params: { target: player(hacked, "p1").character } });
    expect(clean.log.some((e) => e.key === "radioHackLost")).toBe(false);
    // Someone else's reset leaves the hack alone.
    expect(player(reset(hack(ship()), "p2"), "p0").radioHack).toBeDefined();
  });

  it("ends on the next hack and the hacker's death, never with a line; lasts through the owner's death and the hacker's Transfer", () => {
    const next = hack(nextDay(hack(ship())), "p2");
    expect(player(next, "p0").radioHack!.item).toBe("it-p2");
    const targetDies = hack(ship());
    killPlayer(targetDies, player(targetDies, "p1"), "beaten");
    expect(targetDies.items.find((i) => i.id === "it-p1")!.at).toEqual({ kind: "room", id: "LABORATORY" });
    expect(viewFor(targetDies, "p0").radioHack?.target).toBe("p1");
    const hackerDies = hack(ship());
    killPlayer(hackerDies, player(hackerDies, "p0"), "beaten");
    expect(player(hackerDies, "p0").radioHack).toBeUndefined();
    expect(hackerDies.log.some((e) => e.key === "radioHackLost")).toBe(false);
    // The hacker's Transfer moves it with the mind: here into the hacked owner, so it would act as themselves.
    const transfer = hack(ship());
    player(transfer, "p0").mushSkills.push("transfert");
    player(transfer, "p1").room = player(transfer, "p0").room;
    transfer.contamination.p1 = 1;
    const moved = mustApply(transfer, "p0", { type: "body_transfer", target: "p1" });
    expect(player(moved, "p0").radioHack).toBeUndefined();
    expect(player(moved, "p1").radioHack!.item).toBe("it-p1");
    expect(viewFor(moved, "p1").radioHack).toBeUndefined();
  });

  it("acts as the owner wherever the iTrackie is and whoever carries it, the hacker included (owner, 2026-12-27)", () => {
    const { s: open, channel } = privateChannel(ship());
    const before = hack(open);
    const places: GameState["items"][number]["at"][] = [
      { kind: "room", id: "LABORATORY" },
      { kind: "player", id: "p3" },
      { kind: "player", id: "p0" },
      { kind: "hostile", id: "hostile:1" },
    ];
    for (const at of places) {
      const s = structuredClone(before);
      s.items.find((i) => i.id === "it-p1")!.at = at;
      const later = chat(s, "p2", channel, "after");
      // Even with no iTrackie of their own left, p1's private channels stay readable; never the carrier's.
      expect(viewFor(later, "p0").radioHack).toEqual(viewFor(before, "p0").radioHack);
      expect(texts(later, "p0", channel)).toEqual(["after"]);
      const posted = spoof(later, channel, "it's me");
      expect(posted.ok && posted.state.chat.at(-1)).toMatchObject({ from: "p1", text: "it's me" });
      expect(spoof(later, "global", "x", "p3").ok).toBe(false);
      for (const id of ["p1", "p2", "p3"]) expect(viewFor(later, id).radioHack).toBeUndefined();
    }
    // Moving between carriers never moves the start of what the hacker reads.
    const down = mustApply(chat(before, "p2", channel, "one"), "p1", { type: "drop", item: "it-p1" });
    expect(texts(mustApply(down, "p2", { type: "take", item: "it-p1" }), "p0", channel)).toEqual(["one"]);
  });

  it("stays quiet with only the stolen iTrackie in hand: the hacker needs their own (owner, 2026-12-27)", () => {
    const s = hack(ship());
    s.items = s.items.filter((i) => i.id !== "it-p0");
    expect(viewFor(s, "p0").radioHack).toBeUndefined();
    s.items.find((i) => i.id === "it-p1")!.at = { kind: "player", id: "p0" };
    expect(viewFor(s, "p0").radioHack).toBeUndefined();
  });

  it("never posts to the general astrophysics channel, like the target themselves (#675)", () => {
    expect(spoof(hack(ship()), "astrophysics", "x")).toMatchObject({ ok: false, error: "cant_post" });
  });

  it("posts as a dead owner in global chat and threads only; they never see it (owner, 2026-12-27)", () => {
    const { s, channel } = privateChannel(hack(ship()));
    killPlayer(s, player(s, "p1"), "beaten");
    const channels = viewFor(s, "p0").radioHack!.channels;
    expect(channels).toContain("global");
    for (const c of channels) expect(c === channel || c === "graveyard" || c === "mush" || c.startsWith("room-")).toBe(false);
    expect(spoof(s, channel, "x").ok).toBe(false);
    expect(spoof(s, "graveyard", "x").ok).toBe(false);
    const posted = spoof(s, "global", "still here @everyone");
    if (!posted.ok) throw new Error(posted.error);
    expect(posted.state.chat.at(-1)).toMatchObject({ from: "p1", text: "still here @everyone" });
    expect(texts(posted.state, "p2", "global")).toContain("still here @everyone");
    expect(texts(posted.state, "p1", "global")).not.toContain("still here @everyone");
    // `@everyone` works as if the owner lived, limit included, so it never shows that they are dead.
    for (const id of ["p2", "p3"]) expect(viewFor(posted.state, id).you.mentions).toEqual({ global: [posted.state.chat.at(-1)!.seq] });
    for (const id of ["p0", "p1"]) expect(viewFor(posted.state, id).you.mentions ?? {}).toEqual({});
    expect(spoof(posted.state, "global", "@everyone again")).toEqual({ ok: false, error: "everyone_used" });
  });

  it("goes quiet, without ending, while broken", () => {
    const s = hack(ship());
    s.items.find((i) => i.id === "it-p1")!.broken = true;
    expect(viewFor(s, "p0").radioHack).toBeUndefined();
    expect(spoof(s, "global", "x").ok).toBe(false);
    expect(player(s, "p0").radioHack).toBeDefined();
  });

  it("works the same while its owner is in a coma, so it never tells the hacker of one (owner, 2026-12-27)", () => {
    const { s } = privateChannel(hack(ship()));
    player(s, "p0").room = "REFECTORY"; // out of sight of the owner
    const before = viewFor(s, "p0").radioHack;
    player(s, "p1").statusCycles.coma = 1;
    expect(before).toBeDefined();
    expect(viewFor(s, "p0").radioHack).toEqual(before);
    expect(spoof(s, "global", "x").ok).toBe(true);
  });

  it("hacks the target's own iTrackie wherever it is; one that is gone reads like a broken one (#916)", () => {
    const lying = ship();
    Object.assign(lying.items.find((i) => i.id === "it-p1")!, { at: { kind: "room", id: "LABORATORY" }, broken: true });
    const gone = ship();
    gone.items = gone.items.filter((i) => i.id !== "it-p1");
    expect(offered(gone, "p0").filter((a) => a.type === "radio_piracy")).toEqual(offered(ship(), "p0").filter((a) => a.type === "radio_piracy"));
    const [a, b] = [hack(lying), hack(gone)];
    expect(player(a, "p0").radioHack!.item).toBe("it-p1");
    expect(player(b, "p0").radioHack).toBeUndefined();
    expect(player(b, "p0").radioHackToday).toBe(true);
    expect(b.log.at(-1)).toEqual(a.log.at(-1));
    // Neither says which it was; the actions and the hack read the same (the minimap marker is #802's, hack or no hack).
    const seen = (s: GameState) => [viewFor(s, "p0").radioHack, viewFor(s, "p0").actions, viewFor(s, "p0").readChannels];
    expect(seen(a)).toEqual(seen(b));
    // The old hack is replaced all the same.
    const again = nextDay(hack(ship()));
    again.items = again.items.filter((i) => i.id !== "it-p2");
    expect(player(hack(again, "p2"), "p0").radioHack).toBeUndefined();
  });

  it("an active hack changes nothing in anyone else's view, and never sends the hacker its item (#916)", () => {
    for (const at of [{ kind: "room", id: "LABORATORY" }, { kind: "player", id: "p3" }] as GameState["items"][number]["at"][]) {
      const s = hack(ship());
      s.items.find((i) => i.id === "it-p1")!.at = at;
      player(s, "p0").room = "REFECTORY"; // out of sight of the iTrackie
      const clean = structuredClone(s);
      delete player(clean, "p0").radioHack;
      expect(viewFor(s, "p0").radioHack?.target).toBe("p1"); // active, so the checks below aren't vacuous
      expect(JSON.stringify(viewFor(s, "p0"))).not.toContain('"it-p1"');
      for (const id of ["p1", "p2", "p3"]) expect(viewFor(s, id)).toEqual(viewFor(clean, id));
    }
  });

  it("is over once the iTrackie is destroyed (#916)", () => {
    const s = hack(ship());
    s.items = s.items.filter((i) => i.id !== "it-p1");
    expect(viewFor(s, "p0").radioHack).toBeUndefined();
    expect(spoof(s, "global", "x").ok).toBe(false);
  });

  it("a factory reset is of the one iTrackie chosen (#916)", () => {
    const s = hack(ship());
    s.items.find((i) => i.id === "it-p1")!.at = { kind: "player", id: "p2" };
    const other = mustApply(s, "p2", { type: "factory_reset", item: "it-p2" });
    expect(player(other, "p0").radioHack).toBeDefined();
    const right = mustApply(s, "p2", { type: "factory_reset", item: "it-p1" });
    expect(player(right, "p0").radioHack).toBeUndefined();
    expect(right.log.find((e) => e.key === "radioHackLost")).toMatchObject({ visibleTo: ["p0"], params: { target: player(s, "p1").character } });
  });

  it("a factory reset works on your own iTrackie on your room's floor, not on someone else's there (owner, 2026-12-28)", () => {
    const s = hack(ship());
    s.items.find((i) => i.id === "it-p1")!.at = { kind: "room", id: player(s, "p1").room };
    const resetIt: Action = { type: "factory_reset", item: "it-p1" };
    const after = mustApply(s, "p1", resetIt);
    expect(player(after, "p0").radioHack).toBeUndefined();
    player(s, "p2").room = player(s, "p1").room;
    expect(applyAction(s, "p2", resetIt)).toMatchObject({ ok: false, error: "illegal_action" });
  });

  it("parses `as` on a chat message", () => {
    expect(parseGameMessage(JSON.stringify({ type: "chat", channel: "global", text: "hi", as: "p1" }))).toEqual({ type: "chat", channel: "global", text: "hi", as: "p1" });
    expect(parseGameMessage(JSON.stringify({ type: "chat", channel: "global", text: "hi", as: 3 }))).toBeNull();
  });
});

describe("radio piracy in the same room", () => {
  const near = (target: PlayerId): Action => ({ type: "radio_piracy_room", target });
  /** p0 (the hacker) and p1 share the Laboratory; p2 and p3 are elsewhere. */
  function roomShip(): GameState {
    const s = ship();
    player(s, "p0").room = "LABORATORY";
    for (const id of ["p2", "p3"]) player(s, id).room = "REFECTORY";
    return s;
  }

  it("costs 2 AP, is private, never rings myco alarms, and places the same hack", () => {
    expect(base.radioPiracy.inRoomCost.ap).toBe(2);
    expect(ACTIONS.radio_piracy_room.visibility).toBe("private");
    expect(ACTIONS.radio_piracy_room.tags).not.toContain("spore");
    const before = roomShip();
    expect(option(before, "p0", near("p1"))!.cost).toEqual({ ap: base.radioPiracy.inRoomCost.ap, mp: 0 });
    const s = mustApply(before, "p0", near("p1"));
    expect(player(s, "p0").ap).toBe(player(before, "p0").ap - base.radioPiracy.inRoomCost.ap);
    expect(player(s, "p0").radioHack?.item).toBe("it-p1");
    expect(s.log.at(-1)).toMatchObject({ key: "radioHacked", visibleTo: ["p0"] });
    expect(viewFor(s, "p0").radioHack?.target).toBe("p1");
    for (const id of ["p1", "p2", "p3"]) expect(JSON.stringify(viewFor(s, id))).not.toContain("radio");
  });

  it("targets only living others in the hacker's room; only a Mush with the skill", () => {
    const s = roomShip();
    const targets = offered(s, "p0")
      .filter((a) => a.type === "radio_piracy_room")
      .map((a) => (a as { target: string }).target);
    expect(targets).toEqual(["p1"]);
    expect(applyAction(s, "p0", near("p2")).ok).toBe(false);
    expect(applyAction(s, "p0", near("p0")).ok).toBe(false);
    const human = roomShip();
    player(human, "p0").role = "human";
    expect(option(human, "p0", near("p1"))).toBeUndefined();
    expect(applyAction(human, "p0", near("p1")).ok).toBe(false);
    const noSkill = roomShip();
    player(noSkill, "p0").mushSkills = [];
    expect(applyAction(noSkill, "p0", near("p1")).ok).toBe(false);
    const dead = roomShip();
    killPlayer(dead, player(dead, "p1"), "assassinated");
    expect(applyAction(dead, "p0", near("p1")).ok).toBe(false);
  });

  it("sits on an iTrackie the target carries, their own first; with none it still succeeds (#916)", () => {
    const at = (s: GameState, id: string, holder: PlayerId) => void (s.items.find((i) => i.id === id)!.at = { kind: "player", id: holder });
    const both = roomShip();
    both.items.reverse(); // p2's comes before p1's own
    at(both, "it-p2", "p1");
    expect(player(mustApply(both, "p0", near("p1")), "p0").radioHack!.item).toBe("it-p1");
    const others = roomShip();
    at(others, "it-p1", "p3");
    at(others, "it-p2", "p1");
    const hacked = mustApply(others, "p0", near("p1"));
    expect(player(hacked, "p0").radioHack!.item).toBe("it-p2");
    // It acts as that iTrackie's owner, not as the one carrying it.
    expect(viewFor(hacked, "p0").radioHack?.target).toBe("p2");
    expect(hacked.log.at(-1)).toMatchObject({ key: "radioHacked", visibleTo: ["p0"], params: { target: player(hacked, "p2").character } });
    // The hacker's own is never hacked.
    const mine = roomShip();
    at(mine, "it-p1", "p3");
    at(mine, "it-p0", "p1");
    expect(player(mustApply(mine, "p0", near("p1")), "p0").radioHack).toBeUndefined();
    const none = roomShip();
    at(none, "it-p1", "p3");
    expect(option(none, "p0", near("p1"))).toEqual(option(roomShip(), "p0", near("p1")));
    const spent = mustApply(none, "p0", near("p1"));
    expect(player(spent, "p0")).toMatchObject({ radioHackToday: true });
    expect(player(spent, "p0").radioHack).toBeUndefined();
    expect(spent.log.at(-1)).toMatchObject({ key: "radioHacked", params: { target: player(none, "p1").character } });
  });

  it("shares the once-a-day limit with the Com center hack, both ways", () => {
    const s = roomShip();
    player(s, "p2").room = "LABORATORY";
    const once = mustApply(s, "p0", near("p1"));
    expect(applyAction(once, "p0", near("p2")).ok).toBe(false);
    expect(option(once, "p0", near("p2"))).toBeUndefined();
    expect(option(nextDay(once), "p0", near("p2"))).toBeDefined();
    // A Com center hack today blocks the in-room one.
    const atTerminal = hack(ship());
    player(atTerminal, "p0").room = "LABORATORY";
    expect(applyAction(atTerminal, "p0", near("p1")).ok).toBe(false);
  });
});

describe("radio piracy on an iTrackie on the floor or in your inventory (owner, 2026-12-27)", () => {
  const direct = (item: string): Action => ({ type: "radio_piracy_item", item });
  const offers = (s: GameState, id: PlayerId = "p0") =>
    offered(s, id)
      .filter((a) => a.type === "radio_piracy_item")
      .map((a) => (a as { item: string }).item);
  /** p0 is in the Laboratory with p1's iTrackie on the floor and p2's in hand; p3 carries their own there. */
  function looted(): GameState {
    const s = ship();
    player(s, "p0").room = "LABORATORY";
    s.items.find((i) => i.id === "it-p1")!.at = { kind: "room", id: "LABORATORY" };
    s.items.find((i) => i.id === "it-p2")!.at = { kind: "player", id: "p0" };
    return s;
  }

  it("costs 2 AP, is private, never rings myco alarms, and places the same hack on either", () => {
    expect(ACTIONS.radio_piracy_item.visibility).toBe("private");
    expect(ACTIONS.radio_piracy_item.tags).not.toContain("spore");
    const before = looted();
    for (const [item, owner] of [["it-p1", "p1"], ["it-p2", "p2"]] as const) {
      expect(option(before, "p0", direct(item))!.cost).toEqual({ ap: base.radioPiracy.inRoomCost.ap, mp: 0 });
      const s = mustApply(before, "p0", direct(item));
      expect(player(s, "p0").ap).toBe(player(before, "p0").ap - base.radioPiracy.inRoomCost.ap);
      expect(player(s, "p0").radioHack?.item).toBe(item);
      expect(viewFor(s, "p0").radioHack?.target).toBe(owner);
      expect(s.log.at(-1)).toMatchObject({ key: "radioHacked", visibleTo: ["p0"], params: { target: player(s, owner).character } });
      for (const id of ["p1", "p2", "p3"]) expect(JSON.stringify(viewFor(s, id))).not.toContain("radio");
    }
  });

  it("offers only others' iTrackies within reach, to a Mush with the skill", () => {
    expect(offers(looted()).sort()).toEqual(["it-p1", "it-p2"]);
    for (const item of ["it-p0", "it-p3", "nope"]) expect(applyAction(looted(), "p0", direct(item)).ok).toBe(false);
    const away = looted();
    player(away, "p0").room = "REFECTORY";
    expect(offers(away)).toEqual(["it-p2"]);
    const noSkill = looted();
    player(noSkill, "p0").mushSkills = [];
    expect(offers(noSkill)).toEqual([]);
    expect(applyAction(noSkill, "p0", direct("it-p1")).ok).toBe(false);
    const human = looted();
    player(human, "p0").role = "human";
    expect(applyAction(human, "p0", direct("it-p1")).ok).toBe(false);
  });

  it("works after the owner's death", () => {
    const s = ship();
    player(s, "p0").room = "LABORATORY";
    killPlayer(s, player(s, "p1"), "beaten");
    const hacked = mustApply(s, "p0", direct("it-p1"));
    const posted = spoof(hacked, "global", "I'm fine");
    expect(posted.ok && posted.state.chat.at(-1)).toMatchObject({ from: "p1", text: "I'm fine" });
  });

  it("shows disabled on a broken one", () => {
    const s = looted();
    s.items.find((i) => i.id === "it-p1")!.broken = true;
    expect(option(s, "p0", direct("it-p1"))).toMatchObject({ lacks: ["broken"] });
    expect(applyAction(s, "p0", direct("it-p1"))).toMatchObject({ ok: false });
  });

  it("shares the once-a-day limit and replaces the last hack", () => {
    const once = mustApply(looted(), "p0", direct("it-p1"));
    expect(offers(once)).toEqual([]);
    expect(applyAction(once, "p0", direct("it-p2")).ok).toBe(false);
    expect(applyAction(once, "p0", { type: "radio_piracy_room", target: "p3" }).ok).toBe(false);
    expect(player(mustApply(nextDay(once), "p0", direct("it-p2")), "p0").radioHack!.item).toBe("it-p2");
  });
});
