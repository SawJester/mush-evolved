import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, SHIP_ROOMS } from "../src/config.ts";
import { callRebel } from "../src/comms.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { doorCount, roomsWith } from "../src/situation.ts";
import { TIP_EAT_AFTER_CYCLES, TIP_HURT_HP, TIP_PROJECTS_OFFERED, TIP_REST_AP, tipsFor, type TipId } from "../src/tips.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const config = testConfig();

/** p0 in the Laboratory with full points and nothing wrong, so only the welcome tip applies. */
function ship(change: (s: GameState) => void = () => {}): GameState {
  const s = createGame(makeSeats(3), config, 3);
  const p = player(s, "p0");
  p.room = "LABORATORY";
  p.satiety = 3;
  p.satietyZeroSince = null;
  change(s);
  return s;
}
const tips = (s: GameState) => tipsFor(viewFor(s, "p0"));
const ids = (s: GameState): TipId[] => tips(s).map((t) => t.id);
const tip = (s: GameState, id: TipId) => tips(s).find((t) => t.id === id);

describe("tips", () => {
  it("shows only the welcome tip to someone with nothing wrong", () => {
    expect(ids(ship())).toEqual(["welcome"]);
  });

  it("mentions End cycle only where it is offered", () => {
    expect(tip(ship(), "welcome")!.endCycle).toBe(false);
    expect(tip(ship((s) => (s.config.manualCycles = true)), "welcome")!.endCycle).toBe(true);
  });

  it("shows none to the dead or once the game is over", () => {
    expect(ids(ship((s) => (player(s, "p0").alive = false)))).toEqual([]);
    expect(ids(ship((s) => (s.phase = "ended")))).toEqual([]);
  });

  it("explains discarded projects only in NERON's core's window, with a full batch on offer", () => {
    expect(TIP_PROJECTS_OFFERED).toBe(DEFAULT_CONFIG.project.offerCount);
    const s = ship();
    player(s, "p0").room = "NEXUS_ROOM";
    const view = viewFor(s, "p0");
    const shown = (count: number, terminal?: string) => {
      const projects = Object.fromEntries(Object.entries(view.relay.projects).slice(0, count));
      expect(Object.keys(projects)).toHaveLength(count);
      return tipsFor({ ...view, relay: { ...view.relay, projects } }, terminal).some((t) => t.id === "neronProjects");
    };
    expect(shown(3, "NERON_CORE")).toBe(true);
    expect(shown(2, "NERON_CORE")).toBe(false);
    expect(shown(3)).toBe(false);
    expect(shown(3, "ASTRO_TERMINAL")).toBe(false);
  });

  it("explains the link with Sol only in the Com center's window, while the link is down", () => {
    const shown = (linked: boolean, terminal?: string) => {
      const view = viewFor(ship((s) => (s.comms.linked = linked)), "p0");
      return tipsFor(view, terminal).some((t) => t.id === "solLink");
    };
    expect(shown(false, "COM_CENTER")).toBe(true);
    expect(shown(true, "COM_CENTER")).toBe(false);
    expect(shown(false)).toBe(false);
    expect(shown(false, "NERON_CORE")).toBe(false);
  });

  describe("a transmitting rebel base", () => {
    /** p0, the Comms Officer, and p1 at the Com center, with only Wolf transmitting. */
    function calling(change: (s: GameState) => void = () => {}): GameState {
      return ship((s) => {
        for (const id of ["p0", "p1"]) player(s, id).room = "COMMAND_CENTER";
        s.titles.comms_officer = "p0";
        s.comms.linked = true;
        s.signals.list = [];
        const wolf = callRebel(s, "WOLF");
        wolf.endsAt = s.cycle + 5;
        wolf.rebel!.progress = 40;
        change(s);
      });
    }
    const first = (s: GameState, id = "p0", terminal: string | undefined = "COM_CENTER") => tipsFor(viewFor(s, id), terminal)[0]!;

    it("comes first in the Com center's window, with the base, its progress and the time left", () => {
      expect(first(calling())).toEqual({ id: "rebelSignal", rebel: { base: "WOLF", progress: 40, cyclesLeft: 5, linked: true } });
      expect(tipsFor(viewFor(calling(), "p0")).some((t) => t.id === "rebelSignal")).toBe(false);
    });

    it("comes before the Sol tip while the link is down, and says so", () => {
      const s = calling((s) => (s.comms.linked = false));
      expect(first(s)).toMatchObject({ id: "rebelSignal", rebel: { linked: false } });
    });

    it("names the base lost soonest when several transmit", () => {
      const s = calling((s) => (callRebel(s, "SIRIUS").endsAt = s.cycle + 2));
      expect(first(s).rebel!.base).toBe("SIRIUS");
    });

    it("is only for someone with Comms Officer access", () => {
      expect(first(calling(), "p1").id).not.toBe("rebelSignal");
    });

    it("ends once the signal is decoded or lost", () => {
      for (const status of ["reached", "lost"] as const) {
        const s = calling((s) => (s.signals.list[0]!.status = status));
        expect(first(s).id).not.toBe("rebelSignal");
      }
    });
  });

  it("points a tired player at the nearest bed, only at or under the AP line and out of bed", () => {
    const tired = ship((s) => (player(s, "p0").ap = TIP_REST_AP));
    const rest = tip(tired, "rest")!;
    const view = viewFor(tired, "p0");
    expect(rest.room).toBe(roomsWith(view, ["BED"])[0]);
    expect(rest.doors).toBe(doorCount(view, rest.room!));
    expect(tip(ship((s) => (player(s, "p0").ap = TIP_REST_AP + 1)), "rest")).toBeUndefined();
    expect(tip(ship((s) => Object.assign(player(s, "p0"), { ap: 0, lyingIn: "bed" })), "rest")).toBeUndefined();
  });

  it("explains AP-to-MP conversion when out of MP", () => {
    expect(tip(ship((s) => (player(s, "p0").mp = 0)), "noMp")).toEqual({ id: "noMp" });
    expect(tip(ship(), "noMp")).toBeUndefined();
  });

  it("sends the hungry, or long unfed, to the Refectory, but not the full nor a Mush", () => {
    const unfed = (cycles: number, role: "human" | "mush" = "human") => ship((s) => Object.assign(player(s, "p0"), { role, satiety: 0, satietyZeroSince: s.cycle - cycles }));
    expect(tip(unfed(TIP_EAT_AFTER_CYCLES), "eat")!.room).toBe("REFECTORY");
    // Even from the garden, where fruit grows: the tip only ever names the Refectory.
    const inGarden = unfed(TIP_EAT_AFTER_CYCLES);
    player(inGarden, "p0").room = inGarden.config.botany.gardenRoom;
    expect(tip(inGarden, "eat")!.room).toBe("REFECTORY");
    expect(tip(unfed(TIP_EAT_AFTER_CYCLES - 1), "eat")).toBeUndefined();
    expect(tip(ship((s) => (player(s, "p0").satiety = 10)), "eat")).toBeUndefined();
    // Mush count empty cycles too (for their satiety card) but never get hungry.
    expect(tip(unfed(TIP_EAT_AFTER_CYCLES, "mush"), "eat")).toBeUndefined();
  });

  it("sends the hurt to the Sick Bay, at or under the HP line", () => {
    expect(tip(ship((s) => (player(s, "p0").hp = TIP_HURT_HP)), "hurt")!.room).toBe("SICK_BAY");
    expect(tip(ship((s) => (player(s, "p0").hp = TIP_HURT_HP + 1)), "hurt")).toBeUndefined();
  });

  it("says where the shower is only once dirt refuses an action here", () => {
    // Dirty in the Laboratory, where research refuses dirty players.
    const dirty = ship((s) => player(s, "p0").statuses.push("dirty"));
    expect(viewFor(dirty, "p0").actions.some((o) => o.lacks.includes("clean"))).toBe(true);
    expect(tip(dirty, "dirty")!.room).toBe(roomsWith(viewFor(dirty, "p0"), ["SHOWER"])[0]);
    // Dirty in a room with no equipment, where nothing refuses it: no tip.
    const bare = SHIP_ROOMS.find((r) => r.equipment.length === 0)!.id;
    expect(tip(ship((s) => Object.assign(player(s, "p0"), { room: bare, statuses: ["dirty"] })), "dirty")).toBeUndefined();
  });

  it("points at the nearest turret while hunters attack, before every other tip", () => {
    const attacked = ship((s) => {
      s.hunters.list.push({ id: "h1", hp: 6, hitChance: 0.5, target: null, type: "hunter", countdown: null });
      player(s, "p0").hp = 1;
    });
    expect(ids(attacked).slice(0, 2)).toEqual(["hunters", "hurt"]);
    expect(tip(attacked, "hunters")!.room).toBeDefined();
  });

  it("mentions piloting on the hunters tip only when Pilot is available or taken", () => {
    const attacked = (change: (s: GameState) => void) =>
      ship((s) => {
        s.hunters.list.push({ id: "h1", hp: 6, hitChance: 0.5, target: null, type: "hunter", countdown: null });
        change(s);
      });

    // Character with Pilot in their pool and a free slot: pilot is true, room is nearest turret, and patrolRoom is nearest bay.
    const available = attacked((s) => {
      player(s, "p0").character = "frieda";
      player(s, "p0").room = "SPACESHIP_BAY_A";
    });
    const availTip = tip(available, "hunters")!;
    expect(availTip.pilot).toBe(true);
    expect(availTip.room).toBe(roomsWith(viewFor(available, "p0"), ["TURRET_COMMAND"])[0]);
    expect(availTip.doors).toBeGreaterThan(0);
    expect(availTip.patrolRoom).toBe("SPACESHIP_BAY_A");
    expect(availTip.patrolDoors).toBe(0);

    // Once all 3 skill slots are full without Pilot, it is no longer available and no patrol bay is included.
    const slotsFull = attacked((s) => {
      player(s, "p0").character = "frieda";
      player(s, "p0").skills = ["astrophysician", "survival", "computer"];
      player(s, "p0").room = "SPACESHIP_BAY_A";
    });
    expect(tip(slotsFull, "hunters")!.pilot).toBe(false);
    expect(tip(slotsFull, "hunters")!.patrolRoom).toBeUndefined();
    expect(tip(slotsFull, "hunters")!.room).not.toBe("SPACESHIP_BAY_A");

    // With Pilot taken (even with all slots full), pilot is true and patrolRoom is set.
    const taken = attacked((s) => {
      player(s, "p0").character = "frieda";
      player(s, "p0").skills = ["pilot", "survival", "computer"];
    });
    expect(tip(taken, "hunters")!.pilot).toBe(true);
    expect(tip(taken, "hunters")!.patrolRoom).toBeDefined();

    // Character without Pilot in their pool: false unless learned via bookSkill or anySkill cheat with a free slot.
    const noPilot = attacked((s) => {
      player(s, "p0").character = "chao";
    });
    expect(tip(noPilot, "hunters")!.pilot).toBe(false);
    expect(tip(noPilot, "hunters")!.patrolRoom).toBeUndefined();

    const bookPilot = attacked((s) => {
      player(s, "p0").character = "chao";
      player(s, "p0").bookSkill = "pilot";
    });
    expect(tip(bookPilot, "hunters")!.pilot).toBe(true);
    expect(tip(bookPilot, "hunters")!.patrolRoom).toBeDefined();

    const cheatPilot = attacked((s) => {
      player(s, "p0").character = "chao";
      player(s, "p0").cheats = ["anySkill"];
    });
    expect(tip(cheatPilot, "hunters")!.pilot).toBe(true);
    expect(tip(cheatPilot, "hunters")!.patrolRoom).toBeDefined();
  });

  it("names the room the player is in with 0 doors", () => {
    const here = ship((s) => Object.assign(player(s, "p0"), { room: "SICK_BAY", hp: 1 }));
    expect(tip(here, "hurt")).toEqual({ id: "hurt", room: "SICK_BAY", doors: 0 });
  });

  it("reminds a player in the Icarus Bay to board the Icarus while orbiting an unexplored planet", () => {
    const orbiting = (change: (s: GameState) => void = () => {}) =>
      ship((s) => {
        player(s, "p0").room = s.config.expedition.room;
        s.planets.p1 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: [{ tag: "OXYGEN", known: false }] }];
        s.navigation.orbit = "planet-1";
        change(s);
      });

    expect(tip(orbiting(), "boardIcarus")).toEqual({ id: "boardIcarus" });
    // Ranks ahead of low AP / no MP so someone who just walked to the bay still sees it.
    expect(ids(orbiting((s) => Object.assign(player(s, "p0"), { ap: 0, mp: 0 })))[0]).toBe("boardIcarus");
    // Gone once aboard, on a fully explored planet, outside the bay, or out of orbit.
    expect(tip(orbiting((s) => (player(s, "p0").boardedIcarus = true)), "boardIcarus")).toBeUndefined();
    expect(tip(orbiting((s) => (s.planets.p1![0]!.sectors[0]!.explored = true)), "boardIcarus")).toBeUndefined();
    expect(tip(orbiting((s) => (player(s, "p0").room = "LABORATORY")), "boardIcarus")).toBeUndefined();
    expect(tip(orbiting((s) => (s.navigation.orbit = null)), "boardIcarus")).toBeUndefined();
  });

  it("reminds a player in the Icarus Bay to carry a working spacesuit on an oxygenless unexplored planet", () => {
    const orbiting = (change: (s: GameState) => void = () => {}) =>
      ship((s) => {
        player(s, "p0").room = s.config.expedition.room;
        s.planets.p1 = [{ id: "planet-1", name: "Manchema", direction: "east", distance: 5, sectors: [{ tag: "DESERT", known: false }] }];
        s.navigation.orbit = "planet-1";
        change(s);
      });

    // No spacesuit on an oxygenless planet: spacesuit tip shows, not boardIcarus.
    expect(tip(orbiting(), "spacesuit")).toEqual({ id: "spacesuit" });
    expect(tip(orbiting(), "boardIcarus")).toBeUndefined();
    // A broken spacesuit still needs a working one.
    expect(
      tip(
        orbiting((s) => s.items.push({ id: "suit-1", type: "space_suit", broken: true, at: { kind: "player", id: "p0" } })),
        "spacesuit",
      ),
    ).toEqual({ id: "spacesuit" });
    // Carrying a working spacesuit switches to boardIcarus.
    const suited = orbiting((s) => s.items.push({ id: "suit-1", type: "space_suit", at: { kind: "player", id: "p0" } }));
    expect(tip(suited, "spacesuit")).toBeUndefined();
    expect(tip(suited, "boardIcarus")).toEqual({ id: "boardIcarus" });
    // Gone on an oxygen planet, a fully explored planet, a lost Icarus, outside the bay, or out of orbit.
    expect(tip(orbiting((s) => (s.planets.p1![0]!.sectors[0]!.tag = "OXYGEN")), "spacesuit")).toBeUndefined();
    expect(tip(orbiting((s) => (s.planets.p1![0]!.sectors[0]!.explored = true)), "spacesuit")).toBeUndefined();
    expect(tip(orbiting((s) => (s.icarusLost = true)), "spacesuit")).toBeUndefined();
    expect(tip(orbiting((s) => (player(s, "p0").room = "LABORATORY")), "spacesuit")).toBeUndefined();
    expect(tip(orbiting((s) => (s.navigation.orbit = null)), "spacesuit")).toBeUndefined();
  });
  it("explains fuel by a fuel tank: exact distance in deep space, 1 fuel in orbit", () => {
    const byTank = (change: (s: GameState) => void = () => {}) =>
      ship((s) => {
        player(s, "p0").room = "STORAGE_A_1";
        change(s);
      });
    const orbit = (s: GameState) => {
      s.planets.p1 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: [{ tag: "OXYGEN", known: false }] }];
      s.navigation.orbit = "planet-1";
    };

    expect(tip(byTank(), "fuelTravel")).toEqual({ id: "fuelTravel" });
    expect(tip(byTank(), "fuelLeaveOrbit")).toBeUndefined();
    expect(tip(byTank(orbit), "fuelLeaveOrbit")).toEqual({ id: "fuelLeaveOrbit" });
    expect(tip(byTank(orbit), "fuelTravel")).toBeUndefined();
    // Neither away from a fuel tank.
    expect(ids(ship()).filter((id) => id.startsWith("fuel"))).toEqual([]);
    expect(ids(ship(orbit)).filter((id) => id.startsWith("fuel"))).toEqual([]);
  });
});
