import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, Route, Routes, useNavigate } from "react-router";
import { Lobby } from "./lobby/Lobby.tsx";
import { type Intro, WakeUp } from "./WakeUp.tsx";
import { LOBBY_LANGUAGES, type MatchmakerServerMessage } from "@mush2/shared";
import { loadTicket, matchmakerSocket, saveTicket, type SeatTicket } from "./net.ts";
import { leaveBackEntry } from "./hud/backButton.ts";
import { loadGameScreen, prefetchGameScreen } from "./preload.ts";

// Loaded only for /play (or prefetched from the lobby: on hover, and with the rest of the game on the character step,
// preload.ts) so `/` doesn't pull in the game UI.
const GameScreen = lazy(loadGameScreen);

// The lobby at `/` and the game at `/play`. Both live under one component so the seat ticket (in sessionStorage, see
// net.ts) is shared state: Back from the game returns to the lobby with the seat kept, and Forward goes back aboard.
// `/play` without a ticket (a pasted address, a new tab, or after leaving) asks the matchmaker to resume the account's
// ship (#320) and goes aboard if it is on one; otherwise it replaces itself with `/`.
export function App() {
  const { t } = useTranslation();
  const [ticket, setTicket] = useState<SeatTicket | null>(loadTicket);
  const navigate = useNavigate();
  // Stable callbacks: they are effect dependencies that own sockets.
  const changeTicket = useCallback((t: SeatTicket | null) => {
    saveTicket(t);
    setTicket(t);
  }, []);
  // Leaving drops the ticket and goes to `/` with a replace, so Back doesn't land on the left game. It must navigate
  // itself: a ticketless `/play` resumes the account's ship (#320), which would put it straight back aboard.
  const leave = useCallback(() => {
    leaveBackEntry(() => {
      changeTicket(null);
      void navigate("/", { replace: true });
    });
  }, [changeTicket, navigate]);
  // Boarding after picking a character plays the wake-up and Resume just fades in; a reload restores the ticket and skips both.
  const [intro, setIntro] = useState<Intro | null>(null);
  const join = useCallback(
    (t: SeatTicket, kind: Intro) => {
      changeTicket(t);
      setIntro(kind);
      void navigate("/play");
    },
    [changeTicket, navigate],
  );
  // Resumed from `/play` itself: already on the route, so no navigation (and no extra history entry).
  const resumed = useCallback(
    (t: SeatTicket) => {
      changeTicket(t);
      setIntro("fade");
    },
    [changeTicket],
  );
  const woke = useCallback(() => setIntro(null), []);
  const waking = intro !== null;

  return (
    <Routes>
      <Route
        path="/play"
        element={
          ticket ? (
            <>
              <Suspense fallback={<main className="connecting loading">{t(($) => $.common.connecting)}</main>}>
                <GameScreen ticket={ticket} onLeave={leave} waking={waking} />
              </Suspense>
              {intro && <WakeUp kind={intro} onDone={woke} />}
            </>
          ) : (
            <ResumeOrLobby onResumed={resumed} />
          )
        }
      />
      <Route path="*" element={<Lobby onMatched={join} onPrefetch={prefetchGameScreen} />} />
    </Routes>
  );
}

/**
 * `/play` with no ticket in this tab: resume the account's ship if it is aboard one, as the lobby's Resume does. Any
 * refusal (signed out, not aboard, banned, a warning to acknowledge) goes to the lobby, which shows why.
 */
function ResumeOrLobby({ onResumed }: { onResumed: (ticket: SeatTicket) => void }) {
  const { t, i18n } = useTranslation();
  const [refused, setRefused] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the UI language is read once to pick a matchmaker; changing it must not resend.
  useEffect(() => {
    prefetchGameScreen();
    const socket = matchmakerSocket(LOBBY_LANGUAGES.find((l) => l === i18n.resolvedLanguage) ?? "en");
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "resume" })));
    socket.addEventListener("message", (e: MessageEvent<string>) => {
      const msg = JSON.parse(e.data) as MatchmakerServerMessage;
      if (msg.type === "matched") onResumed({ roomId: msg.roomId, token: msg.token });
      else if (msg.type === "error") setRefused(true);
    });
    return () => socket.close();
  }, [onResumed]);
  return refused ? <Navigate to="/" replace /> : <main className="connecting loading">{t(($) => $.common.connecting)}</main>;
}
