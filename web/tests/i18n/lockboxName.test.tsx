// @vitest-environment jsdom
//
// A lockbox is named for its capsules (#989): in its name, across its icon, and in log lines.

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
import { useNames } from "../../src/i18n/names.ts";

await loadGameLocale();
const names = () => renderHook(() => useNames()).result.current;

describe("lockbox names", () => {
  it("say which capsules are inside, in each language", async () => {
    const expected = { en: "Lockbox: Oxygen capsule", fr: "Coffret : Capsule d'oxygène", es: "Cofre: Cápsula de oxígeno" };
    for (const [language, name] of Object.entries(expected)) {
      await i18n.changeLanguage(language);
      expect(names().itemOf({ type: "lockbox", holds: "oxy_capsule" })).toBe(name);
    }
  });

  it("label the icon and the log lines", async () => {
    await i18n.changeLanguage("en");
    expect(names().itemLabel({ holds: "fuel_capsule" })).toBe("Fuel capsule");
    const dropped = { key: "dropped", params: { name: "chun", item: "lockbox", holds: "fuel_capsule" } };
    expect(names().logLine(dropped)).toBe("Chun dropped the Lockbox: Fuel capsule.");
    const opened = { key: "lockboxOpened", params: { name: "chun", item: "fuel_capsule" } };
    expect(names().logLine(opened)).toBe("Chun opened a lockbox and took out 1 Fuel capsule.");
  });
});
