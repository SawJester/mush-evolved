// @vitest-environment jsdom
//
// Emotes read aloud (#536): text that only reaches a screen reader names each emote instead of reading its `:token:`.

import { renderHook } from "@testing-library/react";
import { characterName, type ChatLine, type PlayerView } from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emoteFor } from "../../src/emotes/emotes.ts";
import { emoteName, spokenText } from "../../src/emotes/spoken.ts";
import { useAnnouncements } from "../../src/hud/useAnnouncements.ts";
import i18n from "../../src/i18n/index.ts";

const announced = vi.hoisted(() => [] as string[]);
vi.mock("../../src/announce.ts", async (actual) => ({
  ...(await actual<typeof import("../../src/announce.ts")>()),
  announce: (text: string) => announced.push(text),
}));

const t = i18n.t.bind(i18n);

describe("spokenText", () => {
  afterEach(() => i18n.changeLanguage("en"));

  it("reads each known emote by its translated name and leaves the rest as typed", async () => {
    await i18n.changeLanguage("en");
    const mush = emoteName(emoteFor("mush")!, t);
    expect(mush).not.toBe("");
    expect(spokenText(":mush: Ops", t)).toBe(`${mush} Ops`);
    expect(spokenText(":mush: Ops", t)).not.toContain(":mush:");
    expect(spokenText("hi :nope: :ap:", t)).toBe(`hi :nope: ${i18n.t("stat.name.ap")}`);
    expect(spokenText("plain", t)).toBe("plain");
  });

  it("names a character emote by the character's name", () => {
    expect(spokenText(":chun: hi", t)).toBe(`${characterName("chun")} hi`);
  });

  it("follows the reader's language", async () => {
    await i18n.changeLanguage("fr");
    expect(spokenText(":pa:", t)).toBe(i18n.t("stat.name.ap"));
  });
});

describe("the unread announcement", () => {
  it("names a thread's emote, not its token", async () => {
    await i18n.changeLanguage("en");
    const msg = (seq: number): ChatLine => ({ seq, cycle: 1, channel: "th-1", from: "p2", isBot: false, text: "hi" });
    const view = (chat: ChatLine[]): PlayerView =>
      ({
        log: [],
        logSeen: 0,
        chat,
        chatCounts: { "th-1": chat.length },
        readChannels: ["th-1"],
        you: { id: "p1", room: "bridge", character: "chun" },
        players: [],
        threads: [{ id: "th-1", name: ":mush: Ops" }],
        privateChannels: [],
        sharedPlanets: [],
        sharedReports: [],
      }) as unknown as PlayerView;
    const { rerender } = renderHook(({ v }) => useAnnouncements(v, null), { initialProps: { v: view([msg(0)]) } });
    announced.length = 0;
    rerender({ v: view([msg(0), msg(1)]) });
    expect(announced).toEqual([i18n.t("announce.unreadIn", { count: 1, channel: `${emoteName(emoteFor("mush")!, t)} Ops` })]);
    expect(announced[0]).not.toContain(":mush:");
  });
});
