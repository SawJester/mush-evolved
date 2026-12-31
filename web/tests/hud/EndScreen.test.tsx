// @vitest-environment jsdom
//
// The post-game page (#632, #749) and commentary/upvote submission (#633).

import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CharacterId, CrewReveal, PlayerView, PostGameView } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { deadView, edenView } from "../../src/designKit/samples.ts";
import { EndScreen } from "../../src/hud/EndScreen.tsx";
import { SettingsDialog } from "../../src/hud/SettingsDialog.tsx";
import { loadPostGameDraft, postGameDraftKey } from "../../src/postGameDrafts.ts";
import type { SubmitOutcome } from "../../src/reliableSubmit.ts";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const CHARACTERS_SIX: CharacterId[] = ["jin_su", "frieda", "kuanti", "janice", "roland", "hua"];

function makePostGame(ids: { id: string; character: CharacterId }[], ended: boolean): PostGameView {
  return {
    entries: ids.map((p, i) => ({
      id: p.id,
      character: p.character,
      commentary: i === 1 ? "Great teamwork on day 2!" : null,
      upvotesReceived: ended ? (i === 1 ? 3 : 0) : null,
    })),
    mine: null,
  };
}

function makeEndedViewWithSix(): { view: PlayerView; postGame: PostGameView } {
  const crew: CrewReveal[] = CHARACTERS_SIX.map((character, i) => ({
    id: `p${i}`,
    name: `Player${i}`,
    isBot: false,
    character,
    role: i === 1 ? "mush" : "human",
    alive: i !== 2,
    glory: { score: (i + 1) * 10, byCause: {} },
    stats: {},
    skills: i === 1 ? ["pilot"] : [],
    ...(i === 1 && { mushSkills: ["fertile"] }),
    titles:
      i === 0
        ? [
            { id: "commander", held: [{ from: { day: 1, cycle: 1 }, to: { day: 2, cycle: 3 } }] },
            { id: "neron_admin", held: [{ from: { day: 1, cycle: 1 } }] },
          ]
        : [],
  }));
  const view: PlayerView = {
    ...edenView,
    you: { ...edenView.you, id: "p0", character: "jin_su" },
    crew,
  };
  const postGame = makePostGame(
    crew.map((c) => ({ id: c.id, character: c.character })),
    true,
  );
  return { view, postGame };
}

function makeEarlyViewWithSix(): { view: PlayerView; postGame: PostGameView } {
  const view: PlayerView = {
    ...deadView,
    phase: "playing",
    winner: null,
    ending: null,
    crew: null,
    you: { ...deadView.you, id: "p0", character: "jin_su", alive: false },
  };
  const postGame = makePostGame(
    CHARACTERS_SIX.map((character, i) => ({ id: `p${i}`, character })),
    false,
  );
  return { view, postGame };
}

