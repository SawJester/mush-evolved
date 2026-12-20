// @vitest-environment jsdom
//
// Status cards address their reader: your own statuses in the second person (`status.desc`), another player's in the
// third (`status.descOther`, where one exists), falling back to `status.desc` for statuses only others ever see.

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StatusIcons } from "../../src/hud/StatusIcons.tsx";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";

await loadGameLocale();

afterEach(cleanup);

async function cardText(element: React.ReactElement, name: string): Promise<string> {
  await i18n.changeLanguage("en");
  const { getByRole } = render(element);
  fireEvent.click(getByRole("button", { name }));
  return document.querySelector(".status-card")?.textContent ?? "";
}

describe("status descriptions by reader", () => {
  it("shows your own status in the second person", async () => {
    expect(await cardText(<StatusIcons statuses={["dirty"]} />, "Dirty")).toContain("Some actions are restricted.");
  });

  it("shows another player's status in the third person", async () => {
    expect(await cardText(<StatusIcons statuses={["dirty"]} ofOther />, "Dirty")).toContain("This person has some actions restricted.");
  });

  it("names the protected crewmate from both sides", async () => {
    expect(await cardText(<StatusIcons statuses={["protecting"]} protecting="Kuan Ti" />, i18n.t("status.protecting"))).toContain("You are protecting Kuan Ti.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["protecting"]} protecting="Kuan Ti" ofOther />, i18n.t("status.protecting"))).toContain("Protecting Kuan Ti.");
  });

  it("gives a Bodyguard status no description when the other person's name is missing", async () => {
    expect(await cardText(<StatusIcons statuses={["protected"]} />, i18n.t("status.protected"))).not.toContain("aggressive actions");
  });

  it("uses the one version for a status only others see", async () => {
    expect(await cardText(<StatusIcons statuses={["inactive"]} ofOther />, i18n.t("status.inactive"))).toContain("Hasn't connected for 24 hours.");
  });

  it("shows remaining cycles on Stiff Neck as a badge and in its card, falling back when unknown", async () => {
    await i18n.changeLanguage("en");
    const { getByRole } = render(<StatusIcons statuses={["stiff_neck_injury"]} counts={{ stiff_neck_injury: { kind: "cycles", count: 3 } }} />);
    const button = getByRole("button", { name: "Stiff Neck (3 cycles)" });
    expect(button.textContent).toBe("3");
    expect(button.getAttribute("data-polarity")).toBe("debuff");
    fireEvent.click(button);
    const card = document.querySelector(".status-card");
    expect(card?.textContent).toContain("Wears off in 3 cycles.");
    expect(card?.getAttribute("data-polarity")).toBe("debuff");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["stiff_neck_injury"]} counts={{ stiff_neck_injury: { kind: "cycles", count: 1 } }} />, "Stiff Neck (1 cycle)")).toContain("Wears off in 1 cycle.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["stiff_neck_injury"]} />, "Stiff Neck")).toContain("Wears off after 4 cycles.");
  });

  it("shows remaining cycles on timed buffs and debuffs as a badge and in their card", async () => {
    expect(await cardText(<StatusIcons statuses={["immune"]} counts={{ immune: { kind: "cycles", count: 2 } }} />, "Immune to infection (2 cycles)")).toContain("Wears off in 2 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["treat_disease"]} counts={{ treat_disease: { kind: "cycles", count: 4 } }} />, "Treat Disease (4 cycles)")).toContain("Wears off in 4 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["energize"]} counts={{ energize: { kind: "cycles", count: 1 } }} />, "Energize (1 cycle)")).toContain("Wears off in 1 cycle.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["perception"]} counts={{ perception: { kind: "cycles", count: 2 } }} />, "Perception (2 cycles)")).toContain("Wears off in 2 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["stunned_injury"]} counts={{ stunned_injury: { kind: "cycles", count: 1 } }} />, "Stunned (1 cycle)")).toContain("Wears off at the next cycle change.");
  });

  it("stamps data-polarity for buffs, debuffs, and neutral statuses and renders stack badges", async () => {
    await i18n.changeLanguage("en");
    const { getByRole } = render(
      <StatusIcons
        statuses={["immune", "dirty", "focused", "cold_blooded"]}
        counts={{ immune: { kind: "cycles", count: 2 }, cold_blooded: { kind: "stacks", count: 3 } }}
      />,
    );
    expect(getByRole("button", { name: "Immune to infection (2 cycles)" }).getAttribute("data-polarity")).toBe("buff");
    expect(getByRole("button", { name: "Dirty" }).getAttribute("data-polarity")).toBe("debuff");
    expect(getByRole("button", { name: "Focused" }).getAttribute("data-polarity")).toBe("neutral");
    const stacked = getByRole("button", { name: "Cold Blooded ×3" });
    expect(stacked.textContent).toBe("3");
    expect(stacked.getAttribute("data-polarity")).toBe("buff");
  });
});
