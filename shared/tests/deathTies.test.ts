// What ties a dead player to others waits until their death is known (#465; owner, 2026-12-06 and 2026-12-28;
// rules-design.md "Unknown deaths"), so none of it tells a living human that someone died.

import { describe, expect, it } from "vitest";
import { createChannel, inviteToChannel, leaveChannel } from "../src/chat.ts";
import { deathBecameKnown, killPlayer } from "../src/death.ts";
import { fullViewFor } from "../src/fullView.ts";
import { postPlan, strikeSlots } from "../src/plans.ts";
import { spoofChat } from "../src/radioPiracy.ts";
import { revealFor } from "../src/replayView.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { successionLine } from "../src/titles.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import type { CharacterId } from "../src/characters.ts";
import type { Action, GameState, PlayerId, PrivateChannelId } from "../src/types.ts";
import { clone, costOf, giveITrackies, makeSeats, must, player, testConfig } from "./support.ts";

const HERE = "REFECTORY";
const AWAY = "LABORATORY";
const CAST: CharacterId[] = ["jinsu", "gioele", "janice", "paola", "ian", "terrence"];

/** p0 the Commander in the refectory with p1; p2 (who dies), p3 and the Mush p4 and p5 in the laboratory. BIOS announcements off. */
function ship(): GameState {
  const s = createGame(makeSeats(6), testConfig({ mushCount: 2, characterModifiers: {} }), 5, { p4: "mush", p5: "mush" });
  s.players.forEach((p, i) => {
    p.character = CAST[i]!;
    p.room = i < 2 ? HERE : AWAY;
    p.ap = 5;
  });
  s.titles.commander = "p0";
  s.bios.death_announcements = false;
  return giveITrackies(s);
}
const kill = (s: GameState, id: PlayerId): GameState => {
  const next = clone(s);
  killPlayer(next, player(next, id), "assassinated");
  return next;
};
const reveal = (s: GameState, id: PlayerId): GameState => {
  const next = clone(s);
  deathBecameKnown(next, player(next, id));
  return next;
};
const channel = (s: GameState, id: PrivateChannelId) => s.channels.find((c) => c.id === id);
const systemLines = (s: GameState, id: PrivateChannelId) => s.chat.filter((m) => m.channel === id && m.system).map((m) => m.system!.key);
const logKeys = (s: GameState, id: PlayerId) => viewFor(s, id).log.map((e) => e.key);
const act = (s: GameState, by: PlayerId, action: Action) => must(applyAction(s, by, action));

describe("private channels", () => {
  const opened = (members: PlayerId[]): { s: GameState; id: PrivateChannelId } => {
    const s = must(createChannel(ship(), "p0", "", members));
    return { s, id: s.channels[0]!.id };
  };

  it("keep the unknown dead, who leave every one with the line once known", () => {
    const { s, id } = opened(["p2"]);
    const dead = kill(s, "p2");
    expect(viewFor(dead, "p0").privateChannels).toEqual(viewFor(s, "p0").privateChannels);
    const said = (state: GameState) => viewFor(state, "p0").chat.filter((m) => m.channel === id);
    expect(said(dead)).toEqual(said(s));
    // A second one, joined after the death.
    const more = must(createChannel(dead, "p1", "", ["p2"]));
    const other = more.channels[1]!.id;
    expect(channel(more, other)!.members).toEqual(["p1", "p2"]);
    const known = reveal(more, "p2");
    for (const c of [id, other]) {
      expect(channel(known, c)!.members).not.toContain("p2");
      expect(systemLines(known, c)).toEqual(["channelJoined", "leftThisWorld"]);
    }
  });

  it("take the slots of the unknown dead, whose invite is then refused as anyone's", () => {
    let s = kill(ship(), "p2");
    const limit = viewFor(s, "p0").channelLimit;
    const full = () => viewFor(s, "p0").players.find((p) => p.id === "p2")!.channelsFull;
    const hosts: PlayerId[] = ["p0", "p1", "p3", "p5"];
    for (let i = 0; i < limit; i++) {
      expect(full()).toBeUndefined();
      s = must(createChannel(s, hosts[i % hosts.length]!, "", ["p2"]));
    }
    expect(full()).toBe(true);
    // The Mush know, so to them a dead player has no such mark.
    expect(viewFor(s, "p4").players.find((p) => p.id === "p2")!.channelsFull).toBeUndefined();
    s = must(createChannel(s, "p4"));
    expect(inviteToChannel(s, "p4", s.channels.at(-1)!.id, "p2")).toEqual({ ok: false, error: "channel_invite_refused" });
    expect(full()).toBe(true);
  });

  it("refuse an invite once the death is known", () => {
    const { s, id } = opened(["p1"]);
    expect(inviteToChannel(reveal(kill(s, "p2"), "p2"), "p0", id, "p2")).toEqual({ ok: false, error: "channel_invite_refused" });
  });

  it("leak: the dead see and touch none, from before or after the death", () => {
    const { s, id } = opened(["p2"]);
    const later = must(createChannel(kill(s, "p2"), "p1", "Secret club", ["p2"]));
    const v = viewFor(later, "p2");
    expect(v.privateChannels).toEqual([]);
    expect(v.readChannels.filter((c) => c.startsWith("pc-"))).toEqual([]);
    expect(v.chat.filter((m) => m.channel.startsWith("pc-"))).toEqual([]);
    expect(JSON.stringify(v)).not.toContain("Secret club");
    expect(leaveChannel(later, "p2", id)).toEqual({ ok: false, error: "channel_forbidden" });
    // A replay doesn't say they read it either.
    const { seenBy } = revealFor(fullViewFor(later, null), "p0").reveal;
    const lines = later.chat.filter((m) => m.channel === later.channels[1]!.id);
    expect(lines.map((m) => seenBy.chat[m.id])).toEqual(lines.map(() => ["p1"]));
  });

  it("a hack on the unknown dead still reaches them, until the death is known", () => {
    const { s, id } = opened(["p2"]);
    player(s, "p4").mushSkills.push("radio_piracy");
    player(s, "p4").radioHack = { item: s.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === "p2")!.id, chatSeq: {} };
    const dead = kill(s, "p2");
    expect(spoofChat(dead, "p4", id, "hello").ok).toBe(true);
    expect(spoofChat(reveal(dead, "p2"), "p4", id, "hello").ok).toBe(false);
  });
});

