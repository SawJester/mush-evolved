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
    const { getByRole } = render(<StatusIcons statuses={["stiff_neck_injury"]} cyclesLeft={{ stiff_neck_injury: 3 }} />);
    const button = getByRole("button", { name: "Stiff Neck (3 cycles)" });
    expect(button.textContent).toBe("3");
    fireEvent.click(button);
    expect(document.querySelector(".status-card")?.textContent).toContain("Wears off in 3 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["stiff_neck_injury"]} cyclesLeft={{ stiff_neck_injury: 1 }} />, "Stiff Neck (1 cycle)")).toContain("Wears off in 1 cycle.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["stiff_neck_injury"]} />, "Stiff Neck")).toContain("Wears off after 4 cycles.");
  });

  it("shows remaining cycles on timed buffs and debuffs as a badge and in their card", async () => {
    expect(await cardText(<StatusIcons statuses={["immune"]} cyclesLeft={{ immune: 2 }} />, "Immune to infection (2 cycles)")).toContain("Wears off in 2 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["treat_disease"]} cyclesLeft={{ treat_disease: 4 }} />, "Treat Disease (4 cycles)")).toContain("Wears off in 4 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["energize"]} cyclesLeft={{ energize: 1 }} />, "Energize (1 cycle)")).toContain("Wears off in 1 cycle.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["perception"]} cyclesLeft={{ perception: 2 }} />, "Perception (2 cycles)")).toContain("Wears off in 2 cycles.");
    cleanup();
    expect(await cardText(<StatusIcons statuses={["stunned_injury"]} cyclesLeft={{ stunned_injury: 1 }} />, "Stunned (1 cycle)")).toContain("Wears off at the next cycle change.");
  });
});
