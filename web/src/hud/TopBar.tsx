import type { BotPause, Cheat, PlayerId, PlayerView, RoleCheat } from "@mush2/shared";
import { memo, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { useTranslation } from "react-i18next";
import { SETTINGS_ICON } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { useMobile } from "../useMobile.ts";
import { allPeople } from "../viewPeople.ts";
import { ActionQueue } from "./ActionQueue.tsx";
import { BotsPausedTag } from "./BotsPausedTag.tsx";
import { CycleCountdown } from "./CycleCountdown.tsx";
import { CrewBar, crewProps } from "./CrewBar.tsx";
import { ArrowIcon, IconButton } from "./IconButton.tsx";
import { useReplayHud } from "./replayHud.tsx";
import { TopBarShip } from "./ShipResources.tsx";
import { ShipStatus } from "./ShipStatus.tsx";
import { deadCharacters, TitlesChip } from "./TitleChip.tsx";
import { SettingsDialog } from "./SettingsDialog.tsx";
import { WatchSelect } from "./WatchSelect.tsx";
import { sameCrewState, sameViewExceptSpots } from "./viewCompare.ts";

export const TopBar = memo(function TopBar({
  view,
  strip,
  canReady,
  onReady,
  nextCycleAt,
  botsPaused,
  onLeave,
  onResults,
  cheatsAllowed,
  onCheat,
  onRoleCheat,
  onCheatRoom,
  onLeaveShip,
  onOpenPostGame,
  onClearQueue,
  onWatch,
  observer = false,
}: {
  view: PlayerView;
  /** The view has no self (a replay's room camera, #652): omits `view.you` from crew, titles and actions. */
  observer?: boolean | undefined;
  /** Phones: one strip of the clock, the crew and the menu in place of the desktop's zones (your ID card is over the room view, as on desktop). */
  strip: boolean;
  /** Offered only where End cycle is on (testing); cycles otherwise change on the server's clock. */
  canReady: boolean;
  onReady: () => void;
  /** When the next cycle begins, in server ms (null until the first view arrives, and in single player). */
  nextCycleAt: number | null;
  /** Why the AI crew is waiting on its model, pausing the cycle; null when it isn't. */
  botsPaused: BotPause | null;
  onLeave: () => void;
  /** Reopens the end screen once the game has ended; absent where it can't be closed (a live multiplayer game, #748). */
  onResults?: (() => void) | undefined;
  cheatsAllowed: boolean;
  onCheat: (cheat: Cheat, on: boolean) => void;
  onRoleCheat: (role: RoleCheat) => void;
  /** Absent on a ship without the cheat room, and while you're in it (#170). */
  onCheatRoom?: (() => void) | undefined;
  /** Absent in read-only views (replays, pre-selection ones included): Leave ship is never offered (#727). */
  onLeaveShip?: (() => void) | undefined;
  /** Opens the early post-game page for a dead multiplayer player (#632), replacing Settings' Leave ship confirm. */
  onOpenPostGame?: (() => void) | undefined;
  /** Absent in read-only views (replays). */
  onClearQueue?: (() => void) | undefined;
  /** Watches a living Mush teammate, or stops with null (#514). Absent in read-only views (replays). */
  onWatch?: ((target: PlayerId | null) => void) | undefined;
}) {
  const { you } = view;
  const { t } = useTranslation();
  const names = useNames();
  const mobile = useMobile();
  const reveal = useReplayHud()?.reveal ?? null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const sharedPlanetId = view.expedition?.shared ?? view.navigation.orbitShared;
  // An entry the orbit created and nobody shared (#675) has nothing to show here.
  const sharedPlanet = sharedPlanetId ? view.sharedPlanets.find((e) => e.id === sharedPlanetId && e.by !== null) : undefined;
  const sharer = sharedPlanet?.by;
  const sharedPlanetBy = sharer ? names.character(allPeople(view, observer).find((p) => p.id === sharer)?.character ?? sharer) : undefined;
  const endCycleLabel = you.ready ? (
    <>
      {mobile ? t(($) => $.topBar.waiting) : t(($) => $.topBar.waitingForOthers)}
    </>
  ) : (
    t(($) => $.topBar.endCycle)
  );
  // Ready can't be offered while you already are, so the button stays (disabled, "Waiting…") until the cycle ends.
  // Watching a teammate (#514), `you` is them: their Ready and action queue aren't yours, and you are dead.
  const watching = view.spectating !== undefined;
  const showReady = !observer && !watching && (canReady || you.ready);
  const ended = view.phase === "ended";
  const comatose = !observer && you.alive && view.statuses.includes("coma") && !ended;
  const hasQueue = !observer && !watching && you.alive && !comatose && (you.current !== null || you.queue.length > 0);
  const crew = crewProps(view, observer, observer ? reveal === null : undefined);
  const dead = deadCharacters(view, observer);
  // The day and cycle with the time left, then where the ship is (ShipStatus.tsx, part of the game state), in one amber
  // plate split by amber dividers. Phones abbreviate the day and cycle ("D2 · C3"), with the full words for screen readers.
  const dayCycle = { day: view.day, cycle: view.cycleOfDay };
  const clock = (
    <span className="cycle-label hud-card amber">
      {mobile ? (
        <>
          <span aria-hidden="true">{t(($) => $.topBar.dayCycleShort, dayCycle)}</span>
          <span className="sr-only">{t(($) => $.topBar.dayCycle, dayCycle)}</span>
        </>
      ) : (
        t(($) => $.topBar.dayCycle, dayCycle)
      )}
      {nextCycleAt !== null && (
        <>
          <span className="clock-divider" aria-hidden="true" />
          <CycleCountdown nextCycleAt={nextCycleAt} />
        </>
      )}
      <ShipStatus preselection={view.preselection} orbit={view.navigation.orbitName} traveling={view.navigation.traveling} launched={view.launched?.destination ?? null} expedition={view.expedition} shared={sharedPlanet} sharedBy={sharedPlanetBy} />
    </span>
  );
  // Phones: the actions (End cycle, Settings, Main menu) live in a hamburger menu, at the strip's right end, to save top bar space.
  const menu = mobile && (
    <Menu.Root>
      <Menu.Trigger className="icon-regular" aria-label={t(($) => $.menu.open)}>
        <svg className="menu-trigger-icon" width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
          <path d="M0 1h16M0 6h16M0 11h16" stroke="currentColor" strokeWidth="2" />
        </svg>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="menu-positioner">
          <Menu.Popup className="menu-popup">
            {ended && onResults && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onResults}>
                {t(($) => $.gameOver.results)}
              </Menu.Item>
            )}
            {showReady && (
              <Menu.Item nativeButton render={<button type="button" />} disabled={!canReady} onClick={onReady}>
                {endCycleLabel}
              </Menu.Item>
            )}
            <Menu.Item nativeButton render={<button type="button" />} onClick={() => setSettingsOpen(true)}>
              <img className="menu-item-icon" src={SETTINGS_ICON} alt="" />
              {t(($) => $.settings.title)}
            </Menu.Item>
            <Menu.Item nativeButton render={<button type="button" />} onClick={onLeave}>
              {t(($) => $.topBar.mainMenu)}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
  const settingsDialog = (
    <SettingsDialog
      cheatsAllowed={cheatsAllowed}
      activeCheats={you.cheats}
      onCheat={onCheat}
      onRoleCheat={onRoleCheat}
      onCheatRoom={onCheatRoom}
      onLeaveShip={onLeaveShip}
      onOpenPostGame={onOpenPostGame}
      leaveShip={!onLeaveShip || view.phase === "ended" ? null : !view.you.alive || watching ? "dead" : view.preselection ? "preselection" : null}
      onLeave={onLeave}
      hideTrigger={mobile}
      mainMenu={!mobile}
      {...(mobile ? { open: settingsOpen, onOpenChange: setSettingsOpen } : {})}
    />
  );
  return (
    <header className={`top-bar${hasQueue ? " top-bar-queue" : ""}`}>
      {/* While an action is under way the cancel bar covers the bar's normal contents, which stay laid out (hidden and
          inert) so the bar keeps its height and nothing below it moves. */}
      {hasQueue && (
        <div className="action-queue-overlay">
          <ActionQueue view={view} onClear={onClearQueue} />
        </div>
      )}
      <div className="top-bar-contents" inert={hasQueue} aria-hidden={hasQueue || undefined}>
        {/* Desktop zones (UI coherence step 5): time on the left, the alerts between the ship's resources in the middle, the titles, the crew bar and the actions on the right. Phones
            have one strip: the clock on the left, the crew button and the menu on the right (top-bar.css); the alerts are at the
            bottom of the ship card (ShipOverlay) and the AI-paused tag is on the ID card in the room view (GameView). */}
        {strip ? (
          <div className="summary-strip">
            {comatose ? <span /> : clock}
            <span className="summary-strip-end">
              {!comatose && view.ship && <CrewBar compact {...crew} />}
              <WatchSelect view={view} onWatch={onWatch} />
              {menu}
            </span>
          </div>
        ) : (
          <div className="cycle">
            {!comatose && clock}
            {!comatose && botsPaused && <BotsPausedTag pause={botsPaused} />}
          </div>
        )}
        {!mobile && !comatose && view.ship && <TopBarShip ship={view.ship} hunters={view.hunters} alerts={view.alerts} solLinked={view.comms.linked} lost={view.lost} />}
        <div className="top-bar-actions">
          {!mobile && (
            <>
              {!comatose && view.ship && view.titles.length > 0 && <TitlesChip titles={view.titles} preselection={view.preselection} dead={dead} />}
              {!comatose && view.ship && <CrewBar {...crew} />}
              {ended && onResults && (
                <button type="button" onClick={onResults}>
                  {t(($) => $.gameOver.results)}
                </button>
              )}
              {/* A regular icon button with a thick right arrow; End cycle (or Waiting for others…) is its tooltip and accessible name. */}
              {showReady && <IconButton className="icon-regular" icon={<ArrowIcon direction="right" />} label={you.ready ? t(($) => $.topBar.waitingForOthers) : t(($) => $.topBar.endCycle)} disabled={!canReady} onClick={onReady} />}
            </>
          )}
          {!strip && <WatchSelect view={view} onWatch={onWatch} />}
          {settingsDialog}
        </div>
      </div>
    </header>
  );
}, (a, b) => {
  const [v, w] = [a.view, b.view];
  const aQueue = v.you.current !== null || v.you.queue.length > 0;
  const bQueue = w.you.current !== null || w.you.queue.length > 0;
  if (
    a.observer !== b.observer ||
    a.strip !== b.strip ||
    a.canReady !== b.canReady ||
    a.nextCycleAt !== b.nextCycleAt ||
    a.botsPaused !== b.botsPaused ||
    a.cheatsAllowed !== b.cheatsAllowed ||
    a.onReady !== b.onReady ||
    a.onLeave !== b.onLeave ||
    a.onResults !== b.onResults ||
    a.onCheat !== b.onCheat ||
    a.onRoleCheat !== b.onRoleCheat ||
    a.onCheatRoom !== b.onCheatRoom ||
    a.onLeaveShip !== b.onLeaveShip ||
    a.onOpenPostGame !== b.onOpenPostGame ||
    a.onClearQueue !== b.onClearQueue ||
    a.onWatch !== b.onWatch ||
    aQueue !== bQueue
  ) {
    return false;
  }
  if (aQueue) return sameViewExceptSpots(v, w);
  return (
    v.you.id === w.you.id &&
    v.you.character === w.you.character &&
    v.you.role === w.you.role &&
    v.you.alive === w.you.alive &&
    v.you.ready === w.you.ready &&
    v.you.cheats === w.you.cheats &&
    v.statuses === w.statuses &&
    v.phase === w.phase &&
    v.day === w.day &&
    v.cycleOfDay === w.cycleOfDay &&
    v.preselection === w.preselection &&
    v.livingAlphaMush === w.livingAlphaMush &&
    v.sleepers === w.sleepers &&
    v.navigation === w.navigation &&
    v.launched === w.launched &&
    v.expedition === w.expedition &&
    v.sharedPlanets === w.sharedPlanets &&
    v.ship === w.ship &&
    v.hunters === w.hunters &&
    v.titles === w.titles &&
    v.alerts === w.alerts &&
    v.comms.linked === w.comms.linked &&
    v.lost === w.lost &&
    v.spectating === w.spectating &&
    v.watchable === w.watchable &&
    v.config.seats === w.config.seats &&
    sameCrewState(v.players, w.players)
  );
});

