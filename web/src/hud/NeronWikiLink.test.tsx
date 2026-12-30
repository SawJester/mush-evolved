// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { loadGameLocale } from "../i18n/index.ts";
import { NeronWikiLink } from "./NeronWikiLink.tsx";

await loadGameLocale();
afterEach(cleanup);

describe("a NERON announcement's wiki link", () => {
  it("is only an icon, with the page it opens as its accessible name, in a new tab", () => {
    render(<NeronWikiLink message={{ key: "equipmentBroken", params: { equipment: "OXYGEN_TANK" } }} />);
    const link = screen.getByRole("link", { name: "Oxygen leak on the wiki" });
    expect(link.textContent).toBe("");
    expect(link.getAttribute("href")).toBe("/wiki/en/incidents/oxygen_leak/");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("names every kind of page", () => {
    const named = (key: string, params = {}) => {
      const { container } = render(<NeronWikiLink message={{ key, params }} />);
      return container.querySelector("a")?.getAttribute("aria-label");
    };
    expect(named("fireStarted")).toBe("Fire on the wiki");
    expect(named("bricBrocPrevented")).toBe("Incidents on the wiki");
    expect(named("itemBroken", { item: "blaster" })).toBe("Blaster on the wiki");
    expect(named("titleVacant", { title: "commander" })).toBe("Commander on the wiki");
    expect(named("titleVacant", { title: "comms_officer" })).toBe("Titles on the wiki");
    expect(named("rebelCalling", { base: "SIRIUS" })).toBe("Black Mages of Sirius on the wiki");
    expect(named("piratesBoarded")).toBe("Pirate on the wiki");
  });

  it("is not drawn for an announcement with no page", () => {
    const { container } = render(<NeronWikiLink message={{ key: "hunterWave", params: { count: 2 } }} />);
    expect(container.innerHTML).toBe("");
  });
});
