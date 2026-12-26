// The browser's back button (or gesture) in the phone layout (#847): it goes up one level on the panel on screen
// instead of leaving the game.
//
// - Each bottom-nav panel reports its next step up, or null (GameView the room's and Inspect's, the iTrackie its own).
//   Only the panel on screen counts.
// - An open dialog comes before every panel (#848): `useDialogBack` puts its step on one shared stack, and a back press
//   runs the top one only. The shared frames (FramedDialog, PopPanel, TerminalDialog) register themselves; a screen
//   inside a dialog with its own Back button registers that above its dialog's.
// - While there is a step, one extra history entry with the same URL sits on top of the game's (the "back entry"). A
//   back press pops it, which runs the step; if another step remains, the entry is added again.
// - When the last step goes away some other way (an ×, a re-tap, the item gone), the entry is popped without running
//   anything. Forward onto a leftover one is undone the same way, so it never reopens anything.
// - The entry copies React Router's `history.state` (its key and index) and adds a mark, so to the router it is the
//   same location. The mark survives a reload, which is how a new page knows it is on one.

import { useEffect, useRef, useState } from "react";
import type { MobilePanel } from "./BottomNav.tsx";

export type BackStep = (() => void) | null;
/** Reports the step up on one panel. Stable, so it can be a memoized component's prop. */
export type ReportBackStep = (panel: MobilePanel, step: BackStep) => void;

/** Which dialogs are drawn over which, as their z-index in the CSS: a higher one is on top even if it opened first. */
export const DIALOG_LAYER = { modal: 0, confirm: 1, sheet: 2, page: 3 } as const;

interface DialogStep {
  layer: number;
  run: () => void;
}
/** The open dialogs' steps, in the order they opened. Shared, since dialogs open from anywhere in the game screen. */
let dialogSteps: DialogStep[] = [];
const dialogListeners = new Set<() => void>();

const topDialogStep = (): BackStep => dialogSteps.reduce<DialogStep | null>((top, s) => (top && top.layer > s.layer ? top : s), null)?.run ?? null;

function addDialogStep(step: DialogStep): () => void {
  const changed = () => {
    for (const listener of dialogListeners) listener();
  };
  dialogSteps = [...dialogSteps, step];
  changed();
  return () => {
    dialogSteps = dialogSteps.filter((s) => s !== step);
    changed();
  };
}

/**
 * What the phone's back button does while a dialog, or a screen inside one, is open; null while it isn't. It must only
 * dismiss, as the × or Back button does. One that can't be dismissed still passes a step (that does nothing), so back
 * doesn't act on what is behind it.
 */
export function useDialogBack(step: BackStep, layer: number = DIALOG_LAYER.modal): void {
  const latest = useRef(step);
  useEffect(() => {
    latest.current = step;
  });
  const open = step !== null;
  useEffect(() => (open ? addDialogStep({ layer, run: () => latest.current?.() }) : undefined), [open, layer]);
}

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
  let dialogs = false;
  let held = onBackEntry();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The game's own path: once something navigated away, the history is no longer ours to touch. */
  const path = location.pathname;
  const step = () => (dialogs ? topDialogStep() : null) ?? (panel ? steps[panel] : null);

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
    /** The panel on screen, or null for none, and whether open dialogs count (not on desktop). */
    show: (next: MobilePanel | null, withDialogs: boolean) => {
      panel = next;
      dialogs = withDialogs;
      schedule();
    },
    start: () => {
      window.addEventListener("popstate", onPop);
      dialogListeners.add(schedule);
      schedule();
      return () => {
        window.removeEventListener("popstate", onPop);
        dialogListeners.delete(schedule);
        clearTimeout(timer);
        timer = undefined;
      };
    },
  };
}

/**
 * Owns the back entry for one game screen. `panel` is the one on screen, or null when none has a step (a coma, desktop).
 * `phone`: the phone layout, where an open dialog takes the press first; otherwise back is the browser's own.
 */
export function useBackButton(panel: MobilePanel | null, steps: { room: BackStep; inspect: BackStep }, phone: boolean): ReportBackStep {
  const [button] = useState(createBackButton);
  useEffect(() => button.start(), [button]);
  // Every render: the steps close over the current state, and the entry may need its mark back.
  useEffect(() => {
    button.report("room", steps.room);
    button.report("inspect", steps.inspect);
    button.show(panel, phone);
  });
  return button.report;
}
