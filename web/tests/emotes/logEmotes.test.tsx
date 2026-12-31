// @vitest-environment jsdom
//
// Emotes in log lines (#521): only the translation string's own `:tokens:` draw, never a param's.

import { renderHook } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emoteFor } from "../../src/emotes/emotes.ts";
import { LogText } from "../../src/emotes/LogText.tsx";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
import { useNames } from "../../src/i18n/names.ts";
import en from "../../src/locales/en/game.json" with { type: "json" };
import es from "../../src/locales/es/game.json" with { type: "json" };
import fr from "../../src/locales/fr/game.json" with { type: "json" };

await loadGameLocale();

const html = (entry: Parameters<typeof LogText>[0]["entry"]) => renderToStaticMarkup(<LogText entry={entry} />);
const emotes = (out: string) => [...out.matchAll(/data-emote="([a-z_]+)"/g)].map((m) => m[1]);
const templateTokens = (text: string) => [...text.matchAll(/:([a-z0-9_]{2,32}):/g)].map((m) => m[1]!);

describe("log line emotes", () => {
  it("draws a template :ap: as the icon and a param's :mush: as text", async () => {
    await i18n.changeLanguage("en");
    i18n.addResource("en", "translation", "logEvent.emoteTest", "{{cat}} hands you 2 :ap:.");
    const out = html({ key: "emoteTest", params: { cat: "Mr :mush: :ap:" } });
    expect(emotes(out)).toEqual(["ap"]);
    expect(out).toContain("<strong>Mr :mush: :ap:</strong> the Cat hands you 2 <img");
  });

  it("bolds player and item names without bolding rooms, equipment or plain text", async () => {
    await i18n.changeLanguage("en");
    expect(html({ key: "pickedUp", params: { name: "chun", item: "wrench" } })).toBe(
      "<strong>Chun</strong> picked up the <strong>Adjustable Wrench</strong>.",
    );
    expect(html({ key: "left", params: { name: "chun", room: "COMMAND_CENTER" } })).toBe(
      "<strong>Chun</strong> left for Bridge.",
    );
    expect(html({ key: "tookFrom", params: { name: "chun", item: "wrench", equipment: "SUPERKUBE" } })).toBe(
      "<strong>Chun</strong> took a <strong>Adjustable Wrench</strong> from the Superkube.",
    );
    expect(html({ key: "accommodationOffered", params: { name: "chun", target: "paola" } })).toBe(
      "<strong>Chun</strong> offered to push <strong>Paola</strong>&#x27;s wheelchair.",
    );
    expect(html({ key: "jettisoned", params: { name: "chun", body: "chao" } })).toBe(
      "<strong>Chun</strong> jettisoned the body of <strong>Chao</strong>.",
    );
    expect(html({ key: "wateredNamedPlant", params: { name: "chun", plant: "Fernie" } })).toBe(
      "<strong>Chun</strong> lovingly waters <strong>Fernie</strong>.",
    );
    expect(html({ key: "catLeft", params: { room: "COMMAND_CENTER" } })).toBe(
      "<strong>Schrödinger</strong> the Cat left for: Bridge.",
    );
    expect(html({ key: "droneRepairedItem", params: { drone: "Robbie", serial: 42, item: "wrench" } })).toBe(
      "<strong>Robbie #42</strong> the Support Drone&#x27;s latest attempt to repair the <strong>Adjustable Wrench</strong> paid off.",
    );
    // Examine's flavour text (#574) is plain text after the line, and nothing when the type has none or the entry predates it.
    expect(html({ key: "examineItem", params: { item: "wrench", flavour: "items.wrench" } })).toBe(
      "You examine the <strong>Adjustable Wrench</strong>. An adjustable wrench, for repairing valves, turrets and so on. In short, anything that can be repaired.",
    );
    expect(html({ key: "examineItem", params: { item: "drug_0", flavour: "items.drug" } })).toBe("You examine the <strong>Twinoid</strong>.");
    expect(html({ key: "examineItem", params: { item: "wrench" } })).toBe("You examine the <strong>Adjustable Wrench</strong>.");
    expect(html({ key: "pickedUp", params: { name: "someone", item: "wrench" } })).toBe(
      "<strong>Someone</strong> picked up the <strong>Adjustable Wrench</strong>.",
    );
    expect(html({ key: "delogged", maskedActor: "chao" })).toContain("(<strong>Chao</strong> wiped NERON&#x27;s memory.)");
    expect(html({ key: "assaySpoiled", params: { research: "mycology", count: 2, tested: "chun:1,paola:1", spoiled: 1, spoiledBy: "chao:1" } })).toContain(
      "(<strong>Chun</strong> ×1, <strong>Paola</strong> ×1), 1 spoiled (<strong>Chao</strong> ×1).",
    );
    const { result } = renderHook(() => useNames());
    expect(result.current.logLine({ key: "pickedUp", params: { name: "chun", item: "wrench" } })).toBe(
      "Chun picked up the Adjustable Wrench.",
    );
  });

  it("names an emote in the plain-text line the announcer reads", async () => {
    await i18n.changeLanguage("en");
    const { result } = renderHook(() => useNames());
    expect(result.current.logLine({ key: "gainAp", params: { amount: 2 } })).toBe(`You gain 2 ${i18n.t("stat.name.ap")}.`);
  });

  it.each(["en", "fr", "es"])("shows the AP, MP, HP and morale icons in the %s stat lines", async (lng) => {
    await i18n.changeLanguage(lng);
    for (const [key, token] of [
      ["gainAp", "ap"],
      ["loseAp", "ap"],
      ["gainMp", "mp"],
      ["loseMp", "mp"],
      ["gainHp", "hp"],
      ["loseHp", "hp"],
      ["thalassoHp", "hp"],
      ["thalassoMp", "mp"],
      ["gainMorale", "morale"],
      ["loseMorale", "morale"],
      ["roomGainsMorale", "morale"],
      ["crewGainsMorale", "morale"],
      ["lostMoraleLoss", "morale"],
    ] as const) {
      const out = html({ key, params: { amount: 3 } });
      expect(emotes(out), `${lng} ${key}`).toEqual([token]);
      expect(out).toContain("3 <img");
    }
    expect(emotes(html({ key: "actionCostChanged", params: { action: "repair", ap: 2, mp: 1 } }))).toEqual(["ap", "mp"]);
    expect(emotes(html({ key: "patrolRough", params: { hull: 2, armor: 1, hp: 2 } }))).toEqual(["hp"]);
    expect(emotes(html({ key: "scrapUnderFire", params: { armor: 1, hp: 2 } }))).toEqual(["hp"]);
    expect(emotes(html({ key: "summonStoppedCantAfford", params: { room: "bridge" } }))).toEqual(["mp"]);
    expect(emotes(html({ key: "missionReceived", params: { amount: 2 } }))).toEqual(["ap"]);
    await i18n.changeLanguage("en");
  });

  it("uses only known emote tokens in logEvent strings and keeps them consistent across locales", () => {
    const catalogs = { en: en.logEvent, fr: fr.logEvent, es: es.logEvent } as const;
    for (const [lang, logEvent] of Object.entries(catalogs)) {
      for (const [key, text] of Object.entries(logEvent)) {
        for (const token of templateTokens(text)) {
          expect(emoteFor(token), `${lang}.logEvent.${key} has unknown emote :${token}:`).toBeDefined();
        }
      }
    }
    const stripVariant = (k: string) =>
      k.replace(/_(male|female)(?=(_(zero|one|two|few|many|other))?$)/, "").replace(/_(zero|one|two|few|many|other)$/, "");
    const idsFor = (text: string) => templateTokens(text).map((t) => emoteFor(t)!.id).sort();
    const enByBase = new Map<string, string[]>();
    for (const [key, text] of Object.entries(en.logEvent)) enByBase.set(stripVariant(key), idsFor(text));
    for (const [lang, logEvent] of [["fr", fr.logEvent], ["es", es.logEvent]] as const) {
      for (const [key, text] of Object.entries(logEvent)) {
        const expected = enByBase.get(stripVariant(key));
        if (expected) expect(idsFor(text), `${lang}.logEvent.${key} emote mismatch with en`).toEqual(expected);
      }
    }
  });
});
