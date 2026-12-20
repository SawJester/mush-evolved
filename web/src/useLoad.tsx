// The one way a page loads data from the site API (#692), so every page follows the "Loaded data" rule in
// web/CLAUDE.md without reimplementing it: a neutral loading state (never a default that looks like an answer), a
// failure with Try again (never an empty or signed-out page), no stale answer after a cancel, and a 429 that says so
// and asks again once the server allows. Route-specific answers (401/403 "not staff", 404, a refusal reason) are the
// loader's to map into its own value; this only standardises loading, failure, cancel and the rate limit.
//
// The replay keeps its own state machine (`replay/useReplay.ts`: 409 retries and paging) and `useMe` its shared store.

import { type DependencyList, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RateLimited } from "./account/api.ts";

export type Loaded<T> =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "rateLimited" }
  | { status: "ok"; value: T; reload: () => void };

/** What the hook holds: the answer and the deps it was asked for, so a render with new deps never shows it. */
type Held<T> = { status: "loading" } | { status: "error" } | { status: "rateLimited" } | { status: "ok"; value: T };

const sameDeps = (a: DependencyList, b: DependencyList) => a.length === b.length && a.every((d, i) => Object.is(d, b[i]));

/**
 * Runs `load` on mount and whenever `deps` change, cancelling the request before. `load` gets an `AbortSignal` to pass
 * to the request (`api...$get(args, { init: { signal } })`); it resolves to the page's value, throws `RateLimited`
 * (see `throwIfRateLimited`) over the rate limit, and throws anything else for a failure (`reportingFetch` has already
 * toasted one the player couldn't expect). An aborted request never lands and never toasts.
 *
 * `retry` (after a failure) shows loading again; `reload` (after the page changed something) keeps the current value
 * on screen until the new answer replaces it, so the list doesn't blink.
 */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, deps: DependencyList): Loaded<T> {
  const [held, setHeld] = useState<{ deps: DependencyList; state: Held<T> }>({ deps, state: { status: "loading" } });
  const [attempt, setAttempt] = useState({ n: 0, quiet: false });
  const loadRef = useRef(load);
  loadRef.current = load;

  // biome-ignore lint/correctness/useExhaustiveDependencies: `deps` are the caller's, spread in; `attempt` asks again.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const put = (state: Held<T>) => {
      if (!signal.aborted) setHeld({ deps, state });
    };
    if (!attempt.quiet) put({ status: "loading" });
    const run = () => {
      loadRef.current(signal).then(
        (value) => put({ status: "ok", value }),
        (error: unknown) => {
          if (signal.aborted) return;
          if (error instanceof RateLimited) {
            put({ status: "rateLimited" });
            timer = setTimeout(run, error.retryAfterMs);
          } else put({ status: "error" });
        },
      );
    };
    run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [...deps, attempt]);

  const retry = useCallback(() => setAttempt((a) => ({ n: a.n + 1, quiet: false })), []);
  const reload = useCallback(() => setAttempt((a) => ({ n: a.n + 1, quiet: true })), []);

  // An answer for other deps is stale: until this render's request lands, that is loading.
  const state: Held<T> = sameDeps(held.deps, deps) ? held.state : { status: "loading" };
  switch (state.status) {
    case "ok":
      return { status: "ok", value: state.value, reload };
    case "error":
      return { status: "error", retry };
    default:
      return state;
  }
}

/** Asks again whatever the state: `reload` once ready, `retry` after a failure; nothing while a request is on its way. */
export function loadAgain(state: Loaded<unknown>): void {
  if (state.status === "ok") state.reload();
  else if (state.status === "error") state.retry();
}

/** How long the loading line waits before showing, so a quick answer never flashes the spinner. */
export const LOADING_DELAY_MS = 200;

/**
 * Draws a `useLoad` state's loading, failed and rate-limited lines, and `children` with the value once it is ready.
 * `loading` and `error` are the page's own wording; `className` styles the status lines (`sub` by default).
 *
 * The status lines sit centred in a reserved band (`.load-status` in base.css). The loading line keeps its band but
 * stays invisible for `LOADING_DELAY_MS`, so a fast load shows nothing and then the content, never a spinner blink.
 */
export function LoadedView<T>({
  state,
  loading,
  error,
  className = "sub",
  children,
}: {
  state: Loaded<T>;
  loading: string;
  error: string;
  className?: string;
  children: (value: T, reload: () => void) => ReactNode;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const isLoading = state.status === "loading";
  useEffect(() => {
    setShown(false);
    if (!isLoading) return;
    const timer = setTimeout(() => setShown(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isLoading]);
  const status = `${className} load-status`;
  switch (state.status) {
    case "loading":
      return (
        <p className={`${status} loading`} data-waiting={shown ? undefined : ""}>
          {loading}
        </p>
      );
    case "rateLimited":
      return (
        <p className={`${status} loading`} role="status">
          {t(($) => $.common.rateLimited)}
        </p>
      );
    case "error":
      return (
        <p className={status} role="alert">
          {error}{" "}
          <button type="button" onClick={state.retry}>
            {t(($) => $.common.retry)}
          </button>
        </p>
      );
    case "ok":
      return children(state.value, state.reload);
  }
}
