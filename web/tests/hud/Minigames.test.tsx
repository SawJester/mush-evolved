// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import { ITRACKIE_ITEM, scheduleMinigame, viewFor } from "@mush2/shared";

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
import { CommsCenter } from "../../src/hud/CommsCenter.tsx";
import { CrewBar, crewProps } from "../../src/hud/CrewBar.tsx";
import { canOpenMinigameOn, MinigameButton } from "../../src/hud/MinigamePanel.tsx";
import { SelfHud } from "../../src/hud/SelfHud.tsx";
import { sampleState } from "../../src/designKit/sampleView.ts";

afterEach(cleanup);

const acked = () => Promise.resolve({ ok: true as const });

function makeCommsState() {
  const s = sampleState();
  const [room, eq] = Object.entries(s.equipment).find(([, list]) => list.some((e) => e.type === "COM_CENTER"))!;
  const terminal = eq.find((e) => e.type === "COM_CENTER")!;
  s.players[0]!.room = room;
  s.players[1]!.room = room;
  s.titles.comms_officer = "p0";
  return { s, room, terminal: { id: terminal.id, type: terminal.type, broken: false, room } };
}

describe("CommsCenter Minigames tab (#742)", () => {
  it("shows officer-only notice to non-officers and lets the officer schedule and cancel", () => {
    const { s, terminal } = makeCommsState();

    // Non-officer sees the officer-only notice.
    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <CommsCenter terminal={terminal} view={viewFor(s, "p1")} onAction={vi.fn()} initialTab="minigames" />
      </I18nextProvider>,
    );
    expect(screen.getByText(/comms officer/i)).toBeTruthy();
    unmount();

    // Officer sees the scheduling form and can schedule Hangman with a word.
    const onSchedule = vi.fn(() => acked());
    render(
      <I18nextProvider i18n={i18n}>
        <CommsCenter
          terminal={terminal}
          view={viewFor(s, "p0")}
          onAction={vi.fn()}
          onScheduleMinigame={onSchedule}
          initialTab="minigames"
        />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Hangman" }));
    fireEvent.change(screen.getByRole("textbox", { name: /word/i }), { target: { value: "Nebula" } });
    fireEvent.click(screen.getByRole("button", { name: "Schedule for tomorrow" }));
    expect(onSchedule).toHaveBeenCalledWith("hangman", "Nebula");
  });

  it("shows the scheduled minigame and lets the officer cancel it", () => {
    const { s, terminal } = makeCommsState();
    const r = scheduleMinigame(s, "p0", "hangman", "Starlight");
    if (!r.ok) throw new Error(r.error);
    const onCancel = vi.fn(() => acked());
    render(
      <I18nextProvider i18n={i18n}>
        <CommsCenter
          terminal={terminal}
          view={viewFor(r.state, "p0")}
          onAction={vi.fn()}
          onCancelMinigame={onCancel}
          initialTab="minigames"
        />
      </I18nextProvider>,
    );
    expect(screen.getByText("Hangman")).toBeTruthy();
    expect(screen.getByText("Word: Starlight")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel minigame" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("MinigameButton (#742)", () => {
  it("opens the minigame panel showing name and cycles left when running on a working carried iTrackie", () => {
    const s = sampleState();
    s.minigame.running = { type: "ship_naming", day: 1, by: "p0" };
    const view = viewFor(s, "p0");
    const itrackie = view.inventory.find((i) => i.type === ITRACKIE_ITEM);
    expect(canOpenMinigameOn(view, itrackie)).toBe(true);
    expect(canOpenMinigameOn({ ...view, inventory: [], roomItems: [itrackie!] }, itrackie)).toBe(true);
    expect(canOpenMinigameOn({ ...view, inventory: [], roomItems: [] }, itrackie)).toBe(false);
    expect(canOpenMinigameOn(view, itrackie ? { ...itrackie, broken: true } : undefined)).toBe(false);
    expect(canOpenMinigameOn(view, itrackie ? { ...itrackie, owner: "p1" } : undefined)).toBe(false);

    render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={view} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.getByRole("heading", { name: "Ship naming" })).toBeTruthy();
    expect(screen.getByText(`${s.config.cyclesPerDay} cycles left`)).toBeTruthy();
  });

  it("renders Hangman HP, masked word, letter buttons, and whole-word form (#745)", () => {
    const s = sampleState();
    s.titles.comms_officer = "p0";
    s.minigame.running = {
      type: "hangman",
      day: 1,
      by: "p0",
      word: "Sol ok",
      hangman: { guessed: ["s", "z"], wrong: 1, wordGuessCycle: {}, officers: ["p0"], outcome: null },
    };
    const onHangmanLetter = vi.fn(() => acked());
    const onHangmanWord = vi.fn(() => acked());

    // Ordinary player (p1): sees blanks + revealed 'S', 6/7 HP, can guess a letter and the whole word, never sees secret word.
    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p1")} handlers={{ onHangmanLetter, onHangmanWord }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.getByRole("heading", { name: "Hangman" })).toBeTruthy();
    expect(screen.queryByText(/Word: Sol ok/)).toBeNull();
    expect(screen.getByRole("button", { name: "S" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Z" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "O" }));
    expect(onHangmanLetter).toHaveBeenCalledWith("o");
    fireEvent.change(screen.getByRole("textbox", { name: /guess the whole word/i }), { target: { value: "Sol ok" } });
    fireEvent.click(screen.getByRole("button", { name: "Guess word" }));
    expect(onHangmanWord).toHaveBeenCalledWith("Sol ok");
    unmount();

    // Officer (p0): sees the word and officer notice, no whole-word form.
    render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} handlers={{ onHangmanLetter, onHangmanWord }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.getByText("Word: Sol ok")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guess word" })).toBeNull();
  });

  it("renders Ship naming submission form and anonymous chat-style entries (#743)", () => {
    const s = sampleState();
    s.minigame.running = {
      type: "ship_naming",
      day: 1,
      by: "p0",
      shipNaming: {
        entries: [
          { id: 1, name: "Starlight", by: "p0" },
          { id: 2, name: "Nebula", by: "p1" },
        ],
        nextEntryId: 3,
        ballots: [],
        outcome: null,
      },
    };
    const onSubmitShipName = vi.fn(() => acked());

    // p0 sees the submission form (1/2 used), both entries anonymously with UnknownFigure, and "(yours)" only on Starlight.
    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} handlers={{ onSubmitShipName }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.getByRole("heading", { name: "Ship naming" })).toBeTruthy();
    expect(screen.getByText("Starlight")).toBeTruthy();
    expect(screen.getByText("Nebula")).toBeTruthy();
    expect(screen.getAllByText("(yours)")).toHaveLength(1);
    expect(document.querySelectorAll(".unknown-figure")).toHaveLength(2);
    fireEvent.change(screen.getByRole("textbox", { name: /ship name/i }), { target: { value: "Void Runner" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit name" }));
    expect(onSubmitShipName).toHaveBeenCalledWith("Void Runner");
    unmount();

    // After cycle 4 (cycle 5), submissions are closed and the voting controls appear instead.
    s.cycle = 5;
    render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} handlers={{ onSubmitShipName }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.getByText(/cast up to 3 ranked votes/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit name" })).toBeNull();
  });

  it("enforces Ship naming ①②③ checkbox rules, submits ballots, shows public votes, and reveals winner (#744)", () => {
    const s = sampleState();
    s.cycle = 5;
    s.minigame.running = {
      type: "ship_naming",
      day: 1,
      by: "p0",
      shipNaming: {
        entries: [
          { id: 1, name: "Starlight", by: "p0" },
          { id: 2, name: "Nebula", by: "p1" },
        ],
        nextEntryId: 3,
        ballots: [{ voter: "p1", picks: { 1: 2 } }],
        outcome: null,
      },
    };
    const onVoteShipName = vi.fn(() => acked());

    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} handlers={{ onVoteShipName }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));

    // Public vote from p1 is shown under Nebula.
    expect(document.querySelector(".ship-naming-vote-chip")?.textContent).toContain("①");

    const starlight1 = screen.getByRole("button", { name: /Rank 1 .* Starlight/i });
    const starlight2 = screen.getByRole("button", { name: /Rank 2 .* Starlight/i });
    const nebula1 = screen.getByRole("button", { name: /Rank 1 .* Nebula/i });
    const nebula2 = screen.getByRole("button", { name: /Rank 2 .* Nebula/i });

    // Choosing ① on Starlight disables ② on Starlight and ① on Nebula.
    fireEvent.click(starlight1);
    expect(starlight1.getAttribute("aria-pressed")).toBe("true");
    expect((starlight2 as HTMLButtonElement).disabled).toBe(true);
    expect((nebula1 as HTMLButtonElement).disabled).toBe(true);
    expect((nebula2 as HTMLButtonElement).disabled).toBe(false);

    // Clicking ① on Starlight again clears it and re-enables both.
    fireEvent.click(starlight1);
    expect(starlight1.getAttribute("aria-pressed")).toBe("false");
    expect((starlight2 as HTMLButtonElement).disabled).toBe(false);
    expect((nebula1 as HTMLButtonElement).disabled).toBe(false);

    // Pick ① on Starlight and ② on Nebula, then submit.
    fireEvent.click(starlight1);
    fireEvent.click(nebula2);
    fireEvent.click(screen.getByRole("button", { name: "Submit ballot" }));
    expect(onVoteShipName).toHaveBeenCalledWith({ 1: 1, 2: 2 });
    unmount();

    // Ended phase reveals submitters (CrewAvatar, no UnknownFigure), totals, and winner.
    s.minigame.running.shipNaming!.outcome = {
      kind: "won",
      entryId: 2,
      name: "Nebula",
      winner: s.players[1]!.character,
      points: 5,
      gloryAwarded: true,
    };
    const { unmount: unmountWon } = render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} handlers={{ onVoteShipName }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(document.querySelectorAll(".unknown-figure")).toHaveLength(0);
    expect(document.querySelectorAll(".entry-avatar")).toHaveLength(2);
    expect(screen.getByText("Winner")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Nebula");
    expect(screen.getByRole("status").textContent).toContain("+1 glory");
    unmountWon();

    // When the winning submitter died before settlement, glory is omitted from the status text.
    s.minigame.running.shipNaming!.outcome = {
      kind: "won",
      entryId: 2,
      name: "Nebula",
      winner: s.players[1]!.character,
      points: 5,
      gloryAwarded: false,
    };
    render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} handlers={{ onVoteShipName }} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.getByRole("status").textContent).toContain("Nebula");
    expect(screen.getByRole("status").textContent).not.toContain("glory");
  });

  it("hides mutation forms and buttons in read-only views (no handlers)", () => {
    const { s, terminal } = makeCommsState();
    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <CommsCenter terminal={terminal} view={viewFor(s, "p0")} onAction={vi.fn()} initialTab="minigames" />
      </I18nextProvider>,
    );
    expect(screen.queryByRole("button", { name: "Schedule for tomorrow" })).toBeNull();
    expect(screen.getByText("No minigame scheduled.")).toBeTruthy();
    unmount();

    s.cycle = 5;
    s.minigame.running = {
      type: "ship_naming",
      day: 1,
      by: "p0",
      shipNaming: {
        entries: [{ id: 1, name: "Starlight", by: "p0" }],
        nextEntryId: 2,
        ballots: [],
        outcome: null,
      },
    };
    render(
      <I18nextProvider i18n={i18n}>
        <MinigameButton view={viewFor(s, "p0")} />
      </I18nextProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open minigame" }));
    expect(screen.queryByRole("button", { name: "Submit ballot" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Rank 1/i })).toBeNull();
  });

  it("replaces Daedalus with the winning ship name in SelfHud and CrewBar (#744)", () => {
    const s = sampleState();
    const { unmount } = render(
      <I18nextProvider i18n={i18n}>
        <SelfHud view={viewFor(s, "p0")} onInspect={() => {}} />
      </I18nextProvider>,
    );
    expect(screen.getByText(/Daedalus ·/)).toBeTruthy();
    unmount();

    s.shipName = "Starlight";
    const view = viewFor(s, "p0");
    render(
      <I18nextProvider i18n={i18n}>
        <SelfHud view={view} onInspect={() => {}} />
        <CrewBar {...crewProps(view)} />
      </I18nextProvider>,
    );
    expect(screen.getByText(/Starlight ·/)).toBeTruthy();
    expect(crewProps(view).shipName).toBe("Starlight");
  });

  it("updates the ID card when only the ship name changes (SelfHud is memoized)", () => {
    const s = sampleState();
    const before = viewFor(s, "p0");
    const onInspect = () => {};
    const card = (view: typeof before) => (
      <I18nextProvider i18n={i18n}>
        <SelfHud view={view} onInspect={onInspect} />
      </I18nextProvider>
    );
    const { rerender } = render(card(before));
    rerender(card({ ...before, shipName: "Starlight" }));
    expect(screen.getByText(/Starlight ·/)).toBeTruthy();
  });
});
