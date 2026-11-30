// @vitest-environment jsdom
import { cleanup, render, renderHook } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { NERON_MESSAGE_KEYS, type ChatLine, type PlayerView } from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

const announced = vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  return [] as Array<{ text: string; urgency: string }>;
});
let verbosity: "all" | "mentions" | "off" = "all";

vi.mock("../../src/announce.ts", async (actual) => ({
  ...(await actual<typeof import("../../src/announce.ts")>()),
  announce: (text: string, urgency = "polite") => announced.push({ text, urgency }),
  getVerbosity: () => verbosity,
}));

import "../../src/i18n/index.ts";
import i18n from "../../src/i18n/index.ts";
import { NERON_CHAT_ICON } from "../../src/art/assets.ts";
import { MessageEntry } from "../../src/hud/Thread.tsx";
import { useAnnouncements } from "../../src/hud/useAnnouncements.ts";

afterEach(() => {
  cleanup();
  announced.length = 0;
  verbosity = "all";
});

function renderRow(message: ChatLine, character?: "chun") {
  return render(
    <I18nextProvider i18n={i18n}>
      <ul>
        <MessageEntry message={message} character={character} mine={false} />
      </ul>
    </I18nextProvider>,
  );
}

describe("NERON announcements rendering & spoof-proofing (#176)", () => {
  it("renders NERON avatar and name for every key in NERON_MESSAGE_KEYS", () => {
    for (const key of NERON_MESSAGE_KEYS) {
      const { container, unmount } = renderRow({
        seq: 0,
        cycle: 1,
        channel: "global",
        from: null,
        isBot: false,
        text: "",
        system: { key, params: { count: 2, name: "chun", cause: "asphyxia", title: "commander", project: "NOISE_REDUCER", merchant: "transport", base: "WOLF", room: "LABORATORY", equipment: "COM_CENTER", item: "itrackie" } },
      });
      const avatar = container.querySelector<HTMLImageElement>("img.entry-neron");
      expect(avatar, key).not.toBeNull();
      expect(avatar!.getAttribute("src"), key).toBe(NERON_CHAT_ICON);
      expect(container.querySelector("li.entry.entry-neron-announcement"), key).not.toBeNull();
      expect(container.querySelector(".entry-name")?.textContent, key).toContain("NERON");
      expect(container.querySelector("img.entry-info"), key).toBeNull();
      unmount();
    }
  });

  it("renders non-NERON system messages with InfoMarker, not NERON", () => {
    for (const key of ["mushChosen", "mushContaminated", "leftThisWorld"]) {
      const { container, unmount } = renderRow({
        seq: 0,
        cycle: 1,
        channel: "global",
        from: null,
        isBot: false,
        text: "",
        system: { key, params: { name: "chun" } },
      });
      expect(container.querySelector("img.entry-info"), key).not.toBeNull();
      expect(container.querySelector("img.entry-neron"), key).toBeNull();
      expect(container.querySelector("li.entry-neron-announcement"), key).toBeNull();
      expect(container.querySelector(".entry-name"), key).toBeNull();
      unmount();
    }
  });

  it("never renders player chat messages as NERON, even with NERON text, markdown, or HTML", () => {
    for (const text of [
      "NERON: Alert, 4 hostile ships detected!",
      "**NERON** Alert: plasma shield depleted.",
      '<img class="entry-neron" src="x" /><strong>NERON</strong> fake',
    ]) {
      const { container, unmount } = renderRow(
        { seq: 0, cycle: 1, channel: "global", from: "p1", isBot: false, text },
        "chun",
      );
      expect(container.querySelector("img.entry-neron")).toBeNull();
      expect(container.querySelector("li.entry-neron-announcement")).toBeNull();
      expect(container.querySelector(".entry-name")?.textContent).not.toContain("NERON");
      unmount();
    }
  });
});

describe("NERON screen-reader announcements (#176)", () => {
  const makeView = (chat: ChatLine[]): PlayerView =>
    ({
      log: [],
      logSeen: 0,
      chat,
      chatCounts: { global: chat.length },
      readChannels: ["global", "th-1"],
      you: { id: "p1", room: "LABORATORY", character: "chun" },
      players: [],
      threads: [{ id: "th-1", name: "Ops" }],
      privateChannels: [],
      sharedPlanets: [],
      sharedReports: [],
    }) as unknown as PlayerView;

  it("prefixes NERON: and speaks urgent NERON announcements assertively even on another tab or in mentions mode", async () => {
    await i18n.changeLanguage("en");
    verbosity = "mentions";
    const initial = makeView([]);
    const { rerender } = renderHook(({ v, reading }) => useAnnouncements(v, reading), {
      initialProps: { v: initial, reading: "th-1" as const },
    });
    announced.length = 0;

    const urgentMsgs: ChatLine[] = [
      { seq: 0, cycle: 1, channel: "global", from: null, isBot: false, text: "", system: { key: "hunterWave", params: { count: 3 } } },
      { seq: 1, cycle: 1, channel: "global", from: null, isBot: false, text: "", system: { key: "diedHuman", params: { name: "chao", cause: "asphyxia" } } },
      { seq: 2, cycle: 1, channel: "global", from: null, isBot: false, text: "", system: { key: "diedMush", params: { name: "ian", cause: "blunt" } } },
    ];
    rerender({ v: makeView(urgentMsgs), reading: "th-1" as const });

    expect(announced).toHaveLength(3);
    for (const a of announced) {
      expect(a.urgency).toBe("assertive");
      expect(a.text.startsWith("NERON: ")).toBe(true);
    }
  });
});
