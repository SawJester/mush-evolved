import { describe, expect, it } from "vitest";
import { ACTIONS, actionVisibility } from "../src/actions.ts";
import { attackWithHeldWeapon } from "../src/actions/attack.ts";
import { addDisease, sneeze } from "../src/diseases.ts";
import { cycleChanged, enteredRoom } from "../src/modifiers.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, option, player, testConfig } from "./support.ts";

const config = testConfig();

/** p0 is a Mush with Bacteriophilia, p1 a human beside them on the bridge, p2 a human elsewhere. */
function ship(): GameState {
  const s = createGame(makeSeats(3), config, 11);
  const [p0, p1, p2] = [player(s, "p0"), player(s, "p1"), player(s, "p2")];
  p0.role = "mush";
  p0.mushSkills = ["bacterial_contact"];
  p1.role = p2.role = "human";
  p0.room = p1.room = "BRIDGE";
  p2.room = "MEDLAB";
  return s;
}

const dirty = (s: GameState, id: string) => player(s, id).statuses.includes("dirty");

describe("Bacteriophilia's symptom switch (owner, 2026-12-03)", () => {
  it("is offered only to a Mush with the skill: free, instant, private, and kept out of the action history", () => {
    const s = ship();
    expect(option(s, "p1", { type: "hide_symptoms" })).toBeUndefined();
    expect(applyAction(s, "p1", { type: "hide_symptoms" }).ok).toBe(false);
    player(s, "p0").mushSkills = [];
    expect(option(s, "p0", { type: "hide_symptoms" })).toBeUndefined();
    const t = ship();
    expect(option(t, "p0", { type: "hide_symptoms" })?.cost).toEqual({ ap: 0, mp: 0 });
    expect(option(t, "p0", { type: "show_symptoms" })).toBeUndefined(); // symptoms start on
    for (const type of ["hide_symptoms", "show_symptoms"] as const) {
      expect(ACTIONS[type].timed).toBe(false);
      expect(ACTIONS[type].recorded).toBe(false);
      expect(actionVisibility(type)).toBe("private");
    }
  });

  it("hides and shows again; only the Mush sees the status and the log line, and the history never has it", () => {
    const s = ship();
    const history = [...player(s, "p0").history];
    const hidden = mustApply(s, "p0", { type: "hide_symptoms" });
    expect(player(hidden, "p0").statuses).toContain("hidden_symptoms");
    expect(player(hidden, "p0").history).toEqual(history);
    expect(viewFor(hidden, "p0").log.at(-1)?.key).toBe("hidSymptoms");
    expect(option(hidden, "p0", { type: "hide_symptoms" })).toBeUndefined();
    for (const id of ["p1", "p2"]) {
      const json = JSON.stringify(viewFor(hidden, id));
      expect(json).not.toContain("hidden_symptoms");
      expect(json).not.toContain("hidSymptoms");
    }
    const shown = mustApply(hidden, "p0", { type: "show_symptoms" });
    expect(player(shown, "p0").statuses).not.toContain("hidden_symptoms");
    expect(player(shown, "p0").history).toEqual(history);
    expect(viewFor(shown, "p0").log.at(-1)?.key).toBe("showedSymptoms");
    expect(JSON.stringify(viewFor(shown, "p1"))).not.toContain("showedSymptoms");
  });

  it("switches off the special logs too", () => {
    const s = ship();
    sneeze(s, player(s, "p0"));
    expect(s.log.filter((e) => e.key === "sneezes")).toHaveLength(1);
    const hidden = mustApply(s, "p0", { type: "hide_symptoms" });
    sneeze(hidden, player(hidden, "p0"));
    expect(hidden.log.filter((e) => e.key === "sneezes")).toHaveLength(1);
  });

  it("is cleared when the Mush resets their skills, so a re-picked Bacteriophilia starts with symptoms on", () => {
    const s = mustApply(ship(), "p0", { type: "hide_symptoms" });
    player(s, "p0").mushSkills.push("epigenetics");
    const reset = mustApply(s, "p0", { type: "reset_skills" });
    expect(player(reset, "p0").statuses).not.toContain("hidden_symptoms");
  });
});

describe("dirt and weapon symptoms on a Bacteriophilia Mush", () => {
  it("Gastroenteritis makes them dirty at each cycle change while symptoms show, never a plain Mush or one hiding them", () => {
    for (const [skill, hide, expected] of [[true, false, true], [false, false, false], [true, true, false]] as const) {
      const s = ship();
      const mush = player(s, "p0");
      if (!skill) mush.mushSkills = [];
      if (hide) mush.statuses.push("hidden_symptoms");
      addDisease(s, mush, "gastroenteritis_disease");
      const mp = mush.mp;
      cycleChanged(s);
      expect(dirty(s, "p0")).toBe(expected);
      expect(mush.mp).toBe(mp); // the stat effects still spare a Mush
    }
  });

  it("Fungal infection makes its carrier dirty at each cycle change, human or Bacteriophilia Mush", () => {
    const s = ship();
    addDisease(s, player(s, "p0"), "fungal_infection_disease");
    addDisease(s, player(s, "p2"), "fungal_infection_disease");
    cycleChanged(s);
    expect(dirty(s, "p0")).toBe(true);
    expect(dirty(s, "p2")).toBe(true);
  });

  it("Space rabies makes them attack with a carried weapon on entering a room, unless symptoms are hidden", () => {
    for (const hide of [false, true]) {
      const s = ship();
      const mush = player(s, "p0");
      if (hide) mush.statuses.push("hidden_symptoms");
      addDisease(s, mush, "space_rabies_disease");
      s.items.push({ id: "test-knife", type: "knife", at: { kind: "player", id: "p0" } });
      const before = s.log.length;
      // 50 entries make the 16% roll certain enough to see.
      for (let i = 0; i < 50 && player(s, "p1").alive; i++) enteredRoom(s, mush, { attackWithHeldWeapon });
      const attacked = s.log.slice(before).some((e) => e.params?.name === mush.character && e.params?.item === "knife");
      expect(attacked).toBe(!hide);
    }
  });
});
