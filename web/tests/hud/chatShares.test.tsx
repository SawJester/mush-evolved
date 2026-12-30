// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import type { ChatLine } from "@mush2/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
});

import { SHARE_ICON } from "../../src/art/assets.ts";
import i18n from "../../src/i18n/index.ts";
import { shareOf } from "../../src/hud/chatShares.tsx";
import { MessageEntry } from "../../src/hud/Thread.tsx";

afterEach(cleanup);

const base = { seq: 0, cycle: 1, from: null, isBot: false, text: "", at: Date.now() - 60_000 } as const;
const projectShare: ChatLine = { ...base, channel: "neron", system: { key: "projectsShared", params: { name: "chun" } }, projects: [{ project: "NOISE_REDUCER", percent: 40 }] };
const tradeShare: ChatLine = { ...base, channel: "comms", system: { key: "tradeShared", params: { name: "chun" } }, trade: { name: { key: "Test merchant" }, deals: [] } };

function renderRow(message: ChatLine) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ul className="feed">
        <MessageEntry message={message} character={undefined} mine={false} />
      </ul>
    </I18nextProvider>,
  );
}

describe("chat shares (chatShares.tsx)", () => {
  it("shareOf tells each kind of share from other lines", () => {
    expect(shareOf(projectShare)?.kind).toBe("projects");
    expect(shareOf(tradeShare)?.kind).toBe("trade");
    expect(shareOf({ ...base, channel: "global", text: "hello" })).toBeUndefined();
    expect(shareOf({ ...base, channel: "neron", system: { key: "projectsShared", params: { name: "chun" } } })).toBeUndefined();
  });

  it.each([
    ["project", projectShare, i18n.t("projects.title")],
    ["trade", tradeShare, "Test merchant"],
  ])("draws a %s share full width, its recency stamp right after its title", (_, message, title) => {
    const { container } = renderRow(message);
    const row = container.querySelector("li.entry")!;
    expect(row.classList.contains("entry-wide")).toBe(true);
    expect(row.querySelector(".entry-marker")).toBeNull();
    const head = row.querySelector(".entry-name")!;
    expect(head.querySelector("strong")?.textContent).toBe(title);
    expect(head.querySelector("strong")?.firstElementChild?.getAttribute("src")).toBe(SHARE_ICON);
    expect(head.querySelector("strong + .recency")).not.toBeNull();
    expect(row.querySelector(".entry-body .share-caption")).not.toBeNull();
  });
});