describe("plans", () => {
  /** A plan by p0 with p2 on call and as the target of a heal; p2 is a member. */
  function planned(): GameState {
    const s = must(createChannel(ship(), "p0", "", ["p1", "p2"]));
    const posted = must(
      postPlan(s, "p0", { channel: s.channels[0]!.id, room: HERE, purpose: "other", slots: [{ kind: "onCall" }, { kind: "task", task: { type: "heal", target: "p2" } }] }),
    );
    return act(posted, "p2", { type: "claim_slot", plan: posted.plans[0]!.id, slot: 0 });
  }

  it("keep an unknown-dead player's claims and tasks until the death is known", () => {
    const s = planned();
    const dead = kill(s, "p2");
    strikeSlots(dead); // as after any action
    expect(viewFor(dead, "p0").plans).toEqual(viewFor(s, "p0").plans);
    const [onCall, heal] = reveal(dead, "p2").plans[0]!.slots;
    expect(onCall!.holder).toBeNull();
    expect(heal).toMatchObject({ struck: "target_died" });
  });

  it("can be posted for an unknown-dead member or target, not for a known one", () => {
    const s = kill(must(createChannel(ship(), "p0", "", ["p1", "p2"])), "p2");
    const post = (state: GameState, slot: Parameters<typeof postPlan>[2]["slots"][number]) => postPlan(state, "p0", { channel: s.channels[0]!.id, room: HERE, purpose: "other", slots: [slot] }).ok;
    for (const slot of [{ kind: "onCall", reservedFor: "p2" }, { kind: "task", task: { type: "heal", target: "p2" } }] as const) {
      expect([post(s, slot), post(reveal(s, "p2"), slot)]).toEqual([true, false]);
    }
  });

  it("a summons leaves an unknown-dead holder where they are, with the outcome of any walk that failed", () => {
    const summoned = (state: GameState) => act(state, "p0", { type: "summon", plan: state.plans[0]!.id });
    const s = planned();
    const alive = summoned(s);
    expect(player(alive, "p2").room).toBe(HERE);
    expect(alive.plans[0]!.slots[0]).toMatchObject({ holder: "p2", outcome: "arrived" });
    const stuck = clone(s);
    player(stuck, "p2").ap = player(stuck, "p2").mp = 0;
    const dead = summoned(kill(s, "p2"));
    expect(player(dead, "p2").room).toBe(AWAY);
    expect(dead.plans[0]!.slots[0]).toMatchObject({ holder: "p2", outcome: "stopped" });
    expect(viewFor(dead, "p0").plans).toEqual(viewFor(summoned(stuck), "p0").plans);
  });

  it("an unknown-dead author's plan stays open until the death is known", () => {
    const s = kill(planned(), "p0");
    expect(s.plans[0]!.status).toBe("open");
    expect(reveal(s, "p0").plans[0]!.status).toBe("cancelled");
  });
});

