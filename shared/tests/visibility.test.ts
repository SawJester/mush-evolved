// #603: the pills on status popovers say who can see a status or item mark. A pill that says "Private" on something
// the server sends to others would mislead players into exposing themselves, so every entry of the shared tables is
// checked here against real views: each viewer sees it exactly when one of its tags lets them.

import { describe, expect, it } from "vitest";
import { CAT_ITEM } from "../src/itemIds.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { PERMANENT_STATUS_IDS, TRAIT_STATUS_IDS, statusIdsFor, statusKind, statusVisibility } from "../src/statuses.ts";
import type { GameState, ItemState, ItemView, PlayerId, PlayerState } from "../src/types.ts";
import { MARK_VISIBILITY, type MarkId, type Visibility } from "../src/visibility.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const ROOM = "BRIDGE";
const HOLDER = "p0";

/**
 * Six players in one room: p0 holds the status or owns the mark, p1 is a plain human, p2 a Mush, and p3, p4 and p5
 * humans with one expertise skill each, so a tag naming the wrong skill fails.
 */
function ship(): GameState {
  const s = createGame(makeSeats(6), testConfig({ mushCount: 1 }), 1, { p2: "mush" });
  const skills: Record<PlayerId, string[]> = { p0: [], p1: [], p2: [], p3: ["cook"], p4: ["botanic"], p5: ["engineer"] };
  for (const p of s.players) {
    p.room = ROOM;
    p.skills = skills[p.id] ?? [];
    p.statuses = [];
  }
  return s;
}

/** Whether `viewer` may see something with this visibility on p0 or p0's item, by the tags alone. */
function allowed(vis: Visibility, viewer: Readonly<PlayerState>): boolean {
  return vis.some((tag) => {
    switch (tag.kind) {
      case "public":
        return true;
      case "private":
        return viewer.id === HOLDER;
      case "confidential":
        return viewer.role === tag.group;
      case "expertise":
        return viewer.skills.includes(tag.skill);
    }
  });
}

const ALL_STATUSES = (s: GameState) => statusIdsFor(s.config.diseases.allDiseases, s.config.diseases.allInjuries, s.config.diseases.allDisorders);

describe("status visibility tags match the view (#603)", () => {
  it("every status reaches exactly the viewers its tag names", () => {
    const base = ship();
    for (const id of ALL_STATUSES(base)) {
      const s = structuredClone(base);
      player(s, HOLDER).statuses = [id];
      const vis = statusVisibility(id);
      expect(vis, id).toHaveLength(1);
      for (const viewer of s.players) {
        const view = viewFor(s, viewer.id);
        const sees = viewer.id === HOLDER ? view.statuses.includes(id) : view.players.find((o) => o.id === HOLDER)!.statuses.includes(id);
        // Curses are Confidential: hidden from their holder too, whom the tag doesn't name.
        expect(sees, `${id} seen by ${viewer.id} (${viewer.role}, ${viewer.skills.join() || "no skills"})`).toBe(allowed(vis, viewer) && !(viewer.id === HOLDER && vis[0]!.kind === "confidential"));
      }
    }
  });

  it("diseases, disorders and injuries are private and carry their kind", () => {
    const s = ship();
    const { allDiseases, allDisorders, allInjuries } = s.config.diseases;
    for (const [ids, kind] of [[allDiseases, "disease"], [allDisorders, "disorder"], [allInjuries, "injury"]] as const) {
      for (const id of ids) {
        expect(statusVisibility(id), id).toEqual([{ kind: "private" }]);
        expect(statusKind(s.config, id), id).toBe(kind);
      }
    }
    expect(statusKind(s.config, "dirty")).toBeUndefined();
  });

  it("Permanent is every trait but First Time, and Pregnant is not one", () => {
    expect(PERMANENT_STATUS_IDS).toEqual(TRAIT_STATUS_IDS.filter((id) => id !== "first_time"));
    expect(PERMANENT_STATUS_IDS).not.toContain("pregnant");
  });

  it("a contaminated human's level reaches exactly the viewers the contamination tag names", () => {
    const s = ship();
    s.contamination[HOLDER] = 2;
    for (const viewer of s.players.filter((p) => p.id !== HOLDER)) {
      const seen = viewFor(s, viewer.id).players.find((o) => o.id === HOLDER)!.contamination;
      expect(seen !== undefined, viewer.id).toBe(allowed(MARK_VISIBILITY.contamination, viewer));
    }
  });

  it("satiety is private: no other player's view carries it", () => {
    const s = ship();
    for (const viewer of s.players.filter((p) => p.id !== HOLDER)) {
      expect(Object.keys(viewFor(s, viewer.id).players.find((o) => o.id === HOLDER)!)).not.toContain("satiety");
    }
    expect(viewFor(s, HOLDER).you.satiety).toBeDefined();
  });
});

