import { describe, expect, it } from "vitest";
import { seeAnnouncement } from "../src/announcement.ts";
import { killPlayer } from "../src/death.ts";
import { acknowledgeConversion, acknowledgeTransfer } from "../src/mind.ts";
import { moderateName } from "../src/moderation.ts";
import { clearQueue, queueAction } from "../src/queue.ts";
import { createGame, setCheat, setRoleCheat, viewFor } from "../src/rules.ts";
import { endGame, winnerOnArrival } from "../src/victory.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const seats = makeSeats(4, "others");
const config = testConfig();

/** p0 is Mush, the rest human (and bots). Names are unique so a test can look for them in a serialized view. */
function ship(): GameState {
  const s = createGame(seats, config, 3);
  s.players.forEach((p, i) => {
    p.role = i === 0 ? "mush" : "human";
    p.name = `account-${p.id}`;
  });
  return s;
}

describe("arriving at Sol or Eden", () => {
  it("Mush win while any Mush lives, humans win once none do", () => {
    const s = ship();
    expect(winnerOnArrival(s)).toBe("mush");
    killPlayer(s, player(s, "p0"), "injury");
    expect(winnerOnArrival(s)).toBe("humans");
  });

  it("records how the game ended next to who won", () => {
    const s = ship();
    expect([s.ending, viewFor(s, "p1").ending]).toEqual([null, null]);
    endGame(s, "humans", "eden");
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "humans", "eden"]);
    expect(viewFor(s, "p1")).toMatchObject({ winner: "humans", ending: "eden" });
  });

  it("a death that leaves no human ends it as humans_dead", () => {
    const s = ship();
    for (const id of ["p1", "p2", "p3"]) killPlayer(s, player(s, id), "injury");
    expect([s.winner, s.ending]).toEqual(["mush", "humans_dead"]);
  });

  it("clears every player's action bar and queue on end, including after a timed ending action", () => {
    const s = ship();
    s.config = {
      ...s.config,
      action: { ...s.config.action, resolveAt: "start" },
      weapons: {
        ...s.config.weapons,
        types: { ...s.config.weapons.types, knife: { ...s.config.weapons.types.knife!, accuracy: 1 } },
      },
    };
    killPlayer(s, player(s, "p2"), "injury");
    killPlayer(s, player(s, "p3"), "injury");
    const p0 = player(s, "p0");
    const p1 = player(s, "p1");
    p0.skills = [];
    p1.skills = [];
    p1.room = p0.room;
    p1.hp = 1;
    p0.ap = 10;
    s.items.push({ id: "w", type: "knife", at: { kind: "player", id: "p0" } });
    // Give p1 an active bar and queued action before p0 lands the killing blow.
    p1.current = { action: { type: "move", to: "COMMAND_CENTER" }, adjustment: { ap: 0, mp: 0 }, since: 1000, until: 3000 };
    p1.queue = [{ action: { type: "move", to: "COMMAND_CENTER" }, adjustment: { ap: 0, mp: 0 } }];

    const res = queueAction(s, "p0", { type: "attack", weapon: "w", target: "p1" }, 1500);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.phase).toBe("ended");
    for (const p of res.state.players) {
      expect(p.current).toBeNull();
      expect(p.queue).toEqual([]);
    }
  });

  it("rejects post-end inputs once the game has ended", () => {
    const s = ship();
    const p0 = player(s, "p0");
    p0.bodyTakenBy = "chao";
    p0.convertedNotice = true;
    s.announcement = { id: 1, text: "hi", by: "p1", character: "ian", cycle: 1 };
    endGame(s, "humans", "sol");

    expect(clearQueue(s, "p0")).toEqual({ ok: false, error: "game_over" });
    expect(acknowledgeTransfer(s, "p0")).toEqual({ ok: false, error: "game_over" });
    expect(acknowledgeConversion(s, "p0")).toEqual({ ok: false, error: "game_over" });
    expect(seeAnnouncement(s, "p0", 1)).toEqual({ ok: false, error: "game_over" });
    expect(setCheat(s, "p0", "infiniteAp", true)).toEqual({ ok: false, error: "game_over" });
    expect(setRoleCheat(s, "p0", "human")).toEqual({ ok: false, error: "game_over" });
  });
});

