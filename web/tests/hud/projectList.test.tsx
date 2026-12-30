// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { characterName, hasSkill, PROJECT_COMPLETE, projectSkills, type PlayerView } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { ProjectScreen, TerminalBody } from "../../src/hud/TerminalDialog.tsx";
import { projectSessionSamples, SESSION_PROJECT, terminalSamples } from "../../src/designKit/samples.ts";
import { sampleState, sampleView } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

function renderCore(overrides: Partial<PlayerView>) {
  const view: PlayerView = { ...sampleView(sampleState()), ...overrides };
  render(
    <I18nextProvider i18n={i18n}>
      <TerminalBody terminal={{ id: "core", type: "NERON_CORE" }} view={view} onAction={() => {}} />
    </I18nextProvider>,
  );
}

describe("NERON core project list", () => {
  it("puts discarded projects in a Discarded tab and lists done and discarded ones as rows", () => {
    renderCore({ projects: { ARMOUR_CORRIDOR: PROJECT_COMPLETE }, discardedProjects: ["DISMANTLING"], relay: { research: {}, projects: {}, pilgred: null } });
    const tabs = screen.getByRole("tablist", { name: "NERON projects" });
    expect(within(tabs).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Active", "Done", "Discarded"]);

    fireEvent.click(within(tabs).getByRole("tab", { name: "Done" }));
    const done = screen.getByRole("list", { name: "Done" });
    expect(within(done).getByText(i18n.t("projects.names.ARMOUR_CORRIDOR"))).toBeTruthy();
    expect(within(done).queryByText("Complete")).toBeNull();

    fireEvent.click(within(tabs).getByRole("tab", { name: "Discarded" }));
    const discarded = screen.getByRole("list", { name: "Discarded" });
    const row = within(discarded).getByRole("listitem");
    expect(row.className).toContain("research-item-discarded");
    expect(within(row).getByText(i18n.t("projects.names.DISMANTLING"))).toBeTruthy();
    expect(within(row).queryByRole("progressbar")).toBeNull();
  });
});

describe("an active project's card", () => {
  it("has the name in its top band, a skill button in its bottom one, and the percent on the bar", () => {
    const { view, terminal } = projectSessionSamples.alone;
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={view} onAction={() => {}} />
      </I18nextProvider>,
    );
    const name = i18n.t(`projects.names.${SESSION_PROJECT}` as never) as string;
    const tile = screen.getByRole("progressbar", { name }).closest("li")!;
    expect(tile.querySelector(".project-card-title")!.textContent).toBe(name);
    const skills = projectSkills(SESSION_PROJECT);
    const buttons = within(tile.querySelector<HTMLElement>(".project-card-skills")!).getAllByRole("button");
    expect(buttons).toHaveLength(skills.length);
    // Lit for the skills you have, dimmed for the rest, and said in words too.
    buttons.forEach((button, i) => {
      const met = hasSkill(view.you, skills[i]!);
      expect(button.querySelector(".skill-icon")!.hasAttribute("data-lit")).toBe(met);
      expect(button.getAttribute("aria-label")).toMatch(met ? /, Met$/ : /, Not met$/);
    });
    expect(tile.querySelector(".research-progress > .progress-badge")!.textContent).toBe(`${view.projects[SESSION_PROJECT]}%`);
  });

  // Every project with original flavor text has it; BEAT_BOX has none, so its tooltip holds only the description.
  it.each([
    ["THALASSO", true],
    ["BEAT_BOX", false],
  ] as const)("opens a tooltip for %s with its flavor text under the description: %s", async (project, hasFlavor) => {
    const { view, terminal } = projectSessionSamples.alone;
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={{ ...view, projects: { [project]: PROJECT_COMPLETE }, discardedProjects: [] }} onAction={() => {}} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Done" }));
    const name = i18n.t(`projects.names.${project}`);
    fireEvent.click(within(screen.getByRole("list", { name: "Done" })).getByText(name));
    const popup = (await screen.findByText(name, { selector: ".tooltip strong" })).closest(".tooltip")!;
    const flavor = popup.querySelector(".entry-flavor");
    expect(flavor?.textContent ?? null).toBe(hasFlavor ? i18n.t("projects.flavor.THALASSO") : null);
    if (hasFlavor) expect(flavor!.previousElementSibling!.tagName).toBe("P");
  });
});

