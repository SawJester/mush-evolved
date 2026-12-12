// @vitest-environment jsdom
//
// NERON's mood lines (#555): a stored mood line replaces the neutral text, with its stored quips; a neutral or unknown
// line falls back to the neutral text.

import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { useNames } from "../../src/i18n/names.ts";

const line = () => renderHook(() => useNames()).result.current.logLine;

describe("NERON mood lines", () => {
  afterEach(() => i18n.changeLanguage("en"));

  it("shows the neutral text without a line, and for a line the locale lacks", async () => {
    await i18n.changeLanguage("en");
    expect(line()({ key: "solLinkLost" })).toBe(i18n.t("logEvent.solLinkLost"));
    expect(line()({ key: "solLinkLost", line: "solLinkLost_nonsense" })).toBe(i18n.t("logEvent.solLinkLost"));
  });

  it("shows the stored mood line with its quips, which may name the line's params", async () => {
    await i18n.changeLanguage("en");
    expect(line()({ key: "solLinkLost", line: "solLinkLost_crazy" })).toBe("Sol connection lost. Why?...");
    const project = line()({ key: "neronProjectCompleted", params: { project: "PLASMA_SHIELD" }, line: "neronProjectCompleted_crazy", quips: [1, 6] });
    expect(project).toContain(`(.error) ${i18n.t("neronQuips.fantasyError.1")} (.exec) ${i18n.t("neronQuips.fantasy.6")}`);
    expect(project).not.toContain("PLASMA_SHIELD");
    const title = line()({ key: "titlePassed", params: { name: "chun", title: "commander" }, line: "titlePassed_uninhibited", quips: [7] });
    expect(title).toContain("Dear friends, I have decided to reassign the title");
    expect(title).toContain("Chun");
    expect(title).not.toContain("{{");
  });

  it("agrees a crazy death line with a woman in French", async () => {
    await i18n.changeLanguage("fr");
    expect(line()({ key: "diedHuman", params: { name: "chun", cause: "starvation" }, line: "diedHuman_crazy" })).toContain("MORTE");
    expect(line()({ key: "diedHuman", params: { name: "kuanti", cause: "starvation" }, line: "diedHuman_crazy" })).toContain("MORT.");
  });
});
