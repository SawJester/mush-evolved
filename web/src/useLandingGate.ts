// Holds an action behind the landing warning (#832, shared/src/landingWarning.ts) until the player answers. GameView's
// `act` asks `hold` before sending anything; LandingWarningDialog shows `held` and calls `answer`.

import { landingWarning, type Action, type LandingWarning, type PlayerView } from "@mush2/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SubmitOutcome, Submitted } from "./reliableSubmit.ts";

export interface HeldAction {
  warning: LandingWarning;
  /** Sends the action, or opens the launch dialog. */
  go: () => Submitted;
  /** Settles what `hold` returned. */
  settle: (outcome: Submitted | SubmitOutcome) => void;
}

/** The player went back: nothing was sent and nothing failed. */
const WENT_BACK: SubmitOutcome = { ok: false, failure: null };
const SENT: SubmitOutcome = { ok: true };

export function useLandingGate(view: PlayerView) {
  const [held, setHeld] = useState<HeldAction | null>(null);
  const current = useRef<HeldAction | null>(null);
  /** Actions sent that no view shows yet, so quick presses count each other. Its ack comes just before its view. */
  const unseen = useRef<{ action: Action; acked: boolean }[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `view` is the trigger: a new one shows every action acked before it.
  useEffect(() => {
    unseen.current = unseen.current.filter((s) => !s.acked);
  }, [view]);

  const track = useCallback((action: Action, submitted: Submitted) => {
    if (!submitted) return;
    const entry = { action, acked: false };
    unseen.current.push(entry);
    void submitted.then((outcome) => {
      if (outcome.ok) entry.acked = true;
      else unseen.current = unseen.current.filter((s) => s !== entry);
    });
  }, []);

  /** Answers the open warning: `go` does the action once, otherwise nothing is sent. */
  const answer = useCallback((go: boolean) => {
    const was = current.current;
    if (!was) return;
    current.current = null;
    setHeld(null);
    was.settle(go ? (was.go() ?? SENT) : WENT_BACK);
  }, []);

  /** Opens the warning if `action` needs one and returns its answer to come; null when it may go ahead. */
  const hold = (action: Action, go: () => Submitted): Promise<SubmitOutcome> | null => {
    const warning = landingWarning(view, action, unseen.current.map((s) => s.action));
    if (!warning) return null;
    answer(false);
    return new Promise<SubmitOutcome>((resolve) => {
      const next: HeldAction = { warning, go, settle: (outcome) => resolve(outcome as SubmitOutcome | Promise<SubmitOutcome>) };
      current.current = next;
      setHeld(next);
    });
  };

  // Landed, died, changed body or the game ended while it was open: the warning no longer applies.
  const { id, room, alive } = view.you;
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are triggers.
  useEffect(() => () => answer(false), [id, room, alive, view.phase, answer]);

  return { held, hold, track, answer };
}
