import shipPlan from "@mush2/assets/derived/ship-plan.json";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, SHIP_ROOMS } from "../src/config.ts";
import { DRUG_ITEMS } from "../src/itemIds.ts";
import { createGame } from "../src/rules.ts";
import { wikiRoomsUrl, wikiRoomUrl } from "../src/wiki.ts";
import { wikiEquipmentPage, wikiEquipmentTypes, wikiItemPage } from "../src/wikiCatalog.ts";
import { WIKI_ROOMS, wikiEquipmentRooms, wikiRoomFacts } from "../src/wikiRooms.ts";
import { makeSeats } from "./support.ts";

const facts = (room: string) => wikiRoomFacts(DEFAULT_CONFIG, room);

describe("wiki room pages (#850)", () => {
  it("has a page and a shape on the ship plan for each of the 27 rooms, and no other", () => {
    expect(WIKI_ROOMS).toHaveLength(27);
    expect([...WIKI_ROOMS].sort()).toEqual(SHIP_ROOMS.map((r) => r.id).sort());
    expect(shipPlan.rooms.map((r) => r.id).sort()).toEqual([...WIKI_ROOMS].sort());
    expect(wikiRoomUrl("fr", "SICK_BAY")).toBe("/wiki/fr/rooms/sick_bay/");
    expect(wikiRoomsUrl("de")).toBe("/wiki/en/rooms/");
  });

  it("links doors both ways, only between rooms with a page, as the plan draws them", () => {
    const pairs = new Set(shipPlan.doors.map((d) => [...d.rooms].sort().join("|")));
    for (const room of WIKI_ROOMS) {
      for (const to of facts(room).doors) {
        expect(WIKI_ROOMS).toContain(to);
        expect(facts(to).doors).toContain(room);
        expect(pairs).toContain([room, to].sort().join("|"));
      }
    }
  });

  it("has a page to link for all its equipment and items, but the Mad Kube, which does nothing yet", () => {
    for (const room of WIKI_ROOMS) {
      for (const { type } of facts(room).equipment) expect(wikiEquipmentPage("en", type), type).toBeDefined();
    }
    const unlinked = WIKI_ROOMS.flatMap((room) => facts(room).items.filter((item) => !wikiItemPage("en", item)).map((item) => item.type));
    expect(unlinked).toEqual(["mad_kube"]);
  });

  it("counts what a room holds, and says which equipment starts broken", () => {
    expect(facts("BEDROOM_A").equipment).toContainEqual({ type: "BED", count: 3, startsBroken: false });
    expect(facts("REFECTORY").items).toContainEqual({ type: "uncooked_ration", count: 32 });
    expect(facts("HYDROPONIC_CENTER").items).toEqual([
      { type: "tree_pot", count: 1 },
      { type: "tree_pot", plant: { species: "fruit_banana" }, count: 2 },
    ]);
    const broken = WIKI_ROOMS.flatMap((room) => facts(room).equipment.filter((e) => e.startsBroken).map((e) => `${room}:${e.type}`));
    expect(broken.sort()).toEqual(["HYDROPONIC_CENTER:PLANT_CONTROLLER", "MOTOR_ROOM:PLASMA_SHIELD"]);
  });

  it("never names a random item, storage or drug: only the Medlab's drug count", () => {
    expect(facts("SICK_BAY")).toMatchObject({ items: [{ type: "bandage", count: 2 }], drugs: 12 });
    for (const room of DEFAULT_CONFIG.snoop.rooms.filter((r) => r !== "STORAGE_FRONT")) expect(facts(room).items).toEqual([]);
    for (const room of WIKI_ROOMS) for (const { type } of facts(room).items) expect(DRUG_ITEMS as readonly string[]).not.toContain(type);
  });

  it("matches the ship of every game, whatever the seed", () => {
    for (const seed of [1, 2]) {
      const state = createGame(makeSeats(4), DEFAULT_CONFIG, seed);
      for (const room of WIKI_ROOMS) {
        const f = facts(room);
        for (const e of f.equipment) {
          const there = state.equipment[room]!.filter((x) => x.type === e.type);
          expect(there).toHaveLength(e.count);
          expect(there.every((x) => (x.broken ?? false) === e.startsBroken)).toBe(true);
        }
        expect(state.equipment[room]).toHaveLength(f.equipment.reduce((n, e) => n + e.count, 0));
        const here = state.items.filter((i) => i.at.kind === "room" && i.at.id === room);
        for (const item of f.items) {
          expect(here.filter((i) => i.type === item.type && i.plant?.species === item.plant?.species).length).toBeGreaterThanOrEqual(item.count);
        }
        expect(here.filter((i) => (DRUG_ITEMS as readonly string[]).includes(i.type))).toHaveLength(f.drugs);
      }
    }
  });

  it("gives each equipment type the same rooms and counts as the room pages do (#903)", () => {
    for (const type of wikiEquipmentTypes()) {
      const listed = WIKI_ROOMS.flatMap((room) => facts(room).equipment.filter((e) => e.type === type).map(({ count }) => ({ room, count })));
      expect(wikiEquipmentRooms(DEFAULT_CONFIG, type), type).toEqual(listed);
    }
    expect(wikiEquipmentRooms(DEFAULT_CONFIG, "BED").map((r) => r.room).sort()).toEqual(["BEDROOM_A", "BEDROOM_B", "SICK_BAY"]);
    expect(wikiEquipmentRooms(DEFAULT_CONFIG, "SOFA")).toEqual([]);
  });
});
