// @vitest-environment jsdom
//
// The landing warning's gate (#832): an action that would leave a pilot short of the AP to land waits for an answer.
// Going back sends nothing, confirming sends once. When to warn is tested in shared/tests/landingWarning.test.ts.

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { interfaceId, patrolShip, viewFor, type Action, type GameClientMessage, type GameState } from "@mush2/shared";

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

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { GameView } from "../../src/GameView.tsx";
import { LandingWarningDialog } from "../../src/hud/LandingWarningDialog.tsx";
import { TellJokeDialog, type TellJoke } from "../../src/hud/TellJokeDialog.tsx";
import { setSinglePress } from "../../src/pressMode.ts";
import type { SubmitOutcome } from "../../src/reliableSubmit.ts";
import { useLandingGate } from "../../src/useLandingGate.ts";
import { act as play, addHunters, giveItems, moveTo, SAMPLE_SEAT, sampleState } from "../../src/designKit/sampleView.ts";

const SHIP = patrolShip("PATROL_SHIP_A_0")!;
const TAKEOFF: Action = { type: "takeoff", equipment: interfaceId(SHIP) };
const JOKE: TellJoke = { type: "tell_joke", target: "p1", text: "" };

beforeEach(() => setSinglePress(true)); // which must not skip the warning
afterEach(() => {
  cleanup();
  setSinglePress(false);
});

function withAp(state: GameState, ap: number): GameState {
  const next = structuredClone(state);
  next.players.find((p) => p.id === SAMPLE_SEAT)!.ap = ap;
  return next;
}
/** The kit seat in the bay, allowed to fly, with `ap`. */
function docked(ap: number): GameState {
  const s = moveTo(sampleState(), SHIP.bay);
  s.bios.crew_lock = "projects";
  return withAp(s, ap);
}
const flying = (ap: number) => withAp(addHunters(play(docked(12), TAKEOFF), 1), ap);

const dialog = () => screen.queryByRole("dialog", { name: "Not enough AP to land" });
const answer = (name: string) => userEvent.click(within(dialog()!).getByRole("button", { name }));

function show(state: GameState) {
  const sent: GameClientMessage[] = [];
  const send = (m: GameClientMessage) => void sent.push(m);
  const el = (s: GameState) => <GameView view={viewFor(s, SAMPLE_SEAT)} send={send} onLeave={() => {}} />;
  const { rerender } = render(el(state));
  return { actions: () => sent.flatMap((m) => (m.type === "action" ? [m.action] : [])), update: (s: GameState) => rerender(el(s)) };
}

describe("in flight", () => {
  const shoot = () => userEvent.click(document.querySelector<HTMLElement>(".space-shoot")!);

  it("holds a shot that leaves too little: going back sends nothing, confirming sends it once", async () => {
    const { actions } = show(flying(2));
    await shoot();
    expect(dialog()!.textContent).toContain("This would leave you with 1 AP. Landing costs 2 AP, so you would wait about 1 cycle to land.");
    expect(actions()).toEqual([]);
    await answer("Go back");
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([]);
    await shoot();
    await answer("Do it anyway");
    expect(dialog()).toBeNull();
    expect(actions()).toMatchObject([{ type: "patrol_attack", equipment: `${SHIP.id}:PATROL_COMMAND` }]);
  });

  it("counts shots the view doesn't show yet, and stops counting them once it does", async () => {
    const { actions, update } = show(flying(4));
    await shoot();
    await shoot();
    expect(dialog()).toBeNull();
    await shoot();
    expect(dialog()).not.toBeNull();
    expect(actions()).toHaveLength(2);
    await answer("Go back");
    update(flying(3));
    await shoot();
    expect(dialog()).toBeNull();
    expect(actions()).toHaveLength(3);
  });

  it("closes without sending when the flight ends under it", async () => {
    const { actions, update } = show(flying(2));
    await shoot();
    expect(dialog()).not.toBeNull();
    update(docked(2));
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([]);
  });
});

/** The free-text dialog under the real gate, as GameView wires them. */
function JokeUnderGate({ state, onSend }: { state: GameState; onSend: (a: Action) => Promise<SubmitOutcome> }) {
  const [offer, setOffer] = useState<TellJoke | null>(JOKE);
  const [view] = useState(() => viewFor(state, SAMPLE_SEAT));
  const gate = useLandingGate(view);
  return (
    <>
      <TellJokeDialog offer={offer} listenerName="Chun" onClose={() => setOffer(null)} onAction={(a) => gate.hold(a, () => onSend(a)) ?? onSend(a)} />
      <LandingWarningDialog warning={gate.held?.warning ?? null} onAnswer={gate.answer} />
    </>
  );
}

describe("a joke that triggers the warning", () => {
  const field = () => document.querySelector<HTMLTextAreaElement>("textarea");
  async function write(outcome: SubmitOutcome = { ok: true }) {
    const s = moveTo(flying(3), SHIP.id, "p1");
    s.players.find((p) => p.id === SAMPLE_SEAT)!.skills.push("optimistic");
    const onSend = vi.fn(async (): Promise<SubmitOutcome> => outcome);
    render(<JokeUnderGate state={s} onSend={onSend} />);
    // Base UI focuses the field a frame after opening; focus anywhere else would eat the typing (a space presses ×).
    await waitFor(() => expect(document.activeElement).toBe(field()));
    await userEvent.type(field()!, "Knock knock");
    await userEvent.click(screen.getByRole("button", { name: "Tell it" }));
    expect(dialog()).not.toBeNull();
    return onSend;
  }

  it.each(["button", "Escape"])("keeps the draft on going back with %s, with no error, ready to send again", async (how) => {
    const onSend = await write();
    if (how === "button") await answer("Go back");
    else await userEvent.keyboard("{Escape}");
    expect(dialog()).toBeNull();
    expect(field()!.value).toBe("Knock knock");
    expect(screen.queryByText(/Not sent/)).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Tell it" }));
    expect(dialog()).not.toBeNull();
  });

  it("sends it once and closes on confirming", async () => {
    const onSend = await write();
    await answer("Do it anyway");
    expect(onSend).toHaveBeenCalledExactlyOnceWith({ ...JOKE, text: "Knock knock" });
    await waitFor(() => expect(field()).toBeNull());
  });

  it("keeps the draft, with the reason, when it is confirmed and then refused", async () => {
    const onSend = await write({ ok: false, failure: { error: "chat_too_fast" } });
    await answer("Do it anyway");
    expect(onSend).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByText(/Not sent/)).toBeTruthy());
    expect(field()!.value).toBe("Knock knock");
  });
});

describe("a takeoff with critical items", () => {
  it("asks about landing first, then the items, and doesn't ask again", async () => {
    const { actions } = show(giveItems(docked(3), ["wrench"]));
    const name = /Patrol|Longane/i;
    await userEvent.click(screen.getAllByRole("button", { name })[0]!);
    await userEvent.click(screen.getAllByRole("button", { name: /Take off/ })[0]!);
    expect(dialog()).not.toBeNull();
    await answer("Do it anyway");
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Leave them behind and launch" }));
    expect(dialog()).toBeNull();
    expect(actions()).toEqual([{ ...TAKEOFF, critical: "leave" }]);
  });
});
