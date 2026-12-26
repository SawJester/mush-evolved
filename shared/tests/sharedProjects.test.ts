import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { completeProject, offeredProjects } from "../src/projectEffects.ts";
import { PROJECT_COMPLETE } from "../src/projects.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor, type ActionResult } from "../src/rules.ts";
import { shareProjects } from "../src/sharedProjects.ts";
import type { GameState } from "../src/types.ts";
import { clone, makeSeats, must, player } from "./support.ts";

const seats = makeSeats(3, "others");

const error = (r: ActionResult): string => {
  if (r.ok) throw new Error("expected a failure");
  return r.error;
};

/** Everyone at NERON's core; p0 and p1 are human, p2 is Mush. */
function game(): GameState {
  const s = createGame(seats, structuredClone(DEFAULT_CONFIG), 7);
  const coreRoom = Object.entries(s.equipment).find(([, list]) => list.some((e) => e.type === "NERON_CORE"))![0];
  for (const p of s.players) {
    p.room = coreRoom;
    p.role = "human";
  }
  player(s, "p2").role = "mush";
  return s;
}

const shared = (s: GameState) => s.chat.filter((m) => m.channel === "neron" && m.projects);

describe("sharing NERON project progress", () => {
  it("posts every offered project while all are at 0%, as cards in NERON chat", () => {
    const s = game();
    const offered = offeredProjects(s);
    expect(offered.length).toBe(3);
    const next = must(shareProjects(s, "p0"));
    const [message] = shared(next);
    expect(message!.system).toEqual({ key: "projectsShared", params: { name: player(next, "p0").character } });
    expect(message!.from).toBeNull();
    expect(message!.projects).toEqual(offered.map((project) => ({ project, percent: 0 })));
    expect(shared(s)).toEqual([]);
  });

  it("keeps the projects at 0% once any has progress, with true values", () => {
    const s = game();
    const [a, b, c] = offeredProjects(s);
    s.projects[a!] = 0;
    s.projects[b!] = 15;
    s.projects[c!] = 40;
    expect(shared(must(shareProjects(s, "p1")))[0]!.projects).toEqual([
      { project: a, percent: 0 },
      { project: b, percent: 15 },
      { project: c, percent: 40 },
    ]);
  });

  it("reaches NERON feature readers anywhere, and only them", () => {
    const s = game();
    s.projects[offeredProjects(s)[0]!] = 20;
    const next = must(shareProjects(s, "p0"));
    player(next, "p1").room = "BRIDGE";
    const line = viewFor(next, "p1").chat.find((m) => m.projects);
    expect(line?.projects).toEqual(offeredProjects(s).map((project, i) => ({ project, percent: i === 0 ? 20 : 0 })));
    // The live progress itself stays at the core.
    expect(viewFor(next, "p1").relay.projects).toEqual({});
    next.items = next.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p1"));
    expect(viewFor(next, "p1").chat.some((m) => m.projects)).toBe(false);
  });

  it("keeps the latest share for the NERON projects tracker, to NERON feature readers only", () => {
    const s = game();
    const [a] = offeredProjects(s);
    s.projects[a!] = 20;
    const first = must(shareProjects(s, "p0"));
    expect(first.sharedProjects).toEqual({ cards: offeredProjects(s).map((project, i) => ({ project, percent: i === 0 ? 20 : 0 })), by: "p0", day: 1, cycleOfDay: 1 });
    first.projects[a!] = 35;
    const second = must(shareProjects(first, "p1"));
    expect(second.sharedProjects?.by).toBe("p1");
    expect(second.sharedProjects?.cards[0]).toEqual({ project: a, percent: 35 });

    player(second, "p0").room = "BRIDGE";
    expect(viewFor(second, "p0").sharedProjects).toEqual(second.sharedProjects);
    second.items = second.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p0"));
    expect(viewFor(second, "p0").sharedProjects).toBeNull();
    expect(s.sharedProjects).toBeNull();
  });

  it("tells NERON feature readers anywhere which projects were discarded, shared or not, ids only", () => {
    const s = game();
    const [a, b, c] = offeredProjects(s);
    s.projects[b!] = 15;
    completeProject(s, a!, [a!, b!, c!]);
    player(s, "p0").room = "BRIDGE";
    const away = viewFor(s, "p0");
    expect([...away.discardedProjects].sort()).toEqual([b, c].sort());
    expect(away.projects).toEqual({ [a!]: PROJECT_COMPLETE });
    // Without the feature, and away from the core: nothing.
    s.items = s.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p0"));
    expect(viewFor(s, "p0").discardedProjects).toEqual([]);
  });

  it("discards nothing when an offered project is completed on its own (a NERON update)", () => {
    const s = game();
    completeProject(s, offeredProjects(s)[0]!);
    expect(viewFor(s, "p0").discardedProjects).toEqual([]);
  });

  it("needs a living player with an iTrackie at a working NERON core", () => {
    const s = game();
    expect(viewFor(s, "p0").canShareProjects).toBe(true);

    const away = clone(s);
    player(away, "p0").room = "BRIDGE";
    expect(error(shareProjects(away, "p0"))).toBe("projects_share_forbidden");
    expect(viewFor(away, "p0").canShareProjects).toBe(false);

    const dead = clone(s);
    player(dead, "p0").alive = false;
    expect(error(shareProjects(dead, "p0"))).toBe("projects_share_forbidden");

    const bare = clone(s);
    bare.items = bare.items.filter((i) => !(i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p0"));
    expect(error(shareProjects(bare, "p0"))).toBe("projects_share_forbidden");
    expect(viewFor(bare, "p0").canShareProjects).toBe(false);

    const broken = clone(s);
    for (const e of broken.equipment[player(s, "p0").room]!) if (e.type === "NERON_CORE") e.broken = true;
    expect(error(shareProjects(broken, "p0"))).toBe("projects_share_forbidden");

    const allDone = clone(s);
    for (const id of allDone.projectDeck) allDone.projects[id] = PROJECT_COMPLETE;
    expect(error(shareProjects(allDone, "p0"))).toBe("projects_share_forbidden");
  });

  it("replays from a shareProjects input and parses from the wire", () => {
    const replayed = must(applyInput(game(), { type: "shareProjects", by: "p0" }));
    expect(shared(replayed).length).toBe(1);
    expect(parseGameMessage(JSON.stringify({ type: "shareProjects", projects: [{ project: "X", percent: 99 }] }))).toEqual({ type: "shareProjects" });
  });
});
