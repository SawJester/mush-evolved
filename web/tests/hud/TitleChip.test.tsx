import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SHIP_RESOURCE_ICONS, TITLE_ICONS } from "../../src/art/assets.ts";
import { ShipResources, TopBarShip } from "../../src/hud/ShipResources.tsx";
import { TitlesChip, TitleSuccession } from "../../src/hud/TitleChip.tsx";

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
  useNames: () => ({
    title: (id: string) => id,
    characterGiven: (id: string) => id,
  }),
}));

describe("TitleSuccession", () => {
  it("marks players before the holder as lost, the holder as holder, and later players as plain", () => {
    const out = renderToStaticMarkup(
      <TitleSuccession entry={{ id: "commander", holder: "gioele", line: ["jinsu", "chao", "gioele", "stephen"] }} />,
    );
    expect(out).toBe(
      '<ol><li class="lost">jinsu</li><li class="lost">chao</li><li class="holder">gioele</li><li>stephen</li></ol>',
    );
  });

  it("does not mark anyone as lost while vacant during preselection", () => {
    const out = renderToStaticMarkup(
      <TitleSuccession entry={{ id: "commander", holder: null, line: ["jinsu", "chao"] }} preselection />,
    );
    expect(out).toBe("<ol><li>jinsu</li><li>chao</li></ol>");
  });

  it("marks everyone as lost when vacant after preselection", () => {
    const out = renderToStaticMarkup(
      <TitleSuccession entry={{ id: "commander", holder: null, line: ["jinsu", "chao"] }} preselection={false} />,
    );
    expect(out).toBe('<ol><li class="lost">jinsu</li><li class="lost">chao</li></ol>');
  });

  it("strikes out the dead wherever they are in the line", () => {
    const out = renderToStaticMarkup(
      <TitleSuccession
        entry={{ id: "commander", holder: "chao", line: ["jinsu", "chao", "gioele", "stephen"] }}
        dead={new Set(["gioele"] as const)}
      />,
    );
    expect(out).toBe(
      '<ol><li class="lost">jinsu</li><li class="holder">chao</li><li class="lost">gioele</li><li>stephen</li></ol>',
    );
  });
});

describe("titles in the top bar and the ship card", () => {
  const ship = { oxygen: 24, fuel: 24, hull: 100, plasmaShield: 0, max: { oxygen: 32, fuel: 24, hull: 100, plasmaShield: 20 } };
  const titles = [
    { id: "commander" as const, holder: "jinsu" as const, line: ["jinsu" as const, "chao" as const] },
    { id: "neron_admin" as const, holder: "janice" as const, line: ["janice" as const] },
    { id: "comms_officer" as const, holder: "paola" as const, line: ["paola" as const] },
  ];
  const alerts = { fires: 0, broken: 0, doors: 0, reports: [], gravity: null, lowOxygen: false, lowHull: false, famine: false };

  it("renders a single commander-icon button on desktop", () => {
    const out = renderToStaticMarkup(
      <TitlesChip titles={titles} />,
    );
    expect(out.match(/class="ship-titles-button"/g)).toHaveLength(1);
    expect(out).toContain(TITLE_ICONS.commander);
    expect(out).not.toContain("jinsu");
  });

  it("renders one chip per title in the ship card", () => {
    const out = renderToStaticMarkup(
      <ShipResources ship={ship} hunters={{ count: 0, targeting: 0 }} titles={titles} orbit={null} expedition={null} lost={[]} alerts={alerts} />,
    );
    expect(out.match(/class="ship-title"/g)).toHaveLength(3);
    expect(out).toContain("jinsu");
    expect(out).toContain("janice");
    expect(out).toContain("paola");
  });
});

describe("TopBarShip", () => {
  it("puts the alert bar between oxygen and fuel and the hull and plasma shield", () => {
    const ship = { oxygen: 24, fuel: 24, hull: 100, plasmaShield: 0, max: { oxygen: 32, fuel: 24, hull: 100, plasmaShield: 20 } };
    const alerts = { fires: 0, broken: 0, doors: 0, reports: [], gravity: null, lowOxygen: false, lowHull: false, famine: false };
    const out = renderToStaticMarkup(<TopBarShip ship={ship} hunters={{ count: 0, targeting: 0 }} alerts={alerts} solLinked />);
    // React puts preload links for the images before the list.
    const list = out.slice(out.indexOf("<ul"));
    const order = [SHIP_RESOURCE_ICONS.oxygen, SHIP_RESOURCE_ICONS.fuel, 'class="alert-bar-item"', SHIP_RESOURCE_ICONS.hull, SHIP_RESOURCE_ICONS.plasmaShield];
    const positions = order.map((part) => list.indexOf(part));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});
