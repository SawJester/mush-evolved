import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PlayerView } from "@mush2/shared";
import { bustIcon, CRISIS_ICONS } from "../../src/art/assets.ts";
import { AlertBar, AlertRow, alarmOn, alertTotal } from "../../src/hud/ShipResources.tsx";

vi.mock("react-i18next", async () => {
  const { keyFromSelector } = await import("i18next");
  return {
    useTranslation: () => ({
      t: (key: string | (($: never) => unknown)) => (typeof key === "function" ? keyFromSelector(key as never) : key),
      i18n: { language: "en" },
    }),
  };
});

vi.mock("../../src/i18n/names.ts", () => ({
  useNames: () => ({ room: (id: string) => id, equipment: (id: string) => id, characterGiven: (id: string) => id, project: (id: string) => id }),
}));

const ship = { oxygen: 4, fuel: 24, hull: 20, plasmaShield: 0, max: { oxygen: 32, fuel: 24, hull: 100, plasmaShield: 20 } };
const calm = { count: 0, targeting: 0, hostilesAboard: 0 };
const quiet: PlayerView["alerts"] = { fires: 0, broken: 0, doors: 0, reports: [], gravity: null, lowOxygen: false, lowHull: false, famine: false };
const lost: PlayerView["lost"] = [
  { name: "chun", planet: "Sector" },
  { name: "kuan_ti", planet: "Sector" },
];

describe("low oxygen, low hull and famine alerts", () => {
  it.each(["lowOxygen", "lowHull", "famine"] as const)("%s shows its icon on the bar and turns the alarm on", (id) => {
    const alerts = { ...quiet, [id]: true };
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={alerts} solLinked />);
    expect(out).toContain(CRISIS_ICONS[id]);
    expect(out).toContain(`aria-label="shipResources.${id}"`);
    expect(out).toContain('class="alert-bar kit-alarm on"');
    expect(alarmOn(calm, alerts, true)).toBe(true);
  });

  it("stays off the bar while off", () => {
    const out = renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={quiet} solLinked />);
    for (const id of ["lowOxygen", "lowHull", "famine"]) expect(out).not.toContain(`aria-label="shipResources.${id}"`);
  });
});

describe("lost crew members on the alert bar", () => {
  it("shows one bust per lost crew member, on desktop and phones, without turning the alarm on", () => {
    for (const out of [
      renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={quiet} solLinked lost={lost} />),
      renderToStaticMarkup(<AlertRow ship={ship} hunters={calm} alerts={quiet} solLinked lost={lost} />),
    ]) {
      expect(out).toContain(bustIcon("chun"));
      expect(out).toContain(bustIcon("kuan_ti"));
      expect(out.match(/aria-label="shipResources.lost"/g)).toHaveLength(2);
    }
    expect(alarmOn(calm, quiet, true)).toBe(false);
  });
});

describe("phone badge total", () => {
  it("counts each lost crew member and each on ship alert once", () => {
    expect(alertTotal(calm, quiet, true, lost)).toBe(2);
    expect(alertTotal(calm, { ...quiet, lowOxygen: true, lowHull: true, famine: true }, true, lost)).toBe(5);
  });
});

describe("hostiles counter", () => {
  it("is hidden with no hostile aboard and shows from the first one", () => {
    const none = renderToStaticMarkup(<AlertBar ship={ship} hunters={calm} alerts={quiet} solLinked />);
    expect(none).not.toContain('aria-label="shipResources.hostiles');
    const one = renderToStaticMarkup(<AlertBar ship={ship} hunters={{ ...calm, hostilesAboard: 1 }} alerts={quiet} solLinked />);
    expect(one).toContain('aria-label="shipResources.hostiles: 1"');
  });
});
