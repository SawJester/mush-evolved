// Reliable form submissions (#589, part of #585): a form keeps what the player typed until the server acks it.
//
// `requestReliably` sends one message with a `reqId` and resolves with the server's answer, or with `offline` /
// `timeout` when none comes. With `resend` (the default, for forms) a message that didn't go out, or whose socket
// dropped before its ack, goes out again with the same `reqId` once when the socket next opens, until
// `RESEND_DEADLINE_MS` after the submit; the server applies a `reqId` at most once (#587). Without it (#590's action
// dialogs) there is one attempt on the socket open now, failing when it closes or after `ACK_WAIT_MS`.
//
// Submitting the same message again after a lost answer reuses its `reqId` (as #588's Retry does), so one that
// landed with only its ack lost is acked again, never applied twice. Any change to the message is a new one: the
// key is the message itself. Ids are kept for `REUSE_MS`, inside the server's two minutes of memory.
//
// Components hold the state with `useSubmitState`: intent props (`onAnnounce`, `onShareReport`, …) return the
// `Submitted` from `GameView`'s `request`, or nothing where nothing waits (the design kit, tests with a spy `send`),
// which counts as success at once. `useReliableSubmit` does both for a component that builds its own message.

import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "i18next";
import { MAX_CHAT_LENGTH, MAX_CHAT_LINES, type AckedClientMessage } from "@mush2/shared";
import type { GameTransport } from "./gameTransport.ts";
import { useGameTransport } from "./gameTransportContext.tsx";
import { dynamicKey } from "./i18n/dynamicKey.ts";
import { newReqId } from "./reqId.ts";
import { showError, showSuccess } from "./Toasts.tsx";

/** How long after a resending submit its answer may take, across one reconnect. */
export const RESEND_DEADLINE_MS = 10_000;
/** How long a single-attempt submit waits for its ack. */
export const ACK_WAIT_MS = 10_000;
/** How long an unanswered message's `reqId` is reused by an identical resubmit. */
export const REUSE_MS = 90_000;

/** Why a submission didn't go through: the server's refusal code, or the client's own `offline` or `timeout`. */
export type SubmitFailure = { error: string } | { lost: "offline" | "timeout" };
/** `failure` is null when the player went back at a confirmation (useLandingGate.ts): nothing was sent, nothing to report. */
export type SubmitOutcome = { ok: true } | { ok: false; failure: SubmitFailure | null };
/** What an intent prop returns: the server's answer to come, or nothing when nothing waits for one. */
export type Submitted = Promise<SubmitOutcome> | void;

export interface RequestOptions {
  /** Send again once across a reconnect (default); false: one attempt on the socket open now. */
  resend?: boolean;
  /** Reuse an unanswered identical message's `reqId` on resubmit (default); false for non-idempotent toggles like `toggleCheckbox`. */
  reuse?: boolean;
}

/** Unanswered messages' ids, by message, per transport. */
const reusable = new WeakMap<GameTransport, Map<string, { reqId: string; at: number }>>();

export function requestReliably(transport: GameTransport, msg: AckedClientMessage, { resend = true, reuse = true }: RequestOptions = {}, now: () => number = Date.now): Promise<SubmitOutcome> {
  let ids = reuse ? reusable.get(transport) : undefined;
  if (reuse && !ids) reusable.set(transport, (ids = new Map()));
  const key = reuse ? JSON.stringify(msg) : "";
  if (ids) {
    const t = now();
    for (const [k, v] of ids) if (t - v.at > REUSE_MS) ids.delete(k);
  }
  const kept = ids?.get(key);
  const reqId = kept?.reqId ?? newReqId();
  if (ids && !kept) ids.set(key, { reqId, at: now() });

  return new Promise((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let wasOpen = transport.isOpen();
    let resent = false;
    const finish = (outcome: SubmitOutcome) => {
      if (done) return;
      done = true;
      offAck();
      offConnection();
      clearTimeout(timer);
      // Lost: kept for an identical resubmit. Acked, or refused (the server remembers no refusal): forgotten.
      if (ids && (outcome.ok || (outcome.failure && "error" in outcome.failure))) ids.delete(key);
      resolve(outcome);
    };
    const offAck = transport.onAck(reqId, (error) => finish(error === undefined ? { ok: true } : { ok: false, failure: { error } }));
    const offConnection = transport.subscribe(() => {
      const open = transport.isOpen();
      if (open === wasOpen) return;
      wasOpen = open;
      if (!resend) {
        if (!open) finish({ ok: false, failure: { lost: "offline" } });
      } else if (open && !resent) {
        resent = true;
        transport.request(msg, reqId);
      }
    });
    const sent = transport.request(msg, reqId);
    // A stand-in transport (no socket) answers at once.
    if (done) return;
    if (!sent && !resend) return finish({ ok: false, failure: { lost: "offline" } });
    timer = setTimeout(() => finish({ ok: false, failure: { lost: transport.isOpen() ? "timeout" : "offline" } }), resend ? RESEND_DEADLINE_MS : ACK_WAIT_MS);
  });
}