describe("EndScreen post-game page (#632, #633, #749)", () => {
  it("early state shows characters and commentary only, with no names, roles, glory, counts, verdict or art", () => {
    const { view, postGame } = makeEarlyViewWithSix();
    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} open onOpenChange={() => {}} onSubmitPostGame={() => undefined} replayId="room-1" />
      </MemoryRouter>,
    );

    expect(screen.getByText(/game is still running/i)).toBeTruthy();
    expect(screen.getByText("Great teamwork on day 2!")).toBeTruthy();
    // No player names, roles, glory, upvote counts, or replay link in early state.
    expect(screen.queryByText("Player1")).toBeNull();
    expect(screen.queryByText("Mush")).toBeNull();
    expect(screen.queryByText("Human")).toBeNull();
    expect(screen.queryByText(/Glory:/i)).toBeNull();
    expect(screen.queryByText(/^\d+ upvotes?$/i)).toBeNull();
    expect(screen.queryByText("Watch the replay")).toBeNull();
    // Never an upvote button for yourself (p0 = Kim Jin Su).
    expect(screen.queryByRole("button", { name: /Upvote Kim Jin Su/i })).toBeNull();
    expect(screen.getByRole("button", { name: /Upvote Frieda Bergmann/i })).toBeTruthy();
  });

  it("early state shows Mush only for seats the viewer's own view marks Mush (#749)", () => {
    const { view, postGame } = makeEarlyViewWithSix();
    const marked = { ...view, players: view.players.map((p, i) => (i === 0 ? { ...p, id: "p1", mush: true as const } : p)) };
    render(
      <MemoryRouter>
        <EndScreen view={marked} postGame={postGame} open onOpenChange={() => {}} onSubmitPostGame={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.getAllByText("Mush")).toHaveLength(1);
    expect(screen.queryByText("Human")).toBeNull();
  });

  it("early state after submitting shows the viewer's own upvotes read-only, never totals (#749)", () => {
    const { view, postGame } = makeEarlyViewWithSix();
    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={{ ...postGame, mine: { commentary: null, upvotes: ["p1"] } }} open onOpenChange={() => {}} onSubmitPostGame={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /Upvote/i })).toBeNull();
    expect(screen.getByRole("img", { name: "You upvoted Frieda Bergmann" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "You didn't upvote Lai Kuan Ti" })).toBeTruthy();
    expect(screen.queryByText(/^\d+ upvotes?$/i)).toBeNull();
  });

  it("ended multiplayer state shows verdict, rows with names, roles, dead marker, glory, counts, commentary and replay link", () => {
    const { view, postGame: unsubmitted } = makeEndedViewWithSix();
    // Totals replace the upvote toggles once the viewer has submitted (#749).
    const postGame = { ...unsubmitted, mine: { commentary: null, upvotes: ["p1"] } };
    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} open onOpenChange={() => {}} onSubmitPostGame={() => undefined} replayId="room-42" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /Upvote/i })).toBeNull();

    expect(screen.getByText(/reached Eden/i)).toBeTruthy();
    expect(screen.getByText("Player1")).toBeTruthy();
    expect(screen.getByText("Mush")).toBeTruthy();
    expect(screen.getByAltText("Dead")).toBeTruthy();
    expect(screen.getByText("Glory: 20")).toBeTruthy();
    expect(screen.getByText("3 upvotes")).toBeTruthy();
    expect(screen.getByText("Great teamwork on day 2!")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Watch the replay" }).getAttribute("href")).toBe("/replay/room-42");
  });

  it("shows the staff action only once a multiplayer game has ended (#663)", () => {
    const show = (view: PlayerView, postGame: PostGameView | null) => {
      cleanup();
      render(
        <MemoryRouter>
          <EndScreen view={view} postGame={postGame} staffAction={<p>staff action</p>} />
        </MemoryRouter>,
      );
      return screen.queryByText("staff action") !== null;
    };
    const ended = makeEndedViewWithSix();
    const early = makeEarlyViewWithSix();
    expect(show(ended.view, ended.postGame)).toBe(true);
    expect(show(ended.view, null)).toBe(false);
    expect(show(early.view, early.postGame)).toBe(false);
  });

  it("ended: tabs for the overview, stats, and each tracker where global chat is readable; early: the overview only", async () => {
    const user = userEvent.setup();
    const withStats: PlayerView = { ...edenView, crew: edenView.crew!.map((m, i) => (i === 0 ? { ...m, stats: { rooms_moved: 7 } } : m)) };
    const { unmount } = render(
      <MemoryRouter>
        <EndScreen view={withStats} />
      </MemoryRouter>,
    );
    // Each tracker is its own tab, named by its feature (the tab shows the feature's icon).
    const tabs = () => screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label") ?? t.textContent);
    const trackers = ["Research", "NERON projects", "Comms center", "Botany", "PILGRED repair", "Astrophysics"];
    expect(tabs()).toEqual(["Overview", "Stats", ...(withStats.readChannels.includes("global") ? trackers : [])]);
    await user.click(screen.getByRole("tab", { name: "Stats" }));
    expect(screen.getByRole("rowheader", { name: "Rooms moved" })).toBeTruthy();
    expect(screen.getByRole("cell", { name: "7" })).toBeTruthy();
    unmount();

    const { view, postGame } = makeEarlyViewWithSix();
    render(
      <MemoryRouter>
        <EndScreen view={{ ...view, readChannels: [] }} postGame={postGame} onSubmitPostGame={() => undefined} />
      </MemoryRouter>,
    );
    expect(tabs()).toEqual(["Overview"]);
  });

  it("ended rows show skills, the Mush toggle on a Mush seat only, and every title held with its tenure tooltip (#750, #751)", async () => {
    const user = userEvent.setup();
    const { view, postGame } = makeEndedViewWithSix();
    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} />
      </MemoryRouter>,
    );
    const rows = screen.getAllByRole("listitem").filter((li) => li.classList.contains("end-row"));
    // Highest glory first: the scores rise with the seat number.
    expect(rows.map((row) => row.querySelector(".end-crew-player")?.textContent)).toEqual(["Player5", "Player4", "Player3", "Player2", "Player1", "Player0"]);
    const mushRow = rows[4]!;
    const titledRow = rows[5]!;
    // Only the Mush seat (p1) has the toggle; it swaps the human skills for the Mush ones.
    expect(screen.getAllByRole("button", { name: "Mush skills" })).toHaveLength(1);
    expect(within(titledRow).queryByRole("button", { name: "Mush skills" })).toBeNull();
    const toggle = within(mushRow).getByRole("button", { name: "Mush skills" });
    expect(mushRow.querySelectorAll(".skill-slots li")).toHaveLength(1);
    await user.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(mushRow.querySelector(".skill-slots-mush")).toBeTruthy();
    const titles = within(titledRow).getByRole("list", { name: "Titles" });
    const commander = within(titles).getByRole("button", { name: "Commander" });
    const neronAdmin = within(titles).getByRole("button", { name: "NERON Admin" });
    await user.click(commander);
    expect(screen.getByText("Held from Day 1, Cycle 1 to Day 2, Cycle 3")).toBeTruthy();
    await user.click(neronAdmin);
    expect(screen.getByText("Held from Day 1, Cycle 1")).toBeTruthy();
    expect(within(mushRow).queryByRole("list", { name: "Titles" })).toBeNull();
  });

  it("single player and replay omit commentary, upvotes and submission controls", () => {
    const { view } = makeEndedViewWithSix();
    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={null} open onOpenChange={() => {}} />
      </MemoryRouter>,
    );

    expect(screen.getByText("Player1")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Leave ship" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Upvote/i })).toBeNull();
    expect(screen.queryByRole("link", { name: "Watch the replay" })).toBeNull();
  });

  it("enforces max 4 upvotes, disables remaining toggles, and persists draft across reopen", async () => {
    const user = userEvent.setup();
    const { view, postGame } = makeEndedViewWithSix();
    const draftKey = postGameDraftKey("room-1", "tok-1");
    const { rerender } = render(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} draftKey={draftKey} open onOpenChange={() => {}} onSubmitPostGame={() => undefined} />
      </MemoryRouter>,
    );

    const textarea = screen.getByLabelText(/Final commentary/i);
    await user.type(textarea, "Well played!");
    expect(screen.getByText("12 / 500")).toBeTruthy();
    expect(screen.getByText("4 upvotes left")).toBeTruthy();

    const toggles = screen.getAllByRole("button", { name: /^Upvote /i });
    expect(toggles).toHaveLength(5);
    await user.click(toggles[0]!);
    await user.click(toggles[1]!);
    await user.click(toggles[2]!);
    await user.click(toggles[3]!);

    expect(screen.getByText("0 upvotes left")).toBeTruthy();
    // The 5th (unselected) toggle is now disabled; already-selected ones stay enabled.
    expect((toggles[4] as HTMLButtonElement).disabled).toBe(true);
    expect((toggles[0] as HTMLButtonElement).disabled).toBe(false);

    // Close and reopen: draft is preserved.
    rerender(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} draftKey={draftKey} open={false} onOpenChange={() => {}} onSubmitPostGame={() => undefined} />
      </MemoryRouter>,
    );
    rerender(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} draftKey={draftKey} open onOpenChange={() => {}} onSubmitPostGame={() => undefined} />
      </MemoryRouter>,
    );
    expect((screen.getByLabelText(/Final commentary/i) as HTMLTextAreaElement).value).toBe("Well played!");
    expect(screen.getByText("0 upvotes left")).toBeTruthy();
    expect(loadPostGameDraft(draftKey)).toEqual({ commentary: "Well played!", upvotes: ["p5", "p4", "p3", "p2"] });
  });

  it("confirms when upvotes remain unused, keeps draft on refusal, and clears draft on success", async () => {
    const user = userEvent.setup();
    const { view, postGame } = makeEndedViewWithSix();
    const draftKey = postGameDraftKey("room-2", "tok-2");
    let answer!: (outcome: SubmitOutcome) => void;
    const onSubmit = vi.fn(() => new Promise<SubmitOutcome>((resolve) => (answer = resolve)));

    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} draftKey={draftKey} open onOpenChange={() => {}} onSubmitPostGame={onSubmit} />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Final commentary/i), "GG!");
    await user.click(screen.getByRole("button", { name: /Upvote Frieda Bergmann/i }));

    // 3 upvotes left -> clicking Leave ship opens confirmation.
    await user.click(screen.getByRole("button", { name: "Leave ship" }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(/3 upvotes left to hand out/i)).toBeTruthy();

    // Go back cancels without submitting.
    await user.click(screen.getByRole("button", { name: "Go back" }));
    expect(onSubmit).not.toHaveBeenCalled();

    // Leave anyway submits.
    await user.click(screen.getByRole("button", { name: "Leave ship" }));
    await user.click(screen.getByRole("button", { name: "Leave anyway" }));
    expect(onSubmit).toHaveBeenCalledWith("GG!", ["p1"]);

    // Moderation refusal keeps draft and shows error.
    await act(async () => answer({ ok: false, failure: { error: "invalid_upvote" } }));
    expect(screen.getByRole("alert").textContent).toMatch(/not valid/i);
    expect((screen.getByLabelText(/Final commentary/i) as HTMLTextAreaElement).value).toBe("GG!");
    expect(loadPostGameDraft(draftKey).commentary).toBe("GG!");

    // Retry and succeed -> clears draft.
    await user.click(screen.getByRole("button", { name: "Leave ship" }));
    await user.click(screen.getByRole("button", { name: "Leave anyway" }));
    await act(async () => answer({ ok: true }));
    expect(loadPostGameDraft(draftKey)).toEqual({ commentary: "", upvotes: [] });
  });

  it("submits directly without confirmation when all 4 upvotes are used", async () => {
    const user = userEvent.setup();
    const { view, postGame } = makeEndedViewWithSix();
    const onSubmit = vi.fn(() => Promise.resolve<SubmitOutcome>({ ok: true }));

    render(
      <MemoryRouter>
        <EndScreen view={view} postGame={postGame} open onOpenChange={() => {}} onSubmitPostGame={onSubmit} />
      </MemoryRouter>,
    );

    const toggles = screen.getAllByRole("button", { name: /^Upvote /i });
    for (let i = 0; i < 4; i++) await user.click(toggles[i]!);
    await user.click(screen.getByRole("button", { name: "Leave ship" }));
    expect(onSubmit).toHaveBeenCalledWith("", ["p5", "p4", "p3", "p2"]);
  });

  it("Settings dead-leave opens post-game in multiplayer, and keeps inline confirm in single player", async () => {
    const user = userEvent.setup();
    const onLeaveShip = vi.fn();
    const onOpenPostGame = vi.fn();

    const { rerender } = render(
      <SettingsDialog
        cheatsAllowed={false}
        activeCheats={[]}
        onCheat={() => {}}
        onRoleCheat={() => {}}
        onLeaveShip={onLeaveShip}
        onOpenPostGame={onOpenPostGame}
        leaveShip="dead"
        onLeave={() => {}}
        open
        onOpenChange={() => {}}
        hideTrigger
      />,
    );

    await user.click(screen.getByRole("button", { name: "Leave ship" }));
    expect(onOpenPostGame).toHaveBeenCalledTimes(1);
    expect(onLeaveShip).not.toHaveBeenCalled();

    // Single player: no onOpenPostGame -> inline confirmation.
    rerender(
      <SettingsDialog
        cheatsAllowed={false}
        activeCheats={[]}
        onCheat={() => {}}
        onRoleCheat={() => {}}
        onLeaveShip={onLeaveShip}
        leaveShip="dead"
        onLeave={() => {}}
        open
        onOpenChange={() => {}}
        hideTrigger
      />,
    );

    await user.click(screen.getByRole("button", { name: "Leave ship" }));
    const group = screen.getByRole("group", { name: "Leave ship" });
    await user.click(within(group).getByRole("button", { name: "Leave the ship" }));
    expect(onLeaveShip).toHaveBeenCalledTimes(1);
  });
});
