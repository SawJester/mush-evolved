// The browser's back button (or gesture) in the phone layout (#847): it goes up one level on the panel on screen
// instead of leaving the game.
//
// - Each bottom-nav panel reports its next step up, or null (GameView the room's and Inspect's, the iTrackie its own).
//   Only the panel on screen counts.
// - While there is a step, one extra history entry with the same URL sits on top of the game's (the "back entry"). A
//   back press pops it, which runs the step; if another step remains, the entry is added again.
// - When the last step goes away some other way (an ×, a re-tap, the item gone), the entry is popped without running
//   anything. Forward onto a leftover one is undone the same way, so it never reopens anything.
// - The entry copies React Router's `history.state` (its key and index) and adds a mark, so to the router it is the
//   same location. The mark survives a reload, which is how a new page knows it is on one.

import { useEffect, useState } from "react";
import type { MobilePanel } from "./BottomNav.tsx";

export type BackStep = (() => void) | null;
/** Reports the step up on one panel. Stable, so it can be a memoized component's prop. */
export type ReportBackStep = (panel: MobilePanel, step: BackStep) => void;

const MARK = "mush2BackEntry";

const onBackEntry = (): boolean => (history.state as Record<string, unknown> | null)?.[MARK] === true;
const marked = () => ({ ...(history.state as object | null), [MARK]: true });

// Popping the entry ourselves is asynchronous: until its popstate, `dropping` is set and `afterDrop` waits.
let dropping = false;
let afterDrop: (() => void) | null = null;

function dropEntry(then: () => void) {
  afterDrop = then;
  if (dropping) return;
  dropping = true;
  window.addEventListener(
    "popstate",
    () => {
      dropping = false;
      const next = afterDrop;
      afterDrop = null;
      next?.();
    },
    { once: true },
  );
  history.back();
}

/** Runs `leave` (a navigation away from the game) with the back entry gone, so it isn't left behind in the history. */
export function leaveBackEntry(leave: () => void): void {
  if (onBackEntry()) dropEntry(leave);
  else leave();
}

function createBackButton() {
  const steps: Record<MobilePanel, BackStep> = { inspect: null, room: null, itrackie: null };
  let panel: MobilePanel | null = null;
  let held = onBackEntry();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The game's own path: once something navigated away, the history is no longer ours to touch. */
  const path = location.pathname;
  const step = () => (panel ? steps[panel] : null);

  const sync = () => {
    timer = undefined;
    if (dropping || location.pathname !== path) return;
    if (step()) {
      if (!held) history.pushState(marked(), "");
      // The router replaced the entry's state (a replay writes its position to the URL): mark it again.
      else if (!onBackEntry()) history.replaceState(marked(), "");
      held = true;
    } else if (held) {
      if (!onBackEntry()) history.replaceState(marked(), "");
      dropEntry(() => {
        held = onBackEntry();
        sync();
      });
    }
  };
  // Once per task, so steps changing together (a panel switch that also opens a thread) don't drop and re-add the entry.
  const schedule = () => {
    timer ??= setTimeout(sync, 0);
  };

  const onPop = () => {
    if (dropping) return;
    const popped = held && !onBackEntry();
    held = onBackEntry();
    if (popped) step()?.();
    schedule();
  };

  const report: ReportBackStep = (which, next) => {
    steps[which] = next;
    schedule();
  };

  return {
    report,
    /** The panel on screen, or null while back is the browser's own (desktop). */
    show: (next: MobilePanel | null) => {
      panel = next;
      schedule();
    },
    start: () => {
      window.addEventListener("popstate", onPop);
      schedule();
      return () => {
        window.removeEventListener("popstate", onPop);
        clearTimeout(timer);
        timer = undefined;
      };
    },
  };
}

/** Owns the back entry for one game screen. `panel` is the one on screen, or null to leave back to the browser. */
export function useBackButton(panel: MobilePanel | null, steps: { room: BackStep; inspect: BackStep }): ReportBackStep {
  const [button] = useState(createBackButton);
  useEffect(() => button.start(), [button]);
  // Every render: the steps close over the current state, and the entry may need its mark back.
  useEffect(() => {
    button.report("room", steps.room);
    button.report("inspect", steps.inspect);
    button.show(panel);
  });
  return button.report;
}