describe("PILGRED's repair", () => {
  it("has a project's card, titled PILGRED, with Technician and Physicist lit for the skills you have", () => {
    const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "PILGRED")!;
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={{ ...view, you: { ...view.you, skills: ["physicist"] } }} onAction={() => {}} />
      </I18nextProvider>,
    );
    expect(document.querySelector(".project-card-title")!.textContent).toBe("PILGRED");
    const skills = within(document.querySelector<HTMLElement>(".project-card-skills")!).getAllByRole("button");
    expect(skills.map((b) => b.getAttribute("aria-label"))).toEqual(["Technician, Not met", "Physicist, Met"]);
  });

  it("has the percent as a badge in its bar, and the gain as the Repair button's, red only when your repeat penalty would apply", () => {
    const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "PILGRED")!;
    const target = view.relay.pilgred!;
    for (const penalized of [false, true]) {
      const { penalized: _, ...rest } = target;
      render(
        <I18nextProvider i18n={i18n}>
          <TerminalBody terminal={terminal} view={{ ...view, relay: { ...view.relay, pilgred: penalized ? { ...rest, penalized } : rest } }} onAction={() => {}} />
        </I18nextProvider>,
      );
      const bar = screen.getByRole("progressbar");
      expect(bar.parentElement!.querySelector(".progress-badge")!.textContent).toBe(`${view.pilgred}%`);
      const button = document.querySelector<HTMLElement>("button[data-action=repair_pilgred]")!;
      const badge = button.querySelector(".relay-badge")!;
      expect(badge.textContent).toContain(`+${target.gain.min}`);
      expect(badge.classList.contains("danger")).toBe(penalized);
      expect(button.textContent!.includes("Your repeat penalty applies.")).toBe(penalized);
      cleanup();
    }
  });

  it("says progress is held at a mark and how much is banked, only while it is held", () => {
    const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "PILGRED")!;
    const { banked: _, ...rest } = view.relay.pilgred!;
    const show = (banked?: number) =>
      render(
        <I18nextProvider i18n={i18n}>
          <TerminalBody terminal={terminal} view={{ ...view, pilgred: 50, relay: { ...view.relay, pilgred: banked === undefined ? rest : { ...rest, banked } } }} onAction={() => {}} />
        </I18nextProvider>,
      );
    show();
    expect(document.body.textContent).not.toContain("held at");
    cleanup();
    show(0);
    expect(document.body.textContent).toContain("Progress is held at 50% until the next cycle.");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBeNull();
    cleanup();
    show(12);
    expect(document.body.textContent).toContain("12% more is banked");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuetext")).toBe("50% (+12% banked)");
  });

  it("divides its bar at the stage marks and shows each finished stage as a chip that is not called an assay", () => {
    const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "PILGRED")!;
    const batches = [{ number: 1, at: { day: 2, cycle: 3 }, percent: 52, tokens: [{ by: view.you.id, value: 52 }], spoiled: [] }];
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={{ ...view, relay: { ...view.relay, pilgred: { ...view.relay.pilgred!, batches } } }} onAction={() => {}} />
      </I18nextProvider>,
    );
    expect(screen.getByRole("progressbar").children).toHaveLength(view.config.pilgredStageMarks.length);
    expect(within(screen.getByRole("list", { name: "Finished stages" })).getByRole("button", { name: "Stage 1 · 52%" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/assay|sample/i);
  });
});

describe("the Cheat tab", () => {
  it("holds the projects only the unrestricted terminals cheat offers, apart from the crew's own", () => {
    const state = sampleState();
    state.players[0]!.cheats = ["freeHacking"];
    state.players[0]!.room = "NEXUS_ROOM";
    const view = sampleView(state);
    const { relay } = view;
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={view.roomEquipment.find((e) => e.type === "NERON_CORE")!} view={view} onAction={() => {}} />
      </I18nextProvider>,
    );
    const tabs = screen.getByRole("tablist", { name: "NERON projects" });
    expect(within(screen.getByRole("list", { name: "Active" })).getAllByRole("progressbar")).toHaveLength(3);
    fireEvent.click(within(tabs).getByRole("tab", { name: "Cheat" }));
    const cheat = within(screen.getByRole("list", { name: "Cheat" })).getAllByRole("progressbar").map((bar) => bar.getAttribute("aria-label"));
    expect(cheat.length).toBeGreaterThan(3);
    expect(cheat).toContain(i18n.t(`projects.names.${Object.keys(relay.projects).find((id) => relay.projects[id]!.cheat)}` as never));
  });

  it("isn't there without the cheat", () => {
    renderCore({});
    expect(screen.queryByRole("tab", { name: "Cheat" })).toBeNull();
  });
});