export interface SubmitState {
  /** Waiting for the answer: the form keeps its fields and disables its submit button. */
  pending: boolean;
  /** Why the last submission failed, until the next one or `clear`. */
  failure: SubmitFailure | null;
  /** Tracks one submission; `onSuccess` runs on its ack (closing or clearing the form). Ignored while one is pending. */
  run(submitted: Submitted, onSuccess?: () => void): void;
  clear(): void;
}

/** A form's submission state over an intent prop's `Submitted`. */
export function useSubmitState(): SubmitState {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const busy = useRef(false);
  const gen = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const run = useCallback((submitted: Submitted, onSuccess?: () => void) => {
    if (busy.current) return;
    setFailure(null);
    if (!submitted) {
      onSuccess?.();
      return;
    }
    const id = ++gen.current;
    busy.current = true;
    setPending(true);
    void submitted.then((outcome) => {
      if (gen.current !== id) return;
      busy.current = false;
      if (!mounted.current) return;
      setPending(false);
      if (outcome.ok) onSuccess?.();
      else setFailure(outcome.failure);
    });
  }, []);
  const clear = useCallback(() => {
    gen.current++;
    busy.current = false;
    setPending(false);
    setFailure(null);
  }, []);
  return { pending, failure, run, clear };
}

/** `useSubmitState` for a component that sends its own message over the game's transport. */
export function useReliableSubmit(options: RequestOptions = {}): SubmitState & { submit(msg: AckedClientMessage, onSuccess?: () => void): void } {
  const transport = useGameTransport();
  const state = useSubmitState();
  const { run } = state;
  const resend = options.resend ?? true;
  const reuse = options.reuse ?? true;
  const submit = useCallback((msg: AckedClientMessage, onSuccess?: () => void) => run(requestReliably(transport, msg, { resend, reuse }), onSuccess), [run, transport, resend, reuse]);
  return { ...state, submit };
}

/** A server refusal code as a sentence, as the `error` toast shows it (GameScreen.tsx). */
export function refusalText(code: string): string {
  return i18n.t(dynamicKey(`errors.${code}`), { defaultValue: code, max: MAX_CHAT_LENGTH, lines: MAX_CHAT_LINES });
}

/** Why a submission failed, as a sentence: "Not sent." and the reason. */
export function failureText(failure: SubmitFailure): string {
  const reason = "error" in failure ? refusalText(failure.error) : i18n.t(($) => (failure.lost === "offline" ? $.itrackie.outbox.offline : $.itrackie.outbox.timeout));
  return `${i18n.t(($) => $.itrackie.outbox.notSent)} ${reason}`;
}

/** For an intent with no form to keep (a checkbox tick, Share projects, an invite, Leave): a failure is an error notice. */
export function noticeFailure(submitted: Submitted): void {
  void submitted?.then((outcome) => {
    if (!outcome.ok && outcome.failure) showError(failureText(outcome.failure));
  });
}

/** Toasts `message` once `submitted` is acked, passing the outcome through so form callers still close on ack. */
export function noticeSuccess(submitted: Submitted, message: string): Submitted {
  return submitted?.then((outcome) => {
    if (outcome.ok) showSuccess(message);
    return outcome;
  });
}
