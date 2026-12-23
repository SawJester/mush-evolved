// Tactical and world intents (#590, part of #585): an action, a Superkube option, clearing the queue, a cheat, leaving.
//
// Each goes out once, with a `reqId`, on the socket open now, and is never sent again: unlike chat or a form, a resend
// after a reconnect could execute a move cycles out of date (someone moved, AP changed). The fresh view after
// reconnecting shows what took effect. A refusal shows its reason as an error notice (as the server's `error` frame
// did before acks). An outcome the client can't know (the socket closed or the ack never came) shows one notice, "That
// action may not have gone through", however many were in flight then: the first one lost warns, and covers every
// other send still waiting at that moment.
//
// Not for the free-text action dialogs (Tell joke, Write post-it), which keep their draft and show the error inline
// (`requestReliably` directly), nor for pop-up dismissals (Acknowledgements.tsx), which reconcile against the view.

import type { AckedClientMessage } from "@mush2/shared";
import type { GameTransport } from "./gameTransport.ts";
import { requestReliably, type SubmitOutcome } from "./reliableSubmit.ts";

export interface ActionNotices {
  /** The server refused it: its refusal code. */
  refused(code: string): void;
  /** One or more sends whose outcome is unknown. Called once per batch. */
  uncertain(): void;
}

export interface ActionSends {
  /** Sends `msg` once; resolves with its outcome, after any notice it gave. */
  send(msg: AckedClientMessage): Promise<SubmitOutcome>;
}

export function createActionSends(transport: GameTransport, notices: ActionNotices, now?: () => number): ActionSends {
  /** Sends waiting for their answer. */
  const pending = new Set<object>();
  /** Waiting sends a warning already covers: they end silently if lost. */
  const covered = new Set<object>();
  return {
    send(msg) {
      const token = {};
      pending.add(token);
      return requestReliably(transport, msg, { resend: false, reuse: false }, now).then((outcome) => {
        pending.delete(token);
        const wasCovered = covered.delete(token);
        if (!outcome.ok && outcome.failure) {
          if ("error" in outcome.failure) notices.refused(outcome.failure.error);
          else if (!wasCovered) {
            notices.uncertain();
            for (const t of pending) covered.add(t);
          }
        }
        return outcome;
      });
    },
  };
}
