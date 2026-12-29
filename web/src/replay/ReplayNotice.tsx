// What the replay page shows while a replay loads or when it can't be shown (#369), and the badge on a frame recorded
// by another build. They read only `useReplay`'s status.

import type { FinishedGame } from "@mush2/shared";
import { Popover } from "@base-ui/react/popover";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { INFO_ICON } from "../art/assets.ts";
import { GameCard } from "../games/GamesPage.tsx";
import { SystemPanel } from "../SystemPanel.tsx";
import type { Replay } from "./useReplay.ts";
import "./replay.css";

/**
 * The page while there is no replay to show, in the system panel, with the way back to `home` once loading has failed.
 * `ready` still counts as loading: the index is in, the first chunk isn't.
 */
export function ReplayNotice({ replay, home }: { replay: Pick<Replay, "status" | "rateLimited" | "summary" | "retry">; home: "/" | "/games" }) {
  const { t } = useTranslation();
  const { status, rateLimited, summary, retry } = replay;
  if (rateLimited || status === "loading" || status === "preparing" || status === "ready")
    return (
      <SystemPanel>
        <p className="loading" role="status">
          {t(($) => (rateLimited ? $.replay.rateLimited : status === "preparing" ? $.replay.preparing : $.replay.loading))}
        </p>
      </SystemPanel>
    );
  return (
    <SystemPanel>
      <p role="alert">{t(($) => $.replay[status])}</p>
      {(status === "notReady" || status === "failed") && (
        <button type="button" onClick={retry}>
          {t(($) => $.replay.retry)}
        </button>
      )}
      {status === "tooOld" && summary && <SummaryPopover game={summary} />}
      <p>
        <Link to={home}>{t(($) => (home === "/" ? $.replay.backLobby : $.replay.back))}</Link>
      </p>
    </SystemPanel>
  );
}

/** How a game whose replay is too old ended: a button opening its card in a popover, in the middle of the window like the panel. */
function SummaryPopover({ game }: { game: FinishedGame }) {
  const { t } = useTranslation();
  return (
    <Popover.Root>
      <Popover.Trigger>{t(($) => $.gameOver.results)}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="replay-summary-positioner" anchor={windowMiddle} positionMethod="fixed" sideOffset={({ positioner }) => -positioner.height / 2} collisionAvoidance={{ side: "none", align: "none" }}>
          <Popover.Popup className="replay-summary" aria-label={t(($) => $.gameOver.results)}>
            <ol className="games-list">
              <GameCard game={game} />
            </ol>
            <Popover.Close>{t(($) => $.terminal.close)}</Popover.Close>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A point in the middle of the window, for the popover to sit on. */
const windowMiddle = { getBoundingClientRect: () => new DOMRect(document.documentElement.clientWidth / 2, window.innerHeight / 2, 0, 0) };

/** An info icon saying "Recorded on an older version": the frame on screen was recorded by another build, so it may be shown wrong. */
export function OlderBuildBadge() {
  const { t } = useTranslation();
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} className="replay-older-build" aria-label={t(($) => $.replay.olderBuild)}>
        <img src={INFO_ICON} alt="" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip replay-older-build-tip">
            <strong>{t(($) => $.replay.olderBuild)}</strong>
            <p className="sub">{t(($) => $.replay.olderBuildHint)}</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
