// Watching a running ship, /watch/:id (#846): its busiest room in GameView, read-only and eight cycles late, with a line
// along the bottom that always says how late. `useSpectator` holds the connection. While there is no view (no room with
// two people, a ship too young, a refusal) a notice takes the view's place.

import { AUTH_PROVIDERS, SPECTATOR_DELAY_CYCLES } from "@mush2/shared";
import { type ReactNode, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { PROVIDER_NAMES, startSignIn } from "../account/api.ts";
import { ChatPagesProvider } from "../chatPages.tsx";
import { GameView } from "../GameView.tsx";
import { GameTransportProvider } from "../gameTransportContext.tsx";
import { leaveBackEntry } from "../hud/backButton.ts";
import { ReconnectingPill } from "../ReconnectingPill.tsx";
import { useSpectator, type WatchRefusal } from "./useSpectator.ts";
import "./watch.css";

const HOUR_MS = 60 * 60 * 1000;

/** The ship's delay: how many cycles, and how long they are ("24 hours"). */
function useDelay(delayMs: number): { cycles: string; time: string } {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const lang = i18n.resolvedLanguage;
    return {
      cycles: new Intl.NumberFormat(lang).format(SPECTATOR_DELAY_CYCLES),
      // Two digits, so a dev server's cycles of a few seconds don't read as 0 hours.
      time: new Intl.NumberFormat(lang, { style: "unit", unit: "hour", unitDisplay: "long", maximumSignificantDigits: 2 }).format(delayMs / HOUR_MS),
    };
  }, [i18n.resolvedLanguage, delayMs]);
}

export default function WatchShipPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { state, chatPages, transport, retry } = useSpectator(id);
  const leave = useCallback(() => leaveBackEntry(() => void navigate("/watch")), [navigate]);
  const delay = useDelay("delayMs" in state ? state.delayMs : 0);

  if (state.status === "connecting") return <main className="connecting loading">{t(($) => $.common.connecting)}</main>;
  if (state.status === "refused") {
    return (
      <Notice>
        <p role="alert">{t(($) => $.spectate.refused[state.why])}</p>
        <Remedy why={state.why} roomId={id} retry={retry} />
      </Notice>
    );
  }
  return (
    <>
      {state.status === "waiting" ? (
        <Notice>
          <p role="status">{t(($) => $.spectate[state.why === "too_young" ? "tooYoung" : "noRoom"], delay)}</p>
          {state.why === "no_room" && <p className="sub">{t(($) => $.spectate.delay, delay)}</p>}
        </Notice>
      ) : (
        <ChatPagesProvider value={chatPages}>
          <GameView
            view={state.view}
            onLeave={leave}
            clock={state.clock}
            nextCycleAt={state.nextCycleAt}
            snapWalks={state.snap}
            transport={<p className="watch-delay">{t(($) => $.spectate.delay, delay)}</p>}
            observer
          />
        </ChatPagesProvider>
      )}
      {/* For the pill only: GameView stays without a transport, so it is read-only. */}
      <GameTransportProvider value={transport}>
        <ReconnectingPill />
      </GameTransportProvider>
    </>
  );
}

/** What the page shows in place of the view, with the way back to the list. */
function Notice({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <main className="watch-notice">
      {children}
      <p>
        <Link to="/watch">{t(($) => $.spectate.back)}</Link>
      </p>
    </main>
  );
}

/** What to do about a refusal: sign in, watch the replay, or try again. Nothing for one that stands. */
function Remedy({ why, roomId, retry }: { why: WatchRefusal; roomId: string; retry: () => void }) {
  const { t } = useTranslation();
  switch (why) {
    case "sign_in_required":
      return (
        <div className="watch-sign-in">
          {AUTH_PROVIDERS.map((provider) => (
            <button key={provider} type="button" onClick={() => startSignIn(provider)}>
              {t(($) => $.account.signInWith, { provider: PROVIDER_NAMES[provider] })}
            </button>
          ))}
        </div>
      );
    case "ended":
      return (
        <p>
          <Link to={`/replay/${encodeURIComponent(roomId)}`}>{t(($) => $.gameOver.watchReplay)}</Link>
        </p>
      );
    case "full":
    case "unavailable":
    case "too_many_connections":
      return (
        <p>
          <button type="button" onClick={retry}>
            {t(($) => $.common.retry)}
          </button>
        </p>
      );
    default:
      return null;
  }
}