/** How to put each mark on an item, and how to read it back from a view of that item. */
const ITEM_MARKS: Record<Exclude<MarkId, "contamination" | "satiety">, { item: Partial<ItemState>; shows: (v: ItemView) => boolean }> = {
  owner: { item: { type: "blaster", owner: HOLDER }, shows: (v) => v.owner === HOLDER },
  broken: { item: { type: "blaster", broken: true }, shows: (v) => v.broken === true },
  installed: { item: { type: "input_tube", installed: true }, shows: (v) => v.installed === true },
  // Heavy, critical and customized come from the type, which every view carries.
  heavy: { item: { type: "blaster" }, shows: (v) => v.type === "blaster" },
  critical: { item: { type: "blaster" }, shows: (v) => v.type === "blaster" },
  customized: { item: { type: "blaster" }, shows: (v) => v.type === "blaster" },
  rebelBlaster: { item: { type: "rebel_blaster" }, shows: (v) => v.type === "rebel_blaster" },
  charges: { item: { type: "blaster", charges: 2 }, shows: (v) => v.charges === 2 },
  young: { item: { type: "tree_pot", plant: { species: "fruit_banana", age: 1, thirst: 0, sick: false } }, shows: (v) => v.plant?.age === 1 },
  thirsty: { item: { type: "tree_pot", plant: { species: "fruit_banana", age: null, thirst: 1, sick: false } }, shows: (v) => v.plant?.thirst === 1 },
  dried: { item: { type: "tree_pot", plant: { species: "fruit_banana", age: null, thirst: 2, sick: false } }, shows: (v) => v.plant?.thirst === 2 },
  noOxygen: { item: { type: "tree_pot", plant: { species: "fruit_banana", age: null, thirst: 0, sick: false } }, shows: (v) => v.plant?.outsideGarden === true },
  sick: { item: { type: "tree_pot", plant: { species: "fruit_banana", age: null, thirst: 0, sick: true } }, shows: (v) => v.plant?.sick === true },
  spoil: { item: { type: "cooked_ration", spoil: "hazardous" }, shows: (v) => v.spoil === "hazardous" },
  spores: { item: { type: "cooked_ration", spores: 1 }, shows: (v) => v.spores === 1 },
  mush: { item: { type: CAT_ITEM, mush: true }, shows: (v) => v.mush === true },
  jelly: { item: { type: "blaster", jelly: 2 }, shows: (v) => v.jelly === 2 },
  shield: { item: { type: "blaster", shield: 5 }, shows: (v) => v.shield === 5 },
  seen: { item: { type: "blaster", watchedBy: [HOLDER] }, shows: (v) => v.seen === true },
  hidden: { item: { type: "blaster", hiddenBy: HOLDER }, shows: (v) => v.hidden === true },
};

describe("item mark visibility tags match the view (#603)", () => {
  for (const [mark, { item, shows }] of Object.entries(ITEM_MARKS)) {
    it(`${mark} reaches exactly the viewers its tags name`, () => {
      const s = ship();
      s.items.push({ id: "item-mark", type: "blaster", at: { kind: "room", id: ROOM }, ...item });
      for (const viewer of s.players) {
        const seen = viewFor(s, viewer.id).roomItems.find((i) => i.id === "item-mark");
        expect(seen !== undefined && shows(seen), `${mark} seen by ${viewer.id}`).toBe(allowed(MARK_VISIBILITY[mark as MarkId], viewer));
      }
    });
  }
});
