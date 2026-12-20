// The account HTTP API (server/src/auth.ts, docs/ops/sign-in.md). Same origin as the page: in dev Vite proxies
// /auth and /api to wrangler, so the session cookie goes with every request.
//
// Calls go through Hono's typed client (#324): `api` knows every route's path, body and responses from the server's
// own route types, so a server change that breaks a call here fails `npm run typecheck`.

import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AuthOutcome, AuthProvider, DoubleMushOddsResponse, MarkNotificationsReadResponse, MeResponse, NotificationsResponse, RenameResponse, SignupResponse } from "@mush2/shared";
// Types only, from declarations emitted by `npm run api-types -w server` (web's typecheck runs it first).
import type { ApiType } from "@mush2/server/api";
import { hc } from "hono/client";
import i18n from "i18next";
import { showError } from "../Toasts.tsx";

/**
 * `fetch` for every site API call: a failure the caller can't have planned for shows an error toast, so it never just
 * looks like an empty or signed-out page. That is no answer at all (offline, server down), any 5xx, and a 400 (a
 * request the server's validator refused: a client bug). Other 4xx (401, 403, 404, 409, 429) are part of a route's
 * contract and each caller shows them itself. The response or error still reaches the caller unchanged.
 */
export async function reportingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) showError(i18n.t(($) => $.errors.request_unreachable));
    throw error;
  }
  if (response.status >= 500) showError(i18n.t(($) => $.errors.request_server, { status: response.status }));
  else if (response.status === 400) showError(i18n.t(($) => $.errors.request_bad, { status: response.status }));
  return response;
}

/** The site API, on the page's own origin. */
export const api = hc<ApiType>("/", { fetch: reportingFetch });

/** Provider names are brands: the same in every language. */
export const PROVIDER_NAMES: Record<AuthProvider, string> = { google: "Google", discord: "Discord" }; // i18n-ignore: brand names

/** Where a sign-in (or, with `link`, adding a sign-in method) starts: a full-page redirect to the provider. */
export function startSignIn(provider: AuthProvider, link = false): void {
  location.assign(`/auth/${provider}/start${link ? "?link=1" : ""}`);
}

// Over the rate limit (#305), these answer 429 with the same body shape (`reason: "rate_limited"`).
export async function signup(name: string): Promise<SignupResponse> {
  return (await api.api.signup.$post({ json: { name } })).json();
}

export async function rename(name: string): Promise<RenameResponse> {
  return (await api.api.rename.$post({ json: { name } })).json();
}

/** Turns the account's double Mush odds on or off (#688). */
export async function setDoubleMushOdds(on: boolean): Promise<DoubleMushOddsResponse> {
  return (await api.api.me["double-mush-odds"].$post({ json: { on } })).json();
}

/** The account's site notifications (#665), newest first. A 401 is the signed-out answer, not a failure. For `useLoad`. */
export async function fetchNotifications(signal: AbortSignal): Promise<NotificationsResponse> {
  const response = await api.api.notifications.$get(undefined, { init: { signal } });
  throwIfRateLimited(response);
  if (response.status === 401) return { ok: false, reason: "signed_out" };
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as NotificationsResponse;
}

/** Marks the account's unread notices with `id <= upTo` read (#665); one that arrived later stays unread. */
export async function markNotificationsRead(upTo: number): Promise<MarkNotificationsReadResponse> {
  return (await api.api.notifications.read.$post({ json: { upTo } })).json();
}

export async function logout(): Promise<void> {
  await api.auth.logout.$post();
}

/**
 * A 429 from the rate limit (#305). It comes from middleware in front of every route, so it isn't in any route's
 * types: hence a plain `status: number` here.
 */
const isRateLimited = (response: { status: number }) => response.status === 429;

/** Seconds from a 429's Retry-After, as milliseconds; a minute if it's missing or odd. */
function retryAfterMs(response: { headers: Headers }): number {
  const seconds = Number(response.headers.get("Retry-After")); // i18n-ignore: an HTTP header
  return Number.isFinite(seconds) && seconds >= 1 ? seconds * 1000 : 60_000;
}

/** Thrown by a `useLoad` loader over the rate limit (#305), with how long the server asks to wait. */
export class RateLimited extends Error {
  constructor(readonly retryAfterMs: number) {
    super("rate_limited"); // i18n-ignore: an error name, never shown
  }
}

