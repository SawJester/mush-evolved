import { Suspense, lazy, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { AUTH_PROVIDERS, LOBBY_LANGUAGES, type CharacterChoice, type CharacterId, type LobbyLanguage, type MatchmakerServerMessage } from "@mush2/shared";
import { PROVIDER_NAMES, signup, startSignIn, takeAuthOutcome, logout, useMe } from "../account/api.ts";
import { NameForm } from "../account/NameForm.tsx";
import { CharacterPicker } from "./CharacterPicker.tsx";
import { Credits } from "../hud/Credits.tsx";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { matchmakerSocket, type SeatTicket } from "../net.ts";
import logoUrl from "../../../Mush/www/img/design/logo_welcome.png?url";
import "./lobby.css";
import { PRIVACY_PATH } from "../privacy/path.ts";
import { hasWebGL2 } from "./webgl.ts";
import type { Intro } from "../WakeUp.tsx";
import { showSuccess, showWarning } from "../Toasts.tsx";
import { startPreload, usePreload } from "../preload.ts";
import { StandingBanner } from "../sanctions/StandingBanner.tsx";
import { InactiveKickNotice } from "./InactiveKickNotice.tsx";
import { WarningGate } from "../sanctions/WarningGate.tsx";

/** One row per language, each its own matchmaker queue. Ship names are the language's own name and are not translated. */
const SHIPS: readonly { name: string; language: LobbyLanguage }[] = [
  { name: "English", language: "en" }, // i18n-ignore
  { name: "Français", language: "fr" }, // i18n-ignore
  { name: "Español", language: "es" }, // i18n-ignore
];

/** Single player (shared/src/singlePlayer.ts): a new ship for one player and 8 AI crew, launched by the matchmaker of the UI's language. */
const SINGLE_PLAYER = "single";
type Choice = (typeof SHIPS)[number] | typeof SINGLE_PLAYER;

type QueueCount = { waiting: number; seats: number };

/** Live waiting counts for every ship, from a watching socket on each language's queue. */
function useShipCounts(active: boolean): Partial<Record<LobbyLanguage, QueueCount>> {
  const [counts, setCounts] = useState<Partial<Record<LobbyLanguage, QueueCount>>>({});
  useEffect(() => {
    if (!active) return;
    const sockets = SHIPS.map(({ language }) => {
      const socket = matchmakerSocket(language);
      socket.addEventListener("message", (e: MessageEvent<string>) => {
        const msg = JSON.parse(e.data) as MatchmakerServerMessage;
        if (msg.type === "queued") setCounts((c) => ({ ...c, [language]: { waiting: msg.waiting, seats: msg.seats } }));
      });
      return socket;
    });
    return () => {
      for (const socket of sockets) socket.close();
    };
  }, [active]);
  return counts;
}

interface Characters {
  taken: readonly CharacterId[];
  /** Bodies whose player left (#529): free to pick, taking the body over. */
  unclaimed: readonly CharacterId[];
  /** The characters the ship the player would board offers (lineup.ts); null until the lobby says, or for an old ship. */
  lineup: readonly CharacterId[] | null;
}
const NO_CHARACTERS: Characters = { taken: [], unclaimed: [], lineup: null };

/**
 * Characters already chosen aboard the ship's open queue, and unclaimed ones, live, while the picker is showing.
 * `ready` is false until the queue's first message for this language arrives, so the picker can wait instead of
 * showing every character free and then switching (single player has no queue to wait for).
 */
function useTakenCharacters(language: LobbyLanguage | undefined, active: boolean): Characters & { ready: boolean } {
  const [state, setState] = useState<{ language: LobbyLanguage; characters: Characters } | null>(null);
  useEffect(() => {
    if (!active || !language) return;
    const socket = matchmakerSocket(language);
    socket.addEventListener("message", (e: MessageEvent<string>) => {
      const msg = JSON.parse(e.data) as MatchmakerServerMessage;
      if (msg.type === "queued") setState({ language, characters: { taken: msg.taken, unclaimed: msg.unclaimed, lineup: msg.lineup } });
    });
    return () => {
      socket.close();
      // Forget the list, so coming back to the picker waits for a fresh one instead of showing a stale one first.
      setState(null);
    };
  }, [language, active]);
  if (!language) return { ...NO_CHARACTERS, ready: true };
  return state?.language === language ? { ...state.characters, ready: true } : { ...NO_CHARACTERS, ready: false };
}

/** How long the pod takes to fade to dark before the game takes over; matches `pod-sleep` in lobby.css. */
const SLEEP_MS = 600;

/** The cryopod drawn behind the panel, with Pixi; loaded after the panel shows. */
const PodBackdrop = lazy(() => import("./pixi/PodBackdrop.tsx"));

/** Matchmaker errors that send the player back to the ship list (asking `/api/me` again) instead of staying on the waiting step. */
const REFUSED_TO_SHIPS: ReadonlySet<string> = new Set(["sign_in_required", "already_aboard", "ship_unavailable", "site_banned", "game_banned", "warning_unacknowledged"]);

const GUEST_KEY = "mush2.guest";

/** Next "Guest N". Not random, just a counter kept per browser. */
function nextGuestName(): string {
  let n = 0;
  try {
    n = Number(localStorage.getItem(GUEST_KEY)) || 0;
    localStorage.setItem(GUEST_KEY, String(n + 1));
  } catch {
    n = Date.now() % 1000; // storage blocked: still give a distinct-ish name
  }
  return `Guest ${n + 1}`; // i18n-ignore: a player name, stored by the server
}

export function Lobby({ onMatched, onPrefetch }: { onMatched: (ticket: SeatTicket, intro: Intro) => void; onPrefetch?: () => void }) {
  const { t, i18n } = useTranslation();
  const [name, setName] = useState<string | null>(null);
  const [ship, setShip] = useState<Choice | null>(null);
  const [character, setCharacter] = useState<CharacterChoice | null>(null);
  // Kept as data, not text, so the status follows the language if it changes while waiting.
  const [queue, setQueue] = useState<QueueCount | null>(null);
  const [error, setError] = useState("");
  const [sleeping, setSleeping] = useState(false);
  // Matched and waiting for the preload (preload.ts) to finish before going aboard.
  const [boarding, setBoarding] = useState(false);
  const preload = usePreload();
  const pod = useRef<HTMLDivElement>(null);
  const sticker = useRef<HTMLDivElement>(null);
  // Without WebGL2 the game can't be drawn, so there is nothing to join.
  const [webgl] = useState(hasWebGL2);
  const { me, rateLimited, failed, refresh, fresh } = useMe();
  // Which buttons the ship step shows (sign-in, Resume or the ships) waits for this visit's `/api/me` answer: the one
  // cached from an earlier page can be out of date (boarded or left a ship since), and switching in view is a flash.
  // A failed ask shows that, with Try again, instead of guessing from what was known.
  const known = fresh && me !== null && !failed;
  const account = me?.status === "signed_in" ? me.account : null;
  // Aboard a multiplayer ship (#320): the lobby offers Resume instead of the ships, and resuming skips both pickers.
  const [resuming, setResuming] = useState(false);
  // Notices about signing in or boarding show as warning toasts. First, the outcome of coming back from a provider.
  const [authOutcome] = useState(takeAuthOutcome);
  useEffect(() => {
    if (authOutcome) (authOutcome === "linked" ? showSuccess : showWarning)(t(($) => $.account.outcome[authOutcome]));
  }, [authOutcome, t]);
  useEffect(() => {
    if (rateLimited) showWarning(t(($) => $.account.errors.rate_limited));
  }, [rateLimited, t]);

  /** Back to the ship list with a notice, asking `/api/me` again: the session or the ship the account is on changed. */
  const backToShips = useCallback(
    (key: string | null) => {
      if (key) showWarning(t(dynamicKey(key)));
      setShip(null);
      setName(null);
      setCharacter(null);
      setResuming(false);
      void refresh();
    },
    [refresh, t],
  );

  /**
   * Fades the pod out first, so the game's intro starts from dark. The wake-up first waits for the game to have loaded
   * (preload.ts, started on the character step), so it doesn't play over the loading. Returns the cancel for unmount.
   */
  const enterShip = useCallback(
    (ticket: SeatTicket, intro: Intro) => {
      let live = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      setBoarding(true);
      void (intro === "wake" ? startPreload() : Promise.resolve()).then(() => {
        if (!live) return;
        setSleeping(true);
        timer = setTimeout(() => onMatched(ticket, intro), SLEEP_MS);
      });
      return () => {
        live = false;
        clearTimeout(timer);
      };
    },
    [onMatched],
  );


  // biome-ignore lint/correctness/useExhaustiveDependencies: the UI language only picks which matchmaker launches a single-player ship, read once at launch; changing it must not relaunch.
  useEffect(() => {
    if (name === null || character === null || ship === null) return;
    onPrefetch?.();
    let cancel: (() => void) | undefined;
    const single = ship === SINGLE_PLAYER;
    const uiLanguage = LOBBY_LANGUAGES.find((l) => l === i18n.resolvedLanguage) ?? "en";
    const socket = matchmakerSocket(single ? uiLanguage : ship.language);
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: single ? "singlePlayer" : "queue", name, character })));
    socket.addEventListener("message", (e: MessageEvent<string>) => {
      const msg = JSON.parse(e.data) as MatchmakerServerMessage;
      if (msg.type === "queued") setQueue({ waiting: msg.waiting, seats: msg.seats });
      // Boarding after picking a character is the first time aboard: the full wake-up.
      if (msg.type === "matched") cancel = enterShip({ roomId: msg.roomId, token: msg.token }, "wake");
      if (msg.type === "characterTaken") {
        // Back to the picker to choose again.
        setError(t(($) => $.lobby.characterTaken));
        setCharacter(null);
      }
      // The session ended since the page loaded: back to the ship list, which now offers signing in. Or another tab
      // boarded meanwhile: back to the list, which now offers Resume. Or the ship it is aboard can't be loaded (#384).
      // Or the account's standing changed (#659): the ship list shows the ban, or the warnings to acknowledge (#661).
      if (msg.type === "error" && REFUSED_TO_SHIPS.has(msg.message)) backToShips(`errors.${msg.message}`);
      // Left a ship in pre-selection a moment ago (#627): how many minutes until joining works, rounded up.
      else if (msg.type === "error" && msg.message === "join_cooldown") setError(t(($) => $.errors.join_cooldown, { count: Math.max(1, Math.ceil((msg.waitMs ?? 0) / 60_000)) }));
      else if (msg.type === "error") setError(t(dynamicKey(`errors.${msg.message}`), { defaultValue: msg.message }));
    });
    return () => {
      cancel?.();
      socket.close();
    };
  }, [name, character, ship, enterShip, backToShips, onPrefetch, t]);

  // Resume (#320): straight back to the account's ship, no ship or character to pick. Any language's matchmaker can.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the UI language is read once to pick a matchmaker; changing it must not resend.
  useEffect(() => {
    if (!resuming) return;
    onPrefetch?.();
    let cancel: (() => void) | undefined;
    const socket = matchmakerSocket(LOBBY_LANGUAGES.find((l) => l === i18n.resolvedLanguage) ?? "en");
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "resume" })));
    socket.addEventListener("message", (e: MessageEvent<string>) => {
      const msg = JSON.parse(e.data) as MatchmakerServerMessage;
      // Already woke on this ship: just fade back in.
      if (msg.type === "matched") cancel = enterShip({ roomId: msg.roomId, token: msg.token }, "fade");
      // `not_aboard`: the ship ended or the character left it, so `/api/me` now says not aboard and the ships show.
      if (msg.type === "error" && msg.message === "not_aboard") {
        backToShips("lobby.notAboard");
      } else if (msg.type === "error") backToShips(`errors.${msg.message}`);
    });
    return () => {
      cancel?.();
      socket.close();
    };
  }, [resuming, enterShip, backToShips, onPrefetch, t]);

  const aboard = account?.aboard ?? false;
  // The account's standing (#659, #661): a site ban refuses boarding and resuming, a game ban boarding a new ship, and
  // warnings to acknowledge both, until acknowledged. Single player is never refused. The Matchmaker checks it too.
  const standing = account?.standing ?? null;
  const siteBanned = standing?.siteBan != null;
  const noBoarding = siteBanned || standing?.gameBan != null;
  const warnings = standing?.pendingWarnings ?? [];
  const shipCounts = useShipCounts(webgl && known && name === null && !resuming && !aboard);
  // Single player: any character, nobody else aboard.
  const { taken, unclaimed, lineup, ready: charactersReady } = useTakenCharacters(ship === SINGLE_PLAYER ? undefined : ship?.language, name !== null && character === null);
  const step = !webgl ? "noWebgl" : me?.status === "signup" ? "signup" : resuming ? "waiting" : name === null ? "ship" : character === null ? "character" : "waiting";
  // Multiplayer seats take the account's name (the server's, whatever is sent); single player doesn't need an account.
  const singlePlayerName = () => account?.displayName ?? nextGuestName();
  // The game loads while a character is picked, so the wake-up that follows plays smoothly.
  useEffect(() => {
    if (step === "character") void startPreload();
  }, [step]);
  const loadingGame = boarding && !resuming && preload.done < preload.total;

  return (
    <main className={sleeping ? "pod pod-sleeping" : "pod"}>
      {webgl && (
        <Suspense fallback={null}>
          <PodBackdrop pod={pod} sticker={sticker} />
        </Suspense>
      )}
      <div className="pod-window" ref={pod}>
        <section className="kit-box pod-panel">
        {/* The logo gives the character step its height back; screen readers still get the heading. */}
        <h1 className={step === "character" ? "sr-only" : "pod-title"}>
          <img className="pod-logo" src={logoUrl} alt="mush2" /> {/* i18n-ignore: product name */}
        </h1>
        {/*
          All steps stay rendered in one grid cell and only the current one is visible,
          so the panel is always sized to the largest and never resizes on join.
        */}
        <div className="pod-states">
          <div className="pod-state" inert={step !== "noWebgl"}>
            <p className="pod-status">{t(($) => $.lobby.noWebgl)}</p>
          </div>
          <div className="pod-state" inert={step !== "waiting"}>
            <p className="pod-subtitle">
              {resuming ? `${account?.displayName ?? ""} · ${t(($) => $.lobby.resume)}` : `${name ?? ""} · ${ship === SINGLE_PLAYER ? t(($) => $.lobby.singlePlayer) : (ship?.name ?? "")}`}
            </p>
            <p className="loading pod-status">{error || (loadingGame ? t(($) => $.lobby.loadingGame) : queue ? t(($) => $.lobby.waiting, queue) : t(($) => $.common.connecting))}</p>
            {loadingGame && (
              <div
                className="kit-progress neron pod-progress"
                role="progressbar"
                aria-label={t(($) => $.lobby.loadingGame)}
                aria-valuemin={0}
                aria-valuemax={preload.total}
                aria-valuenow={preload.done}
                style={{ "--value": preload.done / preload.total } as CSSProperties}
              />
            )}
          </div>
          <div className="pod-state" inert={step !== "character"}>
            {/* The prompt is inside the picker: above the details pane on desktop, above the tabs on phones. */}
            <CharacterPicker
              taken={taken}
              unclaimed={unclaimed}
              lineup={lineup}
              pending={!charactersReady}
              onBoard={(id) => {
                setError("");
                setCharacter(id);
              }}
            />
            {!charactersReady && <p className="loading pod-status pod-picker-wait">{t(($) => $.common.connecting)}</p>}
            {error && <p className="pod-status">{error}</p>}
          </div>
          <div className="pod-state" inert={step !== "signup"}>
            <p className="pod-subtitle">{t(($) => $.lobby.signup.intro)}</p>
            {me?.status === "signup" && (
              <NameForm
                initial={me.suggestedName ?? ""}
                label={t(($) => $.lobby.signup.label)}
                submitLabel={t(($) => $.lobby.signup.confirm)}
                autoFocus
                onSubmit={async (chosen) => {
                  const result = await signup(chosen);
                  if (!result.ok) return result.reason;
                  await refresh();
                  return null;
                }}
                secondary={
                  // Ends the pending sign-up: no account is made.
                  <button type="button" onClick={() => void logout().catch(() => undefined).then(refresh)}>
                    {t(($) => $.account.cancel)}
                  </button>
                }
              >
                {/* A new tab, so the name typed so far stays. */}
                <a className="pod-privacy-link" href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer">
                  {t(($) => $.lobby.signup.privacy)}
                </a>
              </NameForm>
            )}
          </div>
          <div className="pod-state" inert={step !== "ship"}>
            <p className="pod-subtitle">{t(($) => $.lobby.tagline)}</p>
            {known && standing && <StandingBanner standing={standing} />}
            {known && account?.inactiveKick != null && <InactiveKickNotice noticeId={account.inactiveKick} onDismissed={refresh} />}
            {known && warnings.length > 0 && <WarningGate warnings={warnings} onAcknowledged={refresh} />}
            {!known && !failed && <p className="loading pod-status">{t(($) => $.common.connecting)}</p>}
            {failed && (
              <div className="pod-signin">
                <p className="pod-status">{t(($) => $.account.meFailed)}</p>
                <button type="button" className="big pod-signin-button" onClick={() => void refresh()}>
                  {t(($) => $.common.retry)}
                </button>
              </div>
            )}
            {known && (
            <ul className="pod-ships">
              {me?.status === "signed_out" ? (
                <li className="pod-signin">
                  <p className="pod-status">{t(($) => $.lobby.signInPrompt)}</p>
                  {AUTH_PROVIDERS.map((provider) => (
                    <button key={provider} type="button" className="big pod-signin-button" onClick={() => startSignIn(provider)}>
                      {t(($) => $.lobby.signInWith, { provider: PROVIDER_NAMES[provider] })}
                    </button>
                  ))}
                </li>
              ) : warnings.length > 0 ? null : aboard ? (
                // Aboard a multiplayer ship (#320): one way back to it, and no other ship to join. Single player stays.
                <li>
                  <button type="button"
                    className="big pod-ship"
                    // A site ban refuses resuming (the banner above says why); a game ban doesn't.
                    disabled={siteBanned}
                    onPointerEnter={onPrefetch}
                    onFocus={onPrefetch}
                    onClick={() => {
                      if (siteBanned) return;
                      onPrefetch?.();
                      setError("");
                      setResuming(true);
                    }}
                  >
                    <span className="pod-ship-name">{t(($) => $.lobby.resume)}</span>
                    <span className="pod-ship-note">{t(($) => $.lobby.resumeNote)}</span>
                    <span className="pod-ship-crew" />
                  </button>
                </li>
              ) : SHIPS.map((s) => {
                const count = shipCounts[s.language];
                return (
                <li key={s.name}>
                  <button type="button"
                    className="big pod-ship"
                    // Until the account has loaded (signed out, sign-in buttons show instead), or while banned (the banner says why).
                    disabled={!account || noBoarding}
                    onPointerEnter={onPrefetch}
                    onFocus={onPrefetch}
                    onClick={() => {
                      if (!account || noBoarding) return;
                      onPrefetch?.();
                      setShip(s);
                      setName(account.displayName);
                    }}
                  >
                    <span className="pod-ship-name">{s.name}</span>
                    <span className="pod-ship-note">{count && count.waiting >= count.seats - 1 ? t(($) => $.lobby.nearlyFull) : t(($) => $.lobby.awaitingCrew)}</span>
                    <span className="pod-ship-crew">{count ? `${count.waiting}/${count.seats}` : "–"}</span>
                  </button>
                </li>
                );
              })}
              {/* Single player only where the server has cheats on (`ALLOW_CHEATS`): dev and the test deployment. */}
              {me?.singlePlayer && (
              <li>
                <button type="button"
                  className="big pod-ship"
                  onPointerEnter={onPrefetch}
                  onFocus={onPrefetch}
                  onClick={() => {
                    onPrefetch?.();
                    setShip(SINGLE_PLAYER);
                    setName(singlePlayerName());
                  }}
                >
                  <span className="pod-ship-name">{t(($) => $.lobby.singlePlayer)}</span>
                  <span className="pod-ship-note">{t(($) => $.lobby.singlePlayerNote)}</span>
                  <span className="pod-ship-crew" />
                </button>
              </li>
              )}
            </ul>
            )}
          </div>
        </div>
        </section>
      </div>
      <div className="pod-footer">
        <Credits className="pod-credits" />
        {/* Empty: the pod's canvas draws the maker's sticker over it, bent with the wall (desktop only). */}
        <div className="pod-sticker-slot" ref={sticker} />
      </div>
    </main>
  );
}
