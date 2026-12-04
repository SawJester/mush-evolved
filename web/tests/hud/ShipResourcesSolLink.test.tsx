import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlayerView } from "@mush2/shared";
import { SOL_LINK_ICONS } from "../../src/art/assets.ts";
import { AlertBar, AlertButton, BreakdownAlerts, SolLinkAlert } from "../../src/hud/ShipResources.tsx";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

vi.mock("../../src/i18n/names.ts", () => ({
  useNames: () => ({ room: (id: string) => id, equipment: (id: string) => id, characterGiven: (id: string) => id, project: (id: string) => id }),
}));

const ship = { oxygen: 24, fuel: 24, hull: 100, plasmaShield: 0, max: { oxygen: 32, fuel: 24, hull: 100, plasmaShield: 20 } };
const quietAlerts: PlayerView["alerts"] = { fires: 0, broken: 0, reports: [], gravity: null };

describe("Sol link alert on desktop AlertBar", () => {
  it("flashes red and shows comm.png on the bar when the link is down", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={0} alerts={quietAlerts} solLinked={false} />);
    expect(out).toContain('class="alert-bar kit-alarm on"');
    expect(out).toContain(SOL_LINK_ICONS.down);
    expect(out).toContain('aria-label="shipResources.solDown"');
    expect(out).not.toContain(SOL_LINK_ICONS.up);
  });

  it("stays calm and hides the Sol icon from the bar when the link is up", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={0} alerts={quietAlerts} solLinked />);
    expect(out).toContain('class="alert-bar kit-alarm"');
    expect(out).not.toContain('class="alert-bar kit-alarm on"');
    expect(out).not.toContain(SOL_LINK_ICONS.down);
    expect(out).not.toContain(SOL_LINK_ICONS.up);
  });

  it("tucks revolution.png into the alerts popover only when the link is up", () => {
    const up = renderToStaticMarkup(<BreakdownAlerts alerts={quietAlerts} solUp />);
    expect(up).toContain(SOL_LINK_ICONS.up);
    expect(up).toContain("shipResources.solUp<");
    expect(up).not.toContain("solUpText");
    expect(up).not.toContain(SOL_LINK_ICONS.down);

    const down = renderToStaticMarkup(<BreakdownAlerts alerts={quietAlerts} solUp={false} />);
    expect(down).not.toContain(SOL_LINK_ICONS.up);
    expect(down).not.toContain(SOL_LINK_ICONS.down);
  });
});

describe("Sol link alert on mobile AlertButton", () => {
  it("flashes red and is not muted when the link is down, without showing comm.png on the bar trigger", () => {
    const out = renderToStaticMarkup(<AlertButton hunters={0} alerts={quietAlerts} solLinked={false} />);
    expect(out).toContain("alert-bar kit-alarm alert-button on");
    expect(out).not.toContain("empty");
    expect(out).toContain("shipResources.solDown");
    expect(out).not.toContain(SOL_LINK_ICONS.down);
  });

  it("stays calm and muted when the link is up and nothing else is wrong", () => {
    const out = renderToStaticMarkup(<AlertButton hunters={0} alerts={quietAlerts} solLinked />);
    expect(out).toContain("alert-bar kit-alarm alert-button empty");
    expect(out).not.toContain(" on");
    expect(out).toContain("shipResources.solUp");
  });
});

describe("SolLinkAlert row", () => {
  it("shows comm.png and down copy when unlinked", () => {
    const out = renderToStaticMarkup(<SolLinkAlert linked={false} />);
    expect(out).toContain('data-sol="down"');
    expect(out).toContain(SOL_LINK_ICONS.down);
    expect(out).toContain("shipResources.solDown<");
    expect(out).toContain("shipResources.solDownText<");
  });

  it("shows revolution.png and up copy when linked", () => {
    const out = renderToStaticMarkup(<SolLinkAlert linked />);
    expect(out).toContain('data-sol="up"');
    expect(out).toContain(SOL_LINK_ICONS.up);
    expect(out).toContain("shipResources.solUp<");
    expect(out).not.toContain("<p>");
  });
});
