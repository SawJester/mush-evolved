import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlayerView } from "@mush2/shared";
import { GRAVITY_ICON } from "../../src/art/assets.ts";
import { AlertBar, BreakdownAlerts, alertCount } from "../../src/hud/ShipResources.tsx";

vi.mock("react-i18next", async () => {
  const { keyFromSelector } = await import("i18next");
  return {
    useTranslation: () => ({
      t: (key: string | (($: never) => unknown), params?: { count?: number; mp?: number }) => {
        const resolved = typeof key === "function" ? keyFromSelector(key as never) : key;
        return params?.count !== undefined ? `${resolved}:${params.count}` : params?.mp !== undefined ? `${resolved}:${params.mp}` : resolved;
      },
      i18n: { language: "en" },
    }),
  };
});

vi.mock("../../src/i18n/names.ts", () => ({
  useNames: () => ({ room: (id: string) => id, equipment: (id: string) => id, characterGiven: (id: string) => id, project: (id: string) => id }),
}));

const ship = { oxygen: 24, fuel: 24, hull: 100, plasmaShield: 0, max: { oxygen: 32, fuel: 24, hull: 100, plasmaShield: 20 } };
const alerts = (broken: number, gravity: PlayerView["alerts"]["gravity"], reports: PlayerView["alerts"]["reports"] = []): PlayerView["alerts"] => ({
  fires: 0,
  broken,
  doors: 0,
  reports,
  gravity,
  lowOxygen: false,
  lowHull: false,
  famine: false,
});
const tankReport = { kind: "equipment", room: "front_storage", equipment: "OXYGEN_TANK", id: "front_storage:OXYGEN_TANK", by: "chun" } as PlayerView["alerts"]["reports"][number];

describe("alerts counter with the Gravity Simulator", () => {
  it("leaves a broken simulator out: it has its own icon", () => {
    expect(alertCount(alerts(2, "broken"))).toBe(1);
    expect(alertCount(alerts(1, "broken"))).toBe(0);
  });
  it("doesn't add a restarting simulator", () => {
    expect(alertCount(alerts(0, "restarting"))).toBe(0);
    expect(alertCount(alerts(1, "restarting"))).toBe(1);
  });
  it("counts every breakdown when gravity is on", () => {
    expect(alertCount(alerts(1, null))).toBe(1);
  });
});

describe("the Gravity Simulator's own alert icon", () => {
  it("shows on the bar with its popover trigger while the simulator is broken, and the alerts counter stays muted", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={{ count: 0, targeting: 0 }} alerts={alerts(1, "broken")} solLinked />);
    expect(out).toContain(GRAVITY_ICON);
    expect(out).toContain('aria-label="shipResources.gravityBroken"');
    expect(out).toContain('aria-label="shipResources.alerts: 0"');
  });
  it("shows while it restarts", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={{ count: 0, targeting: 0 }} alerts={alerts(0, "restarting")} solLinked />);
    expect(out).toContain('aria-label="shipResources.gravityRestarting"');
  });
  it("is left off the bar when gravity is on", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={{ count: 0, targeting: 0 }} alerts={alerts(1, null)} solLinked />);
    expect(out).not.toContain(GRAVITY_ICON);
  });
});

describe("alerts popover with the Gravity Simulator", () => {
  it("has no gravity row, and doesn't count the simulator as unreported", () => {
    const out = renderToStaticMarkup(<BreakdownAlerts alerts={alerts(2, "broken", [tankReport])} />);
    expect(out).not.toContain("gravity");
    expect(out).not.toContain("alertsUnreported");
  });
  it("still counts other unreported breakdowns beside a broken simulator", () => {
    const out = renderToStaticMarkup(<BreakdownAlerts alerts={alerts(3, "broken", [tankReport])} />);
    expect(out).toContain("shipResources.alertsUnreported:1");
  });
  it("counts unreported breakdowns when gravity is on", () => {
    const out = renderToStaticMarkup(<BreakdownAlerts alerts={alerts(1, null)} />);
    expect(out).toContain("shipResources.alertsUnreported:1");
  });
});