describe("bonds, curses and protection", () => {
  it("bonds stay both ways until the death is known", () => {
    const s = ship();
    s.bonds = { p1: ["p2"], p2: ["p1", "p3"] };
    const dead = kill(s, "p2");
    expect(viewFor(dead, "p1").bonds).toEqual({ to: ["p2"], from: ["p2"] });
    const known = reveal(dead, "p2");
    expect(viewFor(known, "p1").bonds).toEqual({ to: [], from: [] });
    expect(viewFor(known, "p3").bonds.from).toEqual([]);
  });

  it("an Outcast stays one, effects included, until their Persecutor's death is known", () => {
    const s = ship();
    player(s, "p1").outcastBy = "p2";
    const dead = kill(s, "p2");
    expect(viewFor(dead, "p1").statuses).toEqual(viewFor(s, "p1").statuses);
    expect(viewFor(dead, "p1").statuses.some((x) => JSON.stringify(x).includes("outcast"))).toBe(true);
    expect(logKeys(dead, "p1")).not.toContain("outcastEndedDeath");
    expect(successionLine(dead, "commander").at(-1)).toBe("gioele");
    const known = reveal(dead, "p2");
    expect(player(known, "p1").outcastBy).toBeUndefined();
    expect(logKeys(known, "p1")).toContain("outcastEndedDeath");
  });

  it("an unknown-dead Outcast keeps their place in the title lines", () => {
    const s = ship();
    player(s, "p2").outcastBy = "p1";
    const dead = kill(s, "p2");
    expect(successionLine(dead, "commander")).toEqual(successionLine(s, "commander"));
    expect(successionLine(reveal(dead, "p2"), "commander").at(-1)).not.toBe("janice");
  });

  for (const [survivor, status, set] of [
    ["the protected", "protected", (s: GameState) => (player(s, "p1").protectedBy = "p2")],
    ["the Bodyguard", "protecting", (s: GameState) => (player(s, "p2").protectedBy = "p1")],
  ] as const) {
    it(`${survivor} keeps the status until the other's death is known`, () => {
      const s = ship();
      set(s);
      const dead = kill(s, "p2");
      const seen = (state: GameState) => [viewFor(state, "p1").statuses, viewFor(state, "p0").players.find((p) => p.id === "p1")!];
      expect(JSON.stringify(seen(dead)[0])).toContain(status);
      expect(seen(dead)).toEqual(seen(s));
      expect(JSON.stringify(seen(reveal(dead, "p2")))).not.toMatch(/protect/);
    });
  }
});

describe("a Bodyguard's extra AP cost", () => {
  it("ends at the Bodyguard's true death, known or not (owner, 2026-12-28)", () => {
    const s = ship();
    player(s, "p2").skills.push("bodyguard");
    player(s, "p3").protectedBy = "p2";
    const punch: Action = { type: "punch", target: "p3" };
    const cost = (state: GameState) => costOf(state, "p4", punch)!.ap;
    const dead = kill(s, "p2");
    expect(player(dead, "p2").deathUnknown).toBe(true);
    expect(cost(s) - cost(dead)).toBe(s.config.bodyguard.aggressiveApSurcharge);
    expect(cost(reveal(dead, "p2"))).toBe(cost(dead));
  });
});

describe("remote actions", () => {
  const mission = (subordinate: PlayerId): Action => ({ type: "issue_mission", subordinate });
  const offers = (s: GameState, id: PlayerId, type: Action["type"]) => viewFor(s, id).actions.filter((o) => o.action.type === type);

  it("Issue mission on an unknown-dead crewmate looks the same, and is wasted", () => {
    const s = ship();
    const dead = kill(s, "p2");
    expect(offers(dead, "p0", "issue_mission")).toEqual(offers(s, "p0", "issue_mission"));
    const done = act(dead, "p0", mission("p2"));
    expect(player(done, "p0").ap).toBe(player(dead, "p0").ap - s.config.commanderMission.cost.ap);
    expect(player(done, "p2").ap).toBe(player(dead, "p2").ap);
    expect(done.missionIssuedToday).toBe(true);
    expect(logKeys(done, "p0")).toContain("missionIssued");
    expect(logKeys(done, "p2")).not.toContain("missionReceived");
    expect(applyAction(reveal(dead, "p2"), "p0", mission("p2"))).toEqual({ ok: false, error: "illegal_action" });
  });

  it("a wasted mission leaves the Devotion stat alone", () => {
    const s = ship();
    player(s, "p2").skills.push("devoted");
    player(s, "p2").ap = 0;
    const before = kill(s, "p2");
    expect(player(act(before, "p0", mission("p2")), "p2").stats).toEqual(player(before, "p2").stats);
  });

  it("a Mush Commander, who knows, isn't offered them", () => {
    const s = ship();
    s.titles.commander = "p5";
    const dead = kill(s, "p2");
    expect(offers(dead, "p5", "issue_mission").map((o) => (o.action as { subordinate: PlayerId }).subordinate)).toEqual(["p0", "p1", "p3", "p4"]);
    expect(applyAction(dead, "p5", mission("p2"))).toEqual({ ok: false, error: "illegal_action" });
  });

  it("Premonition works on an unknown-dead crewmate as on a living one", () => {
    const s = ship();
    player(s, "p0").skills.push("premonition");
    player(s, "p2").history.push("punch");
    const dead = kill(s, "p2");
    expect(offers(dead, "p0", "premonition")).toEqual(offers(s, "p0", "premonition"));
    const look: Action = { type: "premonition", subject: "p2" };
    expect(viewFor(act(dead, "p0", look), "p0").log.at(-1)).toMatchObject({ key: "historyRevealed", params: { name: "janice", action: "punch" } });
    expect(applyAction(reveal(dead, "p2"), "p0", look)).toEqual({ ok: false, error: "illegal_action" });
  });
});
