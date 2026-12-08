import { describe, expect, it } from "vitest";
import { killPlayer } from "../src/death.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { TITLE_IDS, type TitleId } from "../src/titles.ts";
import type { Action, GameConfig, GameState } from "../src/types.ts";
import { makeSeats, nextCycle, offered, pickSkill, player, testConfig } from "./support.ts";

const base: GameConfig = testConfig({ startMp: 0 });
const coup = (title: TitleId): Action => ({ type: "coup", equipment: "NEXUS_ROOM:NERON_CORE", title });

/** p0 is a Politician at the NERON core with p1; p2 elsewhere. */
function ship(config = base): GameState {
  const s = createGame(makeSeats(4), config, 3);
  player(s, "p0").room = player(s, "p1").room = "NEXUS_ROOM";
  return pickSkill(s, "p0", "politician");
}

describe("Politician's Coup", () => {
  it("pins the confirmed numbers", () => {
    expect([base.coup.cost.ap, base.coup.dirtyChance]).toEqual([3, 0.5]);
  });

  it("offers every unheld title to a Politician at the NERON core and omits held titles", () => {
    const s = ship();
    s.titles = { commander: "p1", neron_admin: "p1", comms_officer: "p1" };
    for (const title of TITLE_IDS) expect(offered(s, "p0")).toContainEqual(coup(title));
    expect(offered(s, "p1").some((a) => a.type === "coup")).toBe(false);

    s.titles.commander = "p0";
    expect(offered(s, "p0")).not.toContainEqual(coup("commander"));
    expect(offered(s, "p0")).toContainEqual(coup("neron_admin"));
    expect(offered(s, "p0")).toContainEqual(coup("comms_officer"));

    s.titles = { commander: "p0", neron_admin: "p0", comms_officer: "p0" };
    expect(offered(s, "p0").some((a) => a.type === "coup")).toBe(false);

    s.titles = { commander: "p1", neron_admin: "p1", comms_officer: "p1" };
    player(s, "p0").room = "REFECTORY";
    expect(offered(s, "p0").some((a) => a.type === "coup")).toBe(false);
  });

  it("costs 3 AP, records the targeted title, refuses re-staging the same title, and lets you switch titles for 3 AP", () => {
    const s = ship();
    s.titles = { commander: "p1", neron_admin: "p1", comms_officer: "p1" };
    const ap = player(s, "p0").ap;

    const bad = applyAction(s, "p1", coup("commander"));
    expect(bad.ok).toBe(false);

    const r1 = applyAction(s, "p0", coup("commander"));
    if (!r1.ok) throw new Error(r1.error);
    expect(player(r1.state, "p0").ap).toBe(ap - base.coup.cost.ap);
    expect(player(r1.state, "p0").coupPending).toBe("commander");
    expect(r1.state.titles.commander).toBe("p1");
    expect(applyAction(r1.state, "p0", coup("commander")).ok).toBe(false);
    expect(offered(r1.state, "p0")).not.toContainEqual(coup("commander"));
    expect(offered(r1.state, "p0")).toContainEqual(coup("neron_admin"));

    // Switching to another title costs 3 AP again and replaces the pending target.
    const r2 = applyAction(r1.state, "p0", coup("neron_admin"));
    if (!r2.ok) throw new Error(r2.error);
    expect(player(r2.state, "p0").ap).toBe(ap - 2 * base.coup.cost.ap);
    expect(player(r2.state, "p0").coupPending).toBe("neron_admin");

    const next = nextCycle(r2.state);
    expect(next.titles.commander).toBe("p1");
    expect(next.titles.neron_admin).toBe("p0");
    expect(player(next, "p0").coupPending).toBeUndefined();
  });

  it.each(TITLE_IDS)("grants %s at the next cycle change, announces it in crew chat, and clears the flag", (title) => {
    const s = ship();
    s.titles = { commander: "p1", neron_admin: "p1", comms_officer: "p1" };
    const r = applyAction(s, "p0", coup(title));
    if (!r.ok) throw new Error(r.error);
    const next = nextCycle(r.state);
    expect(next.titles[title]).toBe("p0");
    expect(player(next, "p0").coupPending).toBeUndefined();
    expect(
      next.chat.some((m) => m.channel === "announcements" && m.system?.key === "titlePassed" && m.system.params?.title === title),
    ).toBe(true);
  });

  it("resolves independent titles in parallel and breaks ties by that title's succession line", () => {
    let s = ship();
    s = pickSkill(s, "p1", "politician");
    s.titles = { commander: "p2", neron_admin: "p2", comms_officer: "p2" };

    // Different titles: both succeed in the same cycle.
    const diff = nextCycle(must(applyAction(must(applyAction(s, "p0", coup("neron_admin"))), "p1", coup("comms_officer"))));
    expect(diff.titles.neron_admin).toBe("p0");
    expect(diff.titles.comms_officer).toBe("p1");
    expect(diff.titles.commander).toBe("p2");

    // Same title: first in that title's succession line wins (Janice precedes Chao for neron_admin).
    const tie = pickSkill(ship(), "p1", "politician");
    player(tie, "p0").character = "chao";
    player(tie, "p1").character = "janice";
    tie.titles.neron_admin = "p2";
    const resolved = nextCycle(must(applyAction(must(applyAction(tie, "p0", coup("neron_admin"))), "p1", coup("neron_admin"))));
    expect(resolved.titles.neron_admin).toBe("p1");
  });

  it("does nothing if the Politician died before the cycle change", () => {
    const s = ship();
    s.titles.comms_officer = "p1";
    const r = applyAction(s, "p0", coup("comms_officer"));
    if (!r.ok) throw new Error(r.error);
    const dead = structuredClone(r.state);
    killPlayer(dead, player(dead, "p0"), "starvation");
    const next = nextCycle(dead);
    expect(next.titles.comms_officer).toBe("p1");
    expect(player(next, "p0").coupPending).toBeUndefined();
  });

  it("can be repeated after the title is lost again", () => {
    let s = ship();
    s.titles.commander = "p1";
    s = nextCycle(must(applyAction(s, "p0", coup("commander"))));
    expect(s.titles.commander).toBe("p0");
    s.titles.commander = "p1";
    expect(offered(s, "p0")).toContainEqual(coup("commander"));
  });

  it("never shows a pending coup or targeted title to anyone else, and keeps the room log generic", () => {
    const s = ship();
    s.titles.neron_admin = "p1";
    const r = applyAction(s, "p0", coup("neron_admin"));
    if (!r.ok) throw new Error(r.error);
    expect(JSON.stringify(viewFor(r.state, "p1").players)).not.toContain("coupPending");
    expect(viewFor(r.state, "p0").you.coupPending).toBe("neron_admin");
    const logEntry = viewFor(r.state, "p1").log.find((e) => e.key === "coup");
    expect(logEntry).toBeDefined();
    expect(logEntry?.params?.title).toBeUndefined();
  });
});

function must(r: ReturnType<typeof applyAction>): GameState {
  if (!r.ok) throw new Error(r.error);
  return r.state;
}