describe("the end screen reveal", () => {
  it("no view has anyone's name or the crew list while the game runs", () => {
    const s = ship();
    for (const id of ["p0", "p1", "p2", "p3"]) {
      const v = viewFor(s, id);
      expect(v.crew).toBeNull();
      expect(JSON.stringify(v)).not.toContain("account-");
    }
  });

  it("every view lists every seat's name, character, role and fate once it has ended", () => {
    const s = ship();
    killPlayer(s, player(s, "p2"), "injury");
    endGame(s, "mush", "sol");
    for (const id of ["p0", "p1", "p2", "p3"]) {
      expect(viewFor(s, id).crew).toEqual(
        s.players.map((p) => ({
          id: p.id,
          name: `account-${p.id}`,
          isBot: p.isBot,
          ...(p.botKind && { botKind: p.botKind }),
          character: p.character,
          role: p.role,
          alive: p.alive,
          ...(p.deathCause && { deathCause: p.deathCause }),
          glory: { score: p.glory.score, byCause: p.glory.byCause },
          stats: p.stats,
          skills: p.skills,
          ...(p.role === "mush" && { mushSkills: p.mushSkills }),
          titles: (["commander", "neron_admin", "comms_officer"] as const).flatMap((t) => {
            const held = s.titleHistory
              .filter((e) => e.title === t && e.holder === p.id)
              .map((e) => ({ from: { day: 1, cycle: e.from }, ...(e.to !== undefined && { to: { day: 1, cycle: e.to } }) }));
            return held.length > 0 ? [{ id: t, held }] : [];
          }),
        })),
      );
    }
    expect(viewFor(s, "p1").crew?.find((c) => c.id === "p3")?.isBot).toBe(true);
    expect(viewFor(s, "p1").crew?.find((c) => c.id === "p2")?.deathCause).toBe("injury");
    expect(viewFor(s, "p1").crew?.find((c) => c.id === "p2")?.alive).toBe(false);
  });

  it("a dead human's view gets no Mush skills, book skills or skills of others while the game runs (#750)", () => {
    const s = ship();
    player(s, "p0").mushSkills.push("canary-mush-skill");
    player(s, "p0").skills.push("canary-skill");
    player(s, "p0").bookSkill = "canary-book";
    player(s, "p0").room = "BRIDGE";
    player(s, "p1").room = "LABORATORY";
    killPlayer(s, player(s, "p1"), "injury");
    const json = JSON.stringify(viewFor(s, "p1"));
    expect(viewFor(s, "p1").crew).toBeNull();
    for (const canary of ["canary-mush-skill", "canary-skill", "canary-book"]) expect(json).not.toContain(canary);
  });

  it("once ended, every view has each seat's skills, book skill, titles, and a Mush seat's Mush skills (#750)", () => {
    const s = ship();
    player(s, "p0").skills.push("skill-p0");
    player(s, "p0").mushSkills.push("mush-skill-p0");
    player(s, "p1").skills.push("skill-p1");
    player(s, "p1").bookSkill = "book-p1";
    player(s, "p1").mushSkills.push("never-shown");
    s.titles = { commander: "p1", neron_admin: "p1", comms_officer: "p0" };
    s.titleHistory = [];
    endGame(s, "humans", "sol");
    for (const id of ["p0", "p1", "p2", "p3"]) {
      const crew = viewFor(s, id).crew!;
      expect(crew.find((c) => c.id === "p0")).toMatchObject({ skills: ["skill-p0"], mushSkills: ["mush-skill-p0"], titles: [{ id: "comms_officer", held: [] }] });
      expect(crew.find((c) => c.id === "p1")).toMatchObject({ skills: ["skill-p1"], bookSkill: "book-p1", titles: [{ id: "commander", held: [] }, { id: "neron_admin", held: [] }] });
      expect(crew.find((c) => c.id === "p1")?.mushSkills).toBeUndefined();
      expect(crew.find((c) => c.id === "p2")?.titles).toEqual([]);
    }
  });

  it("once ended, every view lists every title a seat held with day and cycle, including lost and regained titles (#751)", () => {
    const s = ship();
    // cyclesPerDay is 8 by default: cycle 1 = D1 C1, cycle 10 = D2 C2, cycle 19 = D3 C3.
    s.titles = { commander: "p0", neron_admin: "p1", comms_officer: "p2" };
    s.titleHistory = [
      { title: "commander", holder: "p0", from: 1, to: 10 },
      { title: "commander", holder: "p1", from: 10, to: 19 },
      { title: "commander", holder: "p0", from: 19 },
      { title: "neron_admin", holder: "p1", from: 1 },
      { title: "comms_officer", holder: "p2", from: 1 },
    ];
    endGame(s, "humans", "sol");
    const crew = viewFor(s, "p3").crew!;
    expect(crew.find((c) => c.id === "p0")?.titles).toEqual([
      { id: "commander", held: [{ from: { day: 1, cycle: 1 }, to: { day: 2, cycle: 2 } }, { from: { day: 3, cycle: 3 } }] },
    ]);
    expect(crew.find((c) => c.id === "p1")?.titles).toEqual([
      { id: "commander", held: [{ from: { day: 2, cycle: 2 }, to: { day: 3, cycle: 3 } }] },
      { id: "neron_admin", held: [{ from: { day: 1, cycle: 1 } }] },
    ]);
    expect(crew.find((c) => c.id === "p2")?.titles).toEqual([{ id: "comms_officer", held: [{ from: { day: 1, cycle: 1 } }] }]);
    expect(crew.find((c) => c.id === "p3")?.titles).toEqual([]);
  });

  it("names go through moderation before they are shown", () => {
    const s = ship();
    player(s, "p1").name = "zorblaxt​ head";
    player(s, "p2").name = "​";
    endGame(s, "humans", "sol");
    const crew = viewFor(s, "p0").crew!;
    expect(crew.find((c) => c.id === "p1")?.name).toBe("******** head");
    expect(crew.find((c) => c.id === "p2")?.name).toBeNull();
  });
});

describe("moderateName", () => {
  it("keeps a name on one line and removes links", () => {
    expect(moderateName("  Ada\nLovelace ")).toBe("Ada Lovelace");
    expect(moderateName("www.spam.example")).toBe("[link removed]");
  });
});
