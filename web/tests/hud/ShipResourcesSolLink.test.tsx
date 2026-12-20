import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlayerView } from "@mush2/shared";
import { SHIP_RESOURCE_ICONS, SOL_LINK_ICONS } from "../../src/art/assets.ts";
import { AlertBar, AlertRow, alarmOn, BreakdownAlerts, HunterTargets, SolLinkAlert } from "../../src/hud/ShipResources.tsx";

vi.mock("react-i18next", async () => {
  const { keyFromSelector } = await import("i18next");
  return {
    useTranslation: () => ({
      t: (key: string | (($: never) => unknown), opts?: { count?: number }) => {
        const resolved = typeof key === "function" ? keyFromSelector(key as never) : key;
        return opts?.count === undefined ? resolved : `${resolved}:${opts.count}`;
      },
      i18n: { language: "en" },
    }),
  };
});

vi.mock("../../src/i18n/names.ts", () => ({
  useNames: () => ({ room: (id: string) => id, equipment: (id: string) => id, characterGiven: (id: string) => id, project: (id: string) => id }),
}));

const ship = { oxygen: 24, fuel: 24, hull: 100, plasmaShield: 0, max: { oxygen: 32, fuel: 24, hull: 100, plasmaShield: 20 } };
const calm = { count: 0, targeting: 0 };
const quietAlerts: PlayerView["alerts"] = { fires: 0, broken: 0, doors: 0, reports: [], gravity: null, lowOxygen: false, lowHull: false, famine: false };

describe("Sol link alert on desktop AlertBar", () => {
  it("flashes red and shows comm.png on the bar when the link is down", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={quietAlerts} solLinked={false} />);
    expect(out).toContain('class="alert-bar kit-alarm on"');
    expect(out).toContain(SOL_LINK_ICONS.down);
    expect(out).toContain('aria-label="shipResources.solDown"');
    expect(out).not.toContain(SOL_LINK_ICONS.up);
  });

  it("stays calm and hides the Sol icon from the bar when the link is up", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={quietAlerts} solLinked />);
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

describe("the phone ship card's AlertRow", () => {
  it("shows each alert as a counter with its own popover trigger, comm.png while the link is down", () => {
    const out = renderToStaticMarkup(<AlertRow ship={ship} hunters={{ count: 2, targeting: 1 }} alerts={quietAlerts} solLinked={false} />);
    expect(out).toContain('class="ship-resources alert-row"');
    expect(out).toContain('aria-label="shipResources.hunters: 2"');
    expect(out).toContain('aria-label="shipResources.fires: 0"');
    expect(out).toContain('aria-label="shipResources.alerts: 0"');
    expect(out).toContain(SOL_LINK_ICONS.down);
    expect(out).not.toContain("kit-alarm");
  });

  it("leaves the Sol icon out while the link is up, and broken doors out while none is broken", () => {
    const out = renderToStaticMarkup(<AlertRow ship={ship} hunters={calm} alerts={quietAlerts} solLinked />);
    expect(out).not.toContain(SOL_LINK_ICONS.down);
    expect(out).not.toContain(SHIP_RESOURCE_ICONS.doors);
  });
});

describe("alarmOn (the ship button's red glow)", () => {
  it("is on for a hunter with a target, fires or no link to Sol, and off for hunters with no target, broken equipment or doors alone", () => {
    expect(alarmOn(calm, quietAlerts, true)).toBe(false);
    expect(alarmOn(calm, { ...quietAlerts, broken: 2, doors: 1 }, true)).toBe(false);
    expect(alarmOn({ count: 3, targeting: 0 }, quietAlerts, true)).toBe(false);
    expect(alarmOn({ count: 3, targeting: 1 }, quietAlerts, true)).toBe(true);
    expect(alarmOn(calm, { ...quietAlerts, fires: 1 }, true)).toBe(true);
    expect(alarmOn(calm, quietAlerts, false)).toBe(true);
  });

  it("is on for a reported broken oxygen tank or emergency reactor, and off for other reported breakdowns", () => {
    const reported = (equipment: string) => ({ ...quietAlerts, broken: 1, reports: [{ kind: "equipment" as const, room: "FRONT_STORAGE" as const, equipment, id: `x:${equipment}`, by: "EQUIPMENT_SENSOR" as const }] });
    expect(alarmOn(calm, reported("OXYGEN_TANK"), true)).toBe(true);
    expect(alarmOn(calm, reported("EMERGENCY_REACTOR"), true)).toBe(true);
    expect(alarmOn(calm, reported("SHOWER"), true)).toBe(false);
  });
});

describe("the hunters popover", () => {
  it("lists those with a target and those without as two bullets", () => {
    const out = renderToStaticMarkup(<HunterTargets hunters={{ count: 5, targeting: 2 }} />);
    expect(out).toBe('<ul class="alert-list hunter-targets"><li>shipResources.huntersTargeting:2</li><li>shipResources.huntersIdle:3</li></ul>');
  });
});

describe("broken doors section", () => {
  const doorIcon = SHIP_RESOURCE_ICONS.doors;

  it("is left off the desktop bar while no door is broken", () => {
    expect(renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={quietAlerts} solLinked />)).not.toContain(doorIcon);
  });

  it("shows on the desktop bar with door.png once a door is broken, apart from the equipment alerts", () => {
    const alerts: PlayerView["alerts"] = { ...quietAlerts, doors: 2 };
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={alerts} solLinked />);
    expect(out).toContain(doorIcon);
    expect(out).toContain('aria-label="shipResources.doors: 2"');
    expect(out).toContain('aria-label="shipResources.alerts: 0"');
  });
});
