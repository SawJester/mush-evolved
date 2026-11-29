import i18next from "i18next";
import { SOMEONE } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { logGenderContext } from "../../src/i18n/logContext.ts";

describe("logGenderContext (#505)", () => {
  it("uses the actor's gender", () => {
    expect(logGenderContext("entered", { name: "paola" })).toBe("female");
    expect(logGenderContext("entered", { name: "chao", target: "paola" })).toBe("male");
  });

  it("gives no context for a masked actor, an unknown character, or a line without one", () => {
    expect(logGenderContext("entered", { name: SOMEONE })).toBeUndefined();
    expect(logGenderContext("entered", { name: "andie" })).toBeUndefined();
    expect(logGenderContext("fireStarted", { room: "bridge" })).toBeUndefined();
  });

  it("uses the target's gender for TARGET_AGREEMENT_KEYS (#508)", () => {
    expect(logGenderContext("KNIFE_INSTAGIB_BLED", { name: "chao", target: "paola" })).toBe("female");
    expect(logGenderContext("NATAMY_RIFLE_HEADSHOT_2", { name: "paola", target: "chao" })).toBe("male");
    expect(logGenderContext("LIZARO_JUNGLE_HEADSHOT_2", { name: "chao", target: "paola" })).toBe("female");
    expect(logGenderContext("thrownIn", { target: "paola", room: "bridge" })).toBe("female");
    expect(logGenderContext("thrownIn", { target: "chao", room: "bridge" })).toBe("male");
    expect(logGenderContext("ROCKET_LAUNCHER_CRITICAL_3_RANDOM_WOUNDS_2_ITEMS", { name: "chao", target: "andie" })).toBeUndefined();
    expect(logGenderContext("NATAMY_RIFLE_BREAK_WEAPON", { name: "chao", target: SOMEONE })).toBeUndefined();
  });

  it("gives a pair line the female context only when both are women (#506)", () => {
    expect(logGenderContext("dttDone", { name: "paola", target: "chun" })).toBe("female");
    expect(logGenderContext("dttDone", { name: "paola", target: "chao" })).toBeUndefined();
    expect(logGenderContext("dttDone", { name: "chao", target: "terrence" })).toBeUndefined();
    expect(logGenderContext("dttDone", { name: "paola", target: "andie" })).toBeUndefined();
  });

  it("falls back to the plain, gender-free key when a variant is missing", async () => {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: "fr",
      interpolation: { escapeValue: false },
      resources: { fr: { translation: { entered: "{{name}} fait son entrée.", entered_female: "{{name}} est entrée." } } },
    });
    const line = (name: string, given: string) => i18n.t("entered", { name: given, context: logGenderContext("entered", { name }) });
    expect(line("paola", "Paola")).toBe("Paola est entrée.");
    expect(line("chao", "Chao")).toBe("Chao fait son entrée.");
    expect(line(SOMEONE, "quelqu'un")).toBe("quelqu'un fait son entrée.");
  });
});