/** For a `useLoad` loader: a 429 throws `RateLimited`, so the page says so and asks again once the server allows. */
export function throwIfRateLimited(response: { status: number; headers: Headers }): void {
  if (isRateLimited(response)) throw new RateLimited(retryAfterMs(response));
}

type MeState = {
  me: MeResponse | null;
  rateLimited: boolean;
  /** The last ask failed (no answer, or an error status; `reportingFetch` toasted it). `me` keeps what was known. */
  failed: boolean;
  refresh: () => Promise<void>;
  /** An answer (or a 429) has come back since this component mounted, so `me` isn't a leftover from an earlier page. */
  fresh: boolean;
};
type MeStore = Omit<MeState, "fresh"> & { /** Asks `/api/me` unless a request is already on its way. */ load: () => Promise<void> };

const MeContext = createContext<MeStore | null>(null);

/**
 * Holds the one `/api/me` answer every page shares (the site nav's account button, the lobby, the staff page, the
 * in-game Account tab), so a rename, sign-out or sign-in in one shows in all. Wraps the app in main.tsx.
 */
export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [rateLimited, setRateLimited] = useState(false);
  const [failed, setFailed] = useState(false);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  const refresh = useCallback((): Promise<void> => {
    clearTimeout(retry.current);
    const request = (async () => {
      try {
        const response = await api.api.me.$get();
        if (isRateLimited(response)) {
          setRateLimited(true);
          if (mounted.current) retry.current = setTimeout(() => void refresh(), retryAfterMs(response));
          return;
        }
        setRateLimited(false);
        // An error status isn't "signed out": the session may be fine. Keep what was known and say it failed.
        if (!response.ok) {
          setFailed(true);
          return;
        }
        setMe(await response.json());
        setFailed(false);
      } catch {
        setRateLimited(false);
        setFailed(true);
      }
    })().finally(() => {
      if (inFlight.current === request) inFlight.current = null;
    });
    inFlight.current = request;
    return request;
  }, []);
  const load = useCallback(() => inFlight.current ?? refresh(), [refresh]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(retry.current);
    };
  }, []);
  // Back on the tab, ask again, so a notice written while it was hidden shows in the nav's badge (#665). No timer.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);
  const value = useMemo(() => ({ me, rateLimited, failed, refresh, load }), [me, rateLimited, failed, refresh, load]);
  return createElement(MeContext.Provider, { value }, children);
}

/**
 * The shared account state (`MeProvider`). `me` is `null` until the first answer. A server that can't be reached, or
 * an error status, sets `failed` and keeps `me` as it was (never "signed out": that would be a guess). Over the rate limit (#305, a 429) says nothing about the session, so `me` keeps what was last
 * known, `rateLimited` is set (for a message), and it asks again once the server allows. Each component using it asks
 * again when it mounts (components mounting together share one request); `refresh` always asks. `fresh` says that
 * mount's answer has arrived, for a page that must not show a choice based on what was known before (the lobby's Resume).
 */
export function useMe(): MeState {
  const store = useContext(MeContext);
  if (!store) throw new Error("useMe needs a MeProvider"); // i18n-ignore: developer error
  const { me, rateLimited, failed, refresh, load } = store;
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    let live = true;
    void load().then(() => {
      if (live) setFresh(true);
    });
    return () => {
      live = false;
    };
  }, [load]);
  return { me, rateLimited, failed, refresh, fresh };
}

const OUTCOMES: readonly AuthOutcome[] = ["signup", "linked", "identity_taken", "provider_linked", "denied", "failed", "rate_limited"];

/**
 * The `?auth=<outcome>` an OAuth callback sent the browser back with, read once and removed from the address bar
 * so a reload doesn't show it again. `signup` needs no message: `/api/me` says so.
 */
export function takeAuthOutcome(): Exclude<AuthOutcome, "signup"> | null {
  const url = new URL(location.href);
  const value = url.searchParams.get("auth");
  if (value === null) return null;
  url.searchParams.delete("auth");
  history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  const outcome = OUTCOMES.find((o) => o === value);
  return outcome && outcome !== "signup" ? outcome : null;
}
