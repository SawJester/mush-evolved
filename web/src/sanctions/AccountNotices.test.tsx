// @vitest-environment jsdom
import type { AccountStanding, StandingBan } from "@mush2/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import "../i18n/index.ts";
import { activeBan, BanDetails, BanLine } from "./AccountNotices.tsx";

const CLEAR: AccountStanding = { siteBan: null, gameBan: null, pendingWarnings: [] };
const SITE_BAN: StandingBan = { sanctionId: 2, until: null, ruleCode: "2.1", reason: "Shared roles" };
const GAME_BAN: StandingBan = { sanctionId: 3, until: Date.UTC(2030, 0, 2), ruleCode: "rule-9", reason: null };

const renderAt = (path: string, element: React.ReactNode) => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);

describe("activeBan", () => {
  it("is null without a ban, and a site ban wins over a game ban", () => {
    expect(activeBan(CLEAR)).toBeNull();
    expect(activeBan({ ...CLEAR, gameBan: GAME_BAN })).toEqual({ which: "gameBan", ban: GAME_BAN });
    expect(activeBan({ ...CLEAR, siteBan: SITE_BAN, gameBan: GAME_BAN })).toEqual({ which: "siteBan", ban: SITE_BAN });
  });
});

describe("BanDetails", () => {
  it("shows the ban's end, rule, reason and link", () => {
    const html = renderAt("/games", <BanDetails which="siteBan" ban={SITE_BAN} />);
    expect(html).toContain("This ban is permanent.");
    expect(html).toContain("Rule: 2.1. Keep the game inside the game");
    expect(html).toContain("Reason: Shared roles");
    expect(html).toContain('href="/sanctions"');
    expect(html).not.toContain("_blank");
  });

  it("shows an end date and an unknown code as stored, without the link on /sanctions", () => {
    const html = renderAt("/sanctions", <BanDetails which="gameBan" ban={GAME_BAN} />);
    expect(html).toContain("Until ");
    expect(html).toContain("2030");
    expect(html).toContain("Rule: rule-9");
    expect(html).not.toContain("Reason:");
    expect(html).not.toContain("href=");
  });

  it("opens the link in a new tab from the game", () => {
    expect(renderAt("/play", <BanDetails which="gameBan" ban={GAME_BAN} />)).toContain('target="_blank"');
  });
});

describe("BanLine", () => {
  it("says which ban disables the ships, and nothing without one", () => {
    expect(renderAt("/", <BanLine standing={CLEAR} />)).toBe("");
    expect(renderAt("/", <BanLine standing={{ ...CLEAR, gameBan: GAME_BAN }} />)).toContain("banned from multiplayer games");
  });
});