describe("NERON project relay sessions (#831)", () => {
  /** The sample's row for the project worked on, and what the view says about it. */
  function row(kind: keyof typeof projectSessionSamples, change: (view: PlayerView) => PlayerView = (v) => v) {
    const { view: sample, terminal } = projectSessionSamples[kind];
    const view = change(sample);
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={view} onAction={() => {}} />
      </I18nextProvider>,
    );
    const target = view.relay.projects[SESSION_PROJECT]!;
    const character = (id: string) => [view.you, ...view.players].find((p) => p.id === id)!.character;
    const name = (id: string) => characterName(character(id));
    const item = screen.getByRole("progressbar", { name: i18n.t(`projects.names.${SESSION_PROJECT}` as never) }).closest("li")!;
    /** Opens the tile's contributions with its plus button, and gives their panel. */
    const open = () => {
      const label = `Contributions: ${i18n.t(`projects.names.${SESSION_PROJECT}` as never) as string}`;
      expect(screen.queryByRole("region", { name: label })).toBeNull();
      const plus = within(item).getByRole("button", { name: label });
      expect(plus.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(plus);
      expect(plus.getAttribute("aria-expanded")).toBe("true");
      return within(screen.getByRole("region", { name: label }));
    };
    return { item: within(item), view, target, name, open, percent: view.projects[SESSION_PROJECT]! };
  }

  it("shows the open session's chips, share of the bar and what it holds back", () => {
    const { item, target, name, percent } = row("alone");
    const session = target.sessions![0]!;
    const chips = within(item.getByRole("list", { name: "Session contributions" })).getAllByRole("button");
    expect(chips.map((c) => c.getAttribute("aria-label"))).toEqual(
      session.tokens.map((k) => `${name(k.by)}: ${k.value}%${k.penalty ? `, penalty ${k.penalty}` : ""}`),
    );
    expect(session.tokens.some((k) => k.penalty)).toBe(true);
    expect(target.waiting).toBeGreaterThan(0);
    expect(item.getByText(`${target.waiting}% held back until someone else joins the session`)).toBeTruthy();

    const bar = item.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe(String(percent));
    expect(bar.getAttribute("aria-valuetext")).toBe(`${percent}%, including ${session.percent}% from the open session`);
    const part = (prop: string) => Number(bar.style.getPropertyValue(prop));
    expect(part("--pending")).toBeCloseTo(session.percent / 100);
    expect(part("--value") + part("--pending")).toBeCloseTo(percent / 100);
    expect(item.queryByText(/Waiting/)).toBeNull();
  });

  it("shows every contribution of a crowded session with no line about who is there, and opens a chip's details on click", () => {
    const { item } = row("crowded");
    expect(item.queryByText(/Session open/)).toBeNull();
    const chips = within(item.getByRole("list", { name: "Session contributions" })).getAllByRole("button");
    expect(chips).toHaveLength(18);
    fireEvent.click(chips[0]!);
    expect(screen.getByText("Day 1")).toBeTruthy();
  });

  it("with no session, offers Start session on each project and Progress on none", () => {
    const { item, view } = row("paused");
    const active = screen.getByRole("list", { name: "Active" });
    expect(active.className).toBe("project-tiles");
    expect(within(active).getAllByRole("button", { name: /^Start session/ })).toHaveLength(Object.keys(view.relay.projects).length);
    expect(within(active).queryByRole("button", { name: /Progress/ })).toBeNull();
    expect(item.getByRole("button", { name: /^Start session/ }).getAttribute("aria-disabled")).toBeNull();
  });

  it("with a session, lists only its project, as a row like a research's, with Progress", () => {
    const { item, view } = row("alone");
    expect(Object.keys(view.relay.projects).length).toBeGreaterThan(1);
    const active = screen.getByRole("list", { name: "Active" });
    expect(active.className).toContain("research-list");
    expect(within(active).getAllByRole("progressbar")).toHaveLength(1);
    expect(item.getByRole("button", { name: /Progress/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Start session/ })).toBeNull();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).not.toContain("Blocked");
  });

  it("says your session is paused, with no stripes or held-back line", () => {
    const { item, open } = row("paused");
    expect(item.getByText("Paused: your repeat penalty still applies")).toBeTruthy();
    expect(item.queryByText(/held back/)).toBeNull();
    expect(item.getByRole("progressbar").getAttribute("aria-valuetext")).toBeNull();
    expect(within(open().getByRole("list", { name: "Session contributions" })).getAllByRole("button")).toHaveLength(3);
  });

  it("shows an older game's waiting contributions", () => {
    const { open, name } = row("paused", (view) => {
      const target = { ...view.relay.projects[SESSION_PROJECT]!, waitingTokens: [{ by: "p1", room: "SICK_BAY" as const, value: 3, penalty: 2 }] };
      return { ...view, relay: { ...view.relay, projects: { ...view.relay.projects, [SESSION_PROJECT]: target } } };
    });
    const chip = within(open().getByRole("list", { name: "Waiting contributions" })).getByRole("button");
    expect(chip.getAttribute("aria-label")).toBe(`${name("p1")}: 3%, waiting, not counted yet, penalty 2`);
    fireEvent.click(chip);
    expect(screen.getByText("Medlab")).toBeTruthy();
    expect(screen.getByText("Waiting: not counted until someone contributes in a session on this project")).toBeTruthy();
  });

  it("at an auxiliary terminal with no session, shows Start session disabled with the reason", () => {
    const { item } = row("auxiliary");
    const button = item.getByRole("button", { name: /^Start session/ });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(screen.getByText("Sessions can only be started in the Nexus.")).toBeTruthy();
  });

  it("shows the gain as the button's badge, red and said in words only when your repeat penalty would apply", () => {
    for (const kind of ["alone", "crowded"] as const) {
      const { item, target } = row(kind);
      const button = item.getByRole("button", { name: /Progress/ });
      const badge = button.querySelector(".relay-badge")!;
      const { min, max } = target.gain;
      expect(badge.textContent).toBe(min === max ? `+${min}%` : `+${min}–${max}%`);
      expect(within(button).getByText("Progress").className).toBe("sr-only");
      expect(target.penalized ?? false).toBe(kind === "alone");
      expect(badge.classList.contains("danger")).toBe(kind === "alone");
      expect(button.textContent!.includes("Your repeat penalty applies.")).toBe(kind === "alone");
      cleanup();
    }
  });

  it("has the share button only in the Active tab", () => {
    const { view, terminal } = projectSessionSamples.alone;
    render(
      <I18nextProvider i18n={i18n}>
        <TerminalBody terminal={terminal} view={{ ...view, canShareProjects: true, discardedProjects: ["DISMANTLING"] }} onAction={() => {}} onShareProjects={() => {}} />
      </I18nextProvider>,
    );
    expect(screen.getByRole("button", { name: "Share status" }).className).toBe("big");
    fireEvent.click(screen.getByRole("tab", { name: "Discarded" }));
    const panel = screen.getByRole("list", { name: "Discarded" }).closest<HTMLElement>("[role=tabpanel]")!;
    expect(within(panel).queryByRole("button", { name: "Share status" })).toBeNull();
  });

  it("shows each ended session as one chip that opens its contributions", () => {
    const { item, target, name } = row("ended");
    const chips = within(item.getByRole("list", { name: "Ended sessions" })).getAllByRole("button");
    expect(chips.map((c) => c.getAttribute("aria-label"))).toEqual(target.batches!.map((b) => `Session ${b.number} · ${b.percent}%`));
    expect(chips).toHaveLength(2);
    fireEvent.click(chips[1]!);
    const worst = target.batches![1]!.tokens.find((k) => k.penalty)!;
    expect(screen.getAllByText(`${name("p3")}: ${worst.value}%, penalty ${worst.penalty}`).length).toBeGreaterThan(0);
  });

  it("closes a tile's contributions with the same button, and keeps the status lines on the tile", () => {
    const { item, open } = row("paused");
    expect(open().queryByText(/Paused/)).toBeNull();
    expect(item.getByText(/Paused/)).toBeTruthy();
    fireEvent.click(item.getByRole("button", { name: /^Contributions/ }));
    expect(screen.queryByRole("region", { name: /^Contributions/ })).toBeNull();
  });

  it("shows no session details in the read-only tracker, even beside the core", () => {
    render(
      <I18nextProvider i18n={i18n}>
        <ProjectScreen view={projectSessionSamples.alone.view} />
      </I18nextProvider>,
    );
    expect(screen.queryByRole("list", { name: "Session contributions" })).toBeNull();
    expect(screen.queryByText(/Session open|held back/)).toBeNull();
  });
});
