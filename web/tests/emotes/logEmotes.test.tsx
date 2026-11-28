// @vitest-environment jsdom
//
// Emotes in log lines (#521): only the translation string's own `:tokens:` draw, never a param's.

import { renderHook } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import i18n from "../../src/i18n/index.ts";
import { LogText } from "../../src/emotes/LogText.tsx";
import { useNames } from "../../src/i18n/names.ts";

const html = (entry: Parameters<typeof LogText>[0]["entry"]) => renderToStaticMarkup(<LogText entry={entry} />);
const emotes = (out: string) => [...out.matchAll(/data-emote="([a-z_]+)"/g)].map((m) => m[1]);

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

  it.each(["en", "fr", "es"])("shows the AP and MP icons in the %s gain and loss lines", async (lng) => {
    await i18n.changeLanguage(lng);
    for (const [key, token] of [["gainAp", "ap"], ["loseAp", "ap"], ["gainMp", "mp"], ["loseMp", "mp"]] as const) {
      const out = html({ key, params: { amount: 3 } });
      expect(emotes(out), `${lng} ${key}`).toEqual([token]);
      expect(out).toContain("3 <img");
    }
    await i18n.changeLanguage("en");
  });
});
