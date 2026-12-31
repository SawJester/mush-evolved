// @vitest-environment jsdom
import type { AccountStanding } from "@mush2/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import "../i18n/index.ts";
import { StandingBanner } from "./StandingBanner.tsx";

const CLEAR: AccountStanding = { siteBan: null, gameBan: null, pendingWarnings: [] };
const render = (standing: AccountStanding, link?: boolean) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <StandingBanner standing={standing} link={link} />
    </MemoryRouter>,
  );

describe("StandingBanner", () => {
  it("shows nothing without a ban", () => {
    expect(render({ ...CLEAR, pendingWarnings: [{ sanctionId: 1, kind: "warning", ruleCode: "1.2", reason: null, issuedAt: 0 }] })).toBe("");
  });

  it("shows a site ban over a game ban, with its rule, reason and link", () => {
    const html = render({
      ...CLEAR,
      siteBan: { sanctionId: 2, until: null, ruleCode: "2.1", reason: "Shared roles" },
      gameBan: { sanctionId: 3, until: Date.now() + 86_400_000, ruleCode: "3.1", reason: "Other" },
    });
    expect(html).toContain("banned from the site");
    expect(html).not.toContain("multiplayer games");
    expect(html).toContain("This ban is permanent.");
    expect(html).toContain("Rule: 2.1. Keep the game inside the game");
    expect(html).toContain("Reason: Shared roles");
    expect(html).not.toContain("Other");
    expect(html).toContain('href="/sanctions"');
  });

  it("shows a game ban's end and a code it doesn't know as stored, without the link on /sanctions", () => {
    const html = render({ ...CLEAR, gameBan: { sanctionId: 3, until: Date.UTC(2030, 0, 2), ruleCode: "rule-9", reason: null } }, false);
    expect(html).toContain("multiplayer games");
    expect(html).toContain("Until ");
    expect(html).toContain("Rule: rule-9");
    expect(html).not.toContain("Reason:");
    expect(html).not.toContain("href=");
  });
});
