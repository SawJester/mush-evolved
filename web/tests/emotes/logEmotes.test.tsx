// @vitest-environment jsdom
//
// Emotes in log lines (#521): only the translation string's own `:tokens:` draw, never a param's.

import { renderHook } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emoteFor } from "../../src/emotes/emotes.ts";
import { LogText } from "../../src/emotes/LogText.tsx";
import i18n from "../../src/i18n/index.ts";
import { useNames } from "../../src/i18n/names.ts";
import en from "../../src/locales/en.json" with { type: "json" };
import es from "../../src/locales/es.json" with { type: "json" };
import fr from "../../src/locales/fr.json" with { type: "json" };

const html = (entry: Parameters<typeof LogText>[0]["entry"]) => renderToStaticMarkup(<LogText entry={entry} />);
const emotes = (out: string) => [...out.matchAll(/data-emote="([a-z_]+)"/g)].map((m) => m[1]);
const templateTokens = (text: string) => [...text.matchAll(/:([a-z0-9_]{2,32}):/g)].map((m) => m[1]!);

describe("log line emotes", () => {
  it("draws a template :ap: as the icon and a param's :mush: as text", async () => {
    await i18n.changeLanguage("en");
    i18n.addResource("en", "translation", "logEvent.emoteTest", "{{cat}} hands you 2 :ap:.");
    const out = html({ key: "emoteTest", params: { cat: "Mr :mush: :ap:" } });
    expect(emotes(out)).toEqual(["ap"]);
    expect(out).toContain("Mr :mush: :ap: hands you 2 <img");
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
