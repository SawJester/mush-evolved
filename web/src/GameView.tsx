// Thin view layer: renders a PlayerView and emits intents. No game logic here;
// the server decides what is legal and sends it in view.actions. No socket either: see GameScreen.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { type AckedClientMessage, CHEAT_ROOM, CORPSE_ITEM, GRAVEYARD_CHANNEL, needsLaunchChoice, SUPPORT_DRONE_ITEM, doorId, doorOtherRoom, isLostPlace, isSpacePlace, knownBrokenDoors, legalIn, type Action, type BotPause, type ChannelId, type CharacterId, type Cheat, type GameClientMessage, type KubeOpId, type PlayerId, type PlayerView, type PostGameView, type PrivateChannelId, type RoleCheat, type RoomId, type SharedPlanetId, type SocialMessage, type Spot, type Target } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { Hint } from "./hud/IconButton.tsx";
import { DOUBLE_PRESS_MS } from "./hud/DoublePress.tsx";
import { BottomNav, type MobilePanel } from "./hud/BottomNav.tsx";
import { ComaNotice } from "./hud/ComaNotice.tsx";
import { DeathNotice } from "./hud/DeathNotice.tsx";
import { RoomList } from "./hud/RoomList.tsx";
import { RoomOccupants } from "./hud/RoomOccupants.tsx";
import { InspectPanel } from "./hud/InspectPanel.tsx";
import { InventoryOverlay } from "./hud/InventoryOverlay.tsx";
import { defaultRoomZoom, stepZoom, ZoomControls } from "./hud/ZoomControls.tsx";
import { NotesOverlay } from "./hud/NotesOverlay.tsx";
import { hasTrackers, TrackersOverlay } from "./hud/TrackersOverlay.tsx";
import { loadTrackerTab, OpenTrackerContext, saveTrackerTab, type TrackedFeature } from "./hud/trackers.ts";
import { ShipOverlay } from "./hud/ShipOverlay.tsx";
import { Announcer } from "./hud/Announcer.tsx";
import { ITrackie } from "./hud/ITrackie.tsx";
import { MentionsProvider } from "./hud/mentionsContext.tsx";
import { PatrolCockpit } from "./hud/PatrolCockpit.tsx";
import { TurretCockpit } from "./hud/TurretCockpit.tsx";
import { IcarusPanel } from "./hud/IcarusPanel.tsx";
import { LostPanel } from "./hud/LostPanel.tsx";
import { SpacePanel } from "./hud/SpacePanel.tsx";
import { PeekBar } from "./hud/PeekBar.tsx";
import { TerminalDialog } from "./hud/TerminalDialog.tsx";
import { EndScreen } from "./hud/EndScreen.tsx";
import { Acknowledgements } from "./hud/Acknowledgements.tsx";
import { DismantleDialog, type Dismantle } from "./hud/DismantleDialog.tsx";
import { LandingWarningDialog } from "./hud/LandingWarningDialog.tsx";
import { LaunchDialog } from "./hud/LaunchDialog.tsx";
import { SelfHud } from "./hud/SelfHud.tsx";
import { type ReplayHud, ReplayHudProvider } from "./hud/replayHud.tsx";
import { TipCard } from "./hud/TipCard.tsx";
import { useKeyboardOverRoom } from "./hud/useKeyboardOverRoom.ts";
import { nextInStack, resolveTarget, sameTarget } from "./hud/targets.ts";
import { useRoomFocus } from "./hud/useRoomFocus.ts";
import { useBackButton } from "./hud/backButton.ts";
import { TopBar } from "./hud/TopBar.tsx";
import { PlayerSummary } from "./hud/PlayerSummary.tsx";
import { BotsPausedTag } from "./hud/BotsPausedTag.tsx";
import { ServerClockContext, serverTime, type ServerClock } from "./hud/serverClock.ts";
import { shipPace, type Corpse, type Drone, type Hostile, type Occupant, type ScenePoint } from "./iso/scene.ts";
import { CAMERA_ICON, FIRE_ICON, orbitImage, skillIcon } from "./art/assets.ts";
import { RoomView } from "./iso/RoomView.tsx";
import { type DoorMove, recentDoorMoves } from "./iso/doorMoves.ts";
import { useCheatRoom, useShipLayout } from "./iso/shipLayout.ts";
import { useActingOn } from "./iso/useActingOn.ts";
import { useFogDepth } from "./fogDepth.ts";
import { useSpeechBubbles } from "./scene/useSpeechBubbles.ts";
import type { Bar } from "./scene/ActionBar.tsx";
import { WakeUpAnnouncement } from "./WakeUp.tsx";
import { useNames } from "./i18n/names.ts";
import { Minimap } from "./scene/Minimap.tsx";
import { reportedBrokenEquipment } from "./scene/plan.ts";
import { useMobile } from "./useMobile.ts";
import { SpaceBackdrop } from "./SpaceBackdrop.tsx";
import { BackdropContext } from "./iso/backdrop.ts";
import { GameTransportProvider, useScopedTransport } from "./gameTransportContext.tsx";
import i18n from "i18next";
import { useLandingGate } from "./useLandingGate.ts";
import { noticeFailure, noticeSuccess, refusalText, requestReliably, type RequestOptions, type SubmitOutcome, type Submitted } from "./reliableSubmit.ts";
import { createActionSends } from "./actionSends.ts";
import { showError } from "./Toasts.tsx";
import { useChatOutbox } from "./chatOutbox.ts";
import { useDamageFlashes } from "./fx/useDamageFlashes.ts";
import { useGas } from "./fx/useGas.ts";
import { allPeople } from "./viewPeople.ts";
import { cameraView } from "./cameraView.ts";
import { RESIZER_CLASS, ThreePanel } from "./hud/ThreePanel.tsx";
import { useStable } from "./useStable.ts";

/** Where the game keeps the desktop's Inspect and iTrackie widths (#710). The design kit never reads it. */
const PANEL_WIDTHS_KEY = "mush2.panelWidths";

export interface GameViewProps {
  view: PlayerView;
  /** Sends one message to the server. Absent in a read-only view (a replay): every intent is hidden or inert. */
  send?: ((msg: GameClientMessage) => void) | undefined;
  /** The last walk the server refused because someone holds the cell (#799), `n` new each time. */
  refusedWalk?: { x: number; y: number; n: number } | null | undefined;
  /** Back to the main menu. Navigation, not a game intent, so a replay has it too. */
  onLeave: () => void;
  /** Plays the screen-reader wake-up line (a fresh join from the lobby). */
  waking?: boolean;
  cheatsAllowed?: boolean;
  /** A dev server in pre-selection: the Superkube's Crew tab seats bots (`spawnBot`). */
  botSpawning?: boolean;
  /** The server's clock for countdowns and action bars: live, an offset from ours; in a replay, frozen at the step. */
  clock?: ServerClock;
  nextCycleAt?: number | null;
  botsPaused?: BotPause | null;
  /** Playback controls (a replay), or how late the view is (a watched ship, #846): along the bottom on desktop, above the bottom nav on a phone, on every tab. */
  transport?: ReactNode;
  /**
   * Nobody walks into place this render: everyone, you included, jumps there, and leaving a room switches at once.
   * A replay sets it on any move that isn't a single step forward (a step back, a cycle jump, a seek).
   */
  snapWalks?: boolean;
  /** The game's room, for the end screen's "Watch the replay" link and the death view's link to watch the ship (live only). */
  replayId?: string | undefined;
  /** Post-game standing (#630): multiplayer only, sent once dead or ended; null in single player, replays, or while alive. */
  postGame?: PostGameView | null | undefined;
  /** LocalStorage key for this seat's post-game draft (#633); live games only. */
  postGameDraftKey?: string | undefined;
  /**
   * A replay's additions to the HUD (#371): jump-to-step on every line and, in all-seeing, the hidden side of
   * everyone. Only the replay page passes it; `GameScreen` never does, so a live game has no way to show any of it.
   */
  replayHud?: ReplayHud | undefined;
  /**
   * Room-camera mode (a replay's, #652, and a watched ship's, #846): watches `view.you.room` without a real self (`view.you` is a placeholder). Hides
   * every "you" surface, lists room occupants in the left panel when nothing is selected, and excludes `view.you` from
   * scene occupants, minimap, crew bar, mentions, search and damage flashes.
   */
  observer?: boolean | undefined;
  /**
   * A replay's room camera switch: a double press on a room in the minimap, or on one of the room's doors, watches
   * that room (in place of the move a door's double press makes in a live game). Every door of the room counts.
   */
  onWatchRoom?: ((room: RoomId) => void) | undefined;
}

/** Two presses on the same door or minimap room within this long make a double press (the action buttons' window). */
const WATCH_PRESS_MS = DOUBLE_PRESS_MS;
const ignoreMove = () => {};
const NO_ROOMS = new Set<RoomId>();

const LIVE: ServerClock = { offset: 0 };
/**
 * Actions written in a free-text dialog (#590): their dialog waits for the ack and keeps the draft on a refusal or a
 * lost answer, so they skip the tactical notices (actionSends.ts).
 */
const FORM_ACTIONS: ReadonlySet<Action["type"]> = new Set(["tell_joke", "write_post_it"]);
const OFFLINE: SubmitOutcome = { ok: false, failure: { lost: "offline" } };
const NO_DOOR_MOVES: ReadonlyMap<string, DoorMove> = new Map();

/**
 * The game screen without a socket: renders a `PlayerView` and turns clicks into intents through `send`. GameScreen
 * feeds it a live game; a replay can feed it recorded views with no `send`.
 */
export function GameView({ view: given, send, refusedWalk, onLeave, waking = false, cheatsAllowed = false, botSpawning = false, clock = LIVE, nextCycleAt = null, botsPaused = null, transport, snapWalks = false, replayId, postGame = null, postGameDraftKey, replayHud, observer = false, onWatchRoom }: GameViewProps) {
  const { t } = useTranslation();
  // Read-only, the view grants nothing: no actions (so no action buttons, Ready or Go) and no channel to post in
  // (so every thread shows as read-only, as it does for the dead). Taking things away is not deciding legality.
  const readOnly = !send;
  const view = useMemo(() => (readOnly ? { ...given, actions: [], chatChannels: [] } : given), [given, readOnly]);
  // Watching another room through its camera (Watchman, #713): the room view shows that room (`seen`), as an observer's,
  // since you aren't in it; everything else stays yours, and acting ends the watching.
  const camera = observer ? null : (view.watching ?? null);
  const seen = useMemo(() => (camera ? cameraView(view, camera) : view), [view, camera]);
  const seenRoom = seen.you.room;
  const selfless = observer || camera !== null;
  // Switching to a camera, between two or back is no walk: everyone is drawn where they are.
  const lastCamera = useRef(camera?.room);
  const cameraSwitched = lastCamera.current !== camera?.room;
  useEffect(() => {
    lastCamera.current = camera?.room;
  });
  const post = (msg: GameClientMessage) => send?.(msg);
  // Watching a living Mush teammate (#514): the view is theirs, with nothing to act on. Nothing that would act, post
  // anywhere but your graveyard, or change their seat goes out; your own notes, report, post-game and Leave ship still do.
  const watching = given.spectating !== undefined;
  /** You, the seat's own body: dead while watching, though the view's `you` is the living teammate. */
  const ownAlive = given.you.alive && !watching;
  // Social intents wait for the server's ack (#589): the form that sent one keeps its fields until then.
  const gameTransport = useScopedTransport(send);
  const request = (msg: SocialMessage, options?: RequestOptions): Submitted => (readOnly || watching ? undefined : requestReliably(gameTransport, msg, options));
  // Tactical and world intents (#590): sent once with a `reqId`, never again after a reconnect; a refusal or a lost
  // answer is an error notice, one for however many were lost together.
  const actionSends = useMemo(
    () => createActionSends(gameTransport, { refused: (code) => showError(refusalText(code)), uncertain: () => showError(i18n.t(($) => $.actions.mayNotHaveGoneThrough)) }),
    [gameTransport],
  );
  /** Whether the socket is open; when it isn't, says so instead of sending, so nothing plays for a send that didn't go out. */
  const online = () => {
    if (gameTransport.isOpen()) return true;
    showError(i18n.t(($) => $.actions.offline));
    return false;
  };
  const tactical = (msg: AckedClientMessage) => {
    if (watching && msg.type !== "leaveShip") return;
    if (!readOnly && online()) void actionSends.send(msg);
  };
  /** Watches a teammate by body, or stops with null (#514). Absent in a replay. */
  const watch = readOnly
    ? undefined
    : (target: PlayerId | null) => {
        if (online()) post({ type: "watch", target });
      };
  // Chat goes through the live game's outbox, held until acked (#588); elsewhere (tests, the design kit) straight out.
  const outbox = useChatOutbox();
  const chat = (channel: ChannelId, text: string, as?: PlayerId) => {
    if (watching && channel !== GRAVEYARD_CHANNEL) return;
    if (outbox && send) outbox.submit(channel, text, as);
    else post({ type: "chat", channel, text, ...(as !== undefined && { as }) });
  };
  const [zoom, setZoom] = useState(defaultRoomZoom);
  /** Where a middle-button drag pinned the room's camera, or null while it follows you. Only the recenter button or Escape clears it. */
  const [pan, setPan] = useState<ScenePoint | null>(null);
  const names = useNames();
  const layout = useCheatRoom(useShipLayout(), view.you.room === CHEAT_ROOM);
  const roomTitleId = useId();
  /** UI-only state: what the inspect panel shows. Null means yourself. */
  const [selected, setSelected] = useState<Target | null>(null);
  // Phone layout only: which panel is on screen, and a door tapped in the room.
  const mobile = useMobile();
  const mainRef = useRef<HTMLElement>(null);
  useKeyboardOverRoom(mainRef, mobile);
  /** Desktop: the fixed layer the star field fills the screen from (SpaceBackdrop.tsx); null on phones. */
  const [backdrop, setBackdrop] = useState<HTMLDivElement | null>(null);
  const fogDepth = useFogDepth();
  const [panel, setPanel] = useState<MobilePanel>("room");
  const [roomLogRequest, setRoomLogRequest] = useState(0);
  /** Equipment id of the terminal window that is open, if any. UI-only. */
  const [terminalId, setTerminalId] = useState<string | null>(null);
  // The end screen takes the room view's place (#748) when the game ends (and after a reload); in single player and
  // replays its × lets you look around. A replay stepping back from the end reopens it for the next time the end comes
  // (the derived-state pattern). A live multiplayer game's can't be closed: the room view is no use once it's over.
  const endClosable = readOnly || postGame === null;
  const [endClosed, setEndClosed] = useState(false);
  if (endClosed && view.phase !== "ended") setEndClosed(false);
  // Early post-game page (#632): opened from the Leave ship row or Settings' Leave ship button while dead in multiplayer.
  const [postGameOpen, setPostGameOpen] = useState(false);
  if (postGameOpen && (view.phase === "ended" || ownAlive || postGame === null)) setPostGameOpen(false);
  /** Dead in multiplayer with the ship still flying: the room view's Leave ship row opens the post-game page (#748). */
  const canOpenPostGame = !readOnly && postGame !== null && !ownAlive && view.phase !== "ended";
  const endShown = view.phase === "ended" ? !endClosed || !endClosable : postGameOpen && postGame !== null;
  // On a phone the page is on the Room tab: the game ending brings you there, as opening it from Settings does.
  const [lastPhase, setLastPhase] = useState(view.phase);
  if (lastPhase !== view.phase) {
    setLastPhase(view.phase);
    if (view.phase === "ended") setPanel("room");
  }
  // A door's id is the same from both sides, so arriving in a new room clears any selected door instead of
  // keeping "Door to <the room you left>" selected.
  const [lastRoom, setLastRoom] = useState(seenRoom);
  if (lastRoom !== seenRoom) {
    setLastRoom(seenRoom);
    if (selected?.kind === "door") setSelected(null);
  }
  // A camera switched on, over or off shows another room: whatever was selected in the last one is dropped.
  const [selectionCamera, setSelectionCamera] = useState(camera?.room);
  if (selectionCamera !== camera?.room) {
    setSelectionCamera(camera?.room);
    setSelected(null);
  }
  // Bumped when the room list selects something, to move focus to where its actions are (a screen reader's next step).
  const [focusActions, setFocusActions] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusActions` is a trigger, read from the DOM once the selection has rendered.
  useEffect(() => {
    if (!focusActions) return;
    const usePeek = mobile && !observer;
    const panel = document.querySelector<HTMLElement>(usePeek ? ".peek-bar" : ".inspect");
    const first = panel?.querySelector<HTMLElement>(usePeek ? ".peek-actions button:not([inert])" : ".inspect-actions button");
    (first ?? panel)?.focus();
  }, [focusActions]);
  const body = view.you.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `body` is a trigger: a Transfer moves you to another body, so a selection made from the old one is dropped.
  useEffect(() => {
    setSelected(null);
    setTerminalId(null);
  }, [body]);

  // Desktop: clicking anywhere outside the inspect panel resets it to yourself. This runs on the document's
  // click, after React's handlers, so a click that selects something (person, item, equipment, door) sets
  // `selectedByThisClick` and is left alone. Resetting earlier, on pointerdown, flashed the portrait first.
  // Not on a phone: there the peek bar's "More" sits outside the panel and needs the selection kept.
  const selectedByThisClick = useRef(false);
  const markSelected = () => {
    selectedByThisClick.current = true;
    setTimeout(() => {
      selectedByThisClick.current = false; // after the click has finished dispatching
    }, 0);
  };
  useEffect(() => {
    if (mobile) return;
    const reset = (e: MouseEvent) => {
      if (selectedByThisClick.current) return;
      // A window opened from the panel (the Superkube, a document) is portaled outside it; clicks inside it count as inside.
      if (e.target instanceof Element && !e.target.closest(`.inspect, [role='dialog'], .${RESIZER_CLASS}`)) setSelected(null);
    };
    document.addEventListener("click", reset);
    return () => document.removeEventListener("click", reset);
  }, [mobile]);

  // You walk up to whatever your action is on, when it starts (cosmetic; see useActingOn).
  const { actingOn, sentCount, sent } = useActingOn(view.you, view.statuses, [...view.inventory, ...view.roomItems]);
  // Acting shows its result in the iTrackie's Room log tab; the phone's bottom nav stays where it is.
  // A launch while carrying critical items waits for the launch dialog's choice (#517).
  const [pendingLaunch, setPendingLaunch] = useState<Action | null>(null);
  // Dismantling can't be undone, so it waits for a confirmation.
  const [pendingDismantle, setPendingDismantle] = useState<Dismantle | null>(null);
  // An action that would leave a pilot short of the AP to land waits for the landing warning's answer first (#832).
  const landingGate = useLandingGate(view);
  /** Does an action; a free-text dialog's action returns its answer to come (FORM_ACTIONS). */
  const act = (action: Action): Submitted => {
    if (readOnly || watching) return;
    return landingGate.hold(action, () => launchStable(action)) ?? launch(action);
  };
  /** Past the landing warning: asks about critical items or a dismantling if it must, then sends. */
  const launch = (action: Action): Submitted => {
    if (needsLaunchChoice(action, view.inventory)) {
      setPendingLaunch(action);
      return;
    }
    if (action.type === "dismantle") {
      setPendingDismantle(action);
      return;
    }
    return perform(action);
  };
  const launchStable = useStable(launch);
  /** Sends an action, its confirmations answered. */
  const perform = (action: Action): Submitted => {
    const form = FORM_ACTIONS.has(action.type);
    // Offline, nothing goes out and nothing plays (no walk-up, no terminal); a dialog keeps its draft.
    if (form ? !gameTransport.isOpen() : !online()) return Promise.resolve(OFFLINE);
    setPendingLaunch(null);
    setPendingDismantle(null);
    const msg = { type: "action", action } as const;
    const submitted = form ? requestReliably(gameTransport, msg, { resend: false }) : actionSends.send(msg);
    landingGate.track(action, submitted);
    sent(action);
    // An action on an item of a stack moves the selection to the next one, so pressing again works through the stack.
    const next = nextInStack(view, selected, action);
    if (next) select({ kind: "item", id: next.id });
    if (action.type === "access") {
      setTerminalId(action.equipment);
      // A turret takes over the room view, so a phone shows it (it may be accessed from the inspect tab).
      if (mobile && view.roomEquipment.some((e) => e.id === action.equipment && e.type === "TURRET_COMMAND")) showPanel("room");
    }
    setRoomLogRequest((n) => n + 1);
    return submitted;
  };

  /** Clicking a turret's chair accesses the turret, if you can right now. */
  const sitAtTurret = (equipment: string): boolean => {
    const access = legalIn(view).find((a) => a.type === "access" && a.equipment === equipment);
    if (access) void act(access);
    return !!access;
  };

  const bubbles = useSpeechBubbles(view.chat, view.readChannels, view.you.alive);

  const { you } = view;
  const comatose = !observer && you.alive && view.statuses.includes("coma") && view.phase !== "ended";
  const reachable = onWatchRoom ? new Set(view.doors.map((d) => d.to)) : new Set(legalIn(view).flatMap((a) => (a.type === "move" ? [a.to] : [])));
  /** The rooms you can go to through the doors on screen: none on camera, whose doors aren't yours. The minimap keeps your own. */
  const seenReachable = camera ? NO_ROOMS : reachable;
  // Away with an expedition, or aboard the docked Icarus (owner, 2026-11-17): both show the Icarus panel. Aboard, you
  // are still in the bay (#469), where the others see you and can reach you.
  const isLost = !observer && isLostPlace(you.room);
  // Out in space after ejecting (#390): a panel of its own, laid out like being lost.
  const inSpace = !observer && isSpacePlace(you.room);
  const inIcarus = !observer && (view.expedition?.report !== undefined || you.boardedIcarus === true);
  // In the Icarus (docked or away) or lost on a planet: its panel takes the whole room view (no ID card, minimap or mobile peek bar).
  const inExpeditionScreen = inIcarus || isLost || inSpace;
  /** The room view shows your room's scene (not death, the patrol cockpit, a lost place or Icarus), so it gets the name plate. */
  const leaveIcarus = inIcarus ? view.actions.find((o) => o.action.type === "leave_icarus") : undefined;
  /** Flying a patrol ship: the cockpit takes the room view. */
  const inCockpit = !observer && view.patrolShip !== null && view.patrolShip !== undefined && view.expedition?.report === undefined;
  const inRoom = observer || (you.alive && !inCockpit && !inExpeditionScreen);
  // Someone pushing a wheelchair walks behind the person in it, who can't walk off; the room view knows no more than that.
  const pushing = new Map(allPeople(view, observer).flatMap((p) => (p.pushedBy !== undefined ? [[p.pushedBy, p.id] as const] : [])));
  const occupant = (p: { id: string; isBot: boolean; character: CharacterId; statuses: string[]; busy?: Bar; lying?: string; spot?: Spot; pushedBy?: string }): Occupant => {
    const isSelf = !observer && p.id === you.id;
    const busy = isSelf && you.current ? { bar: you.current, label: names.action(you.current.action.type) } : p.busy && { bar: p.busy };
    return {
      id: p.id,
      name: names.character(p.character),
      isBot: p.isBot,
      character: p.character,
      you: isSelf,
      ...((isSelf ? you.lyingIn : p.lying) && { lying: isSelf ? you.lyingIn : p.lying }),
      ...(p.spot && { spot: p.spot }),
      ...(pushing.has(p.id) && { follows: pushing.get(p.id)! }),
      ...(p.pushedBy !== undefined && { rooted: true }),
      statuses: isSelf ? view.statuses : p.statuses,
      ...(busy && { busy }),
    };
  };
  // Where the view places other people outside your room (everyone with ACTOPI on, nobody with it off).
  const nearby: Partial<Record<RoomId, Occupant[]>> = {};
  for (const p of view.players) if (p.room !== undefined && p.room !== seenRoom) (nearby[p.room] ??= []).push(occupant(p));
  // Only the watched room's lines, so your own room's moves and gas don't play in it.
  const seenLog = useMemo(() => (camera ? view.log.filter((e) => e.room === camera.room) : view.log), [view.log, camera]);
  // Who just came in or went out, and through which door (they walk through it). Nobody, when snapping.
  const doorMoves = snapWalks ? NO_DOOR_MOVES : recentDoorMoves(seenLog, view.players, serverTime(clock, Date.now()));
  // Corpses on the floor here, drawn lying down. Whose body each is comes from the view (`ItemView.of`).
  const corpses: Corpse[] = seen.roomItems
    .filter((i) => i.type === CORPSE_ITEM)
    .map((i) => ({ id: i.id, character: allPeople(view, observer).find((p) => p.id === i.of)?.character, ...(i.cell && { cell: i.cell }) }));
  // Support drones on the floor here (#411), floating over their shadows.
  const drones: Drone[] = seen.roomItems.filter((i) => i.type === SUPPORT_DRONE_ITEM).map((i) => ({ id: i.id, ...(i.cell && { cell: i.cell }) }));
  // Who was just hit in combat here (#708): their sprites flash red. Nothing replays on a replay's jump.
  const flashes = useDamageFlashes(seen, snapWalks, selfless);
  // A Mass Mushification fills your room with gas for a few seconds.
  const gas = useGas(seenLog, clock, snapWalks);
  // Hostile NPCs here (shared/src/hostiles.ts), standing in their kind's art.
  const hostiles: Hostile[] = seen.hostiles.map(({ id, kind, name, statuses, cell }) => ({ id, kind, ...(cell && { cell }), ...(name !== undefined && { name }), ...(statuses && { statuses }) }));
  const move = (to: string) => (onWatchRoom ? onWatchRoom(to as RoomId) : act({ type: "move", to }));
  // A replay's double press on a door (onWatchRoom): counted from the taps, not the dblclick event (touch has none
  // reliably). A room camera on a phone opens Inspect on a door tap, so it waits out the window first.
  const doorPress = useRef<{ to: RoomId; at: number; inspect: ReturnType<typeof setTimeout> | null } | null>(null);
  useEffect(() => () => {
    const pending = doorPress.current?.inspect;
    if (pending) clearTimeout(pending);
  }, []);
  const select = (t: Target | null) => {
    markSelected();
    setSelected(t);
  };
  const tapDoor = (to: RoomId) => {
    if (onWatchRoom) {
      const last = doorPress.current;
      if (last?.inspect) clearTimeout(last.inspect);
      if (last && last.to === to && performance.now() - last.at < WATCH_PRESS_MS) {
        doorPress.current = null;
        onWatchRoom(to);
        return;
      }
      select({ kind: "door", id: doorId(seenRoom, to) });
      const inspect = observer && mobile ? setTimeout(() => showPanel("inspect"), WATCH_PRESS_MS) : null;
      doorPress.current = { to, at: performance.now(), inspect };
      return;
    }
    select({ kind: "door", id: doorId(seenRoom, to) });
    if (observer && mobile) showPanel("inspect");
  };
  // Fall back to yourself when nothing is selected or the selection is gone (left the room, item moved away).
  const inSeen = selected ? resolveTarget(seen, selected, selfless) : null;
  // On camera you can still select yourself and what you carry, on your own panel; the rest of your own room isn't shown.
  const own = camera && selected && !inSeen ? resolveTarget(view, selected) : null;
  const ownSelection = own && ((own.kind === "player" && own.person.id === you.id) || (own.kind === "item" && own.carried)) ? own : null;
  const resolvedSelection = inSeen ?? ownSelection;
  /** The selection is in the room on camera: its panel reads that room, with nothing of yours. */
  const onCamera = camera !== null && inSeen !== null;
  const hasSelection = resolvedSelection !== null;
  const target: Target = hasSelection ? selected! : { kind: "player", id: you.id };
  const selectedOrNull: Target | null = hasSelection ? target : observer ? null : target;
  /** Tapping what is already selected in the room (a person, equipment) deselects it, which shows yourself. Item tiles do the same in InventoryPanel. */
  const toggleSelect = (t: Target | null) => {
    if (observer && mobile && t) {
      select(t);
      showPanel("inspect");
      return;
    }
    select(t && hasSelection && sameTarget(target, t) ? null : t);
  };
  // Which room view overlay is open (inventory, notes or the minimap), and Escape's back-out order (#582).
  const { focus, setFocus, closeFocused, openChange, holdEscape } = useRoomFocus({ active: hasSelection, back: () => setSelected(null) }, { active: pan !== null, back: () => setPan(null) });
  /** Switches phone tabs, closing the room view's overlay in the same update, so no render shows it on the new tab. */
  const showPanel = (next: MobilePanel) => {
    setPanel(next);
    setFocus("none");
  };
  const openPostGame = () => {
    setPostGameOpen(true);
    showPanel("room");
  };
  // The tracker panel's picked tab, remembered per device (#673). Its feature threads in the iTrackie open it on their
  // tab; on a phone that is another tab, so it switches to the room view first.
  const [trackerTab, setTrackerTab] = useState(loadTrackerTab);
  const pickTrackerTab = useCallback((tab: TrackedFeature) => {
    setTrackerTab(tab);
    saveTrackerTab(tab);
  }, []);
  const trackable = hasTrackers(view);
  // The Astrophysics card a planet's thread asked for (#675), and the planet thread a card asks the iTrackie to open,
  // with a count so asking twice for the same one opens it again.
  const [trackerPlanet, setTrackerPlanet] = useState<SharedPlanetId | null>(null);
  const [planetRequest, setPlanetRequest] = useState<{ id: SharedPlanetId; key: number } | null>(null);
  const openPlanetThread = useCallback(
    (id: SharedPlanetId) => {
      setPlanetRequest((cur) => ({ id, key: (cur?.key ?? 0) + 1 }));
      // A phone shows one panel at a time: go to the iTrackie, which closes the trackers. A desktop keeps them open.
      if (mobile) {
        setPanel("itrackie");
        setFocus("none");
      }
    },
    [mobile, setFocus],
  );
  // Stable, as the iTrackie's context value.
  const openTracker = useCallback(
    (tab: TrackedFeature, planet?: SharedPlanetId) => {
      setTrackerPlanet(planet ?? null);
      pickTrackerTab(tab);
      if (mobile) setPanel("room");
      setFocus("trackers");
    },
    [mobile, pickTrackerTab, setFocus],
  );
  // Losing global chat (dropping the iTrackie) takes the panel away, and closes it if open.
  const closeTrackers = openChange.trackers;
  useEffect(() => {
    if (!trackable) closeTrackers(false);
  }, [trackable, closeTrackers]);
  const selectedDoor = target.kind === "door" ? doorOtherRoom(target.id, seenRoom) ?? null : null;
  const brokenDoors = useMemo(() => new Set(seen.doors.filter((d) => d.broken).map((d) => d.to)), [seen.doors]);
  // Keyed by the ids themselves, so the set (and the room's scene) only changes when a report comes or goes.
  const brokenEquipment = useMemo(() => reportedBrokenEquipment(view.alerts), [view.alerts]);
  // The minimap shows every broken door you know of: your room's, reported ones and the piston sensors' (#330).
  const mapBrokenDoors = [...new Set([...knownBrokenDoors(view), ...knownBrokenDoors(seen)])];
  const reportedKey = view.alerts.reports.flatMap((r) => (r.kind === "equipment" ? [r.id] : [])).join(",");
  const reportedBroken = useMemo(() => new Set(reportedKey ? reportedKey.split(",") : []), [reportedKey]);
  const burningKey = view.burningRooms.join(",");
  const burningRooms = useMemo(() => new Set(burningKey ? (burningKey.split(",") as RoomId[]) : []), [burningKey]);

  // The Superkube's options (#170): a cheat input, so only while cheats are allowed, and never in a replay.
  const canKube = cheatsAllowed && !readOnly && !watching;
  const kubeFn = (op: KubeOpId, arg?: string | number) => tactical(arg === undefined ? { type: "kube", op } : { type: "kube", op, arg });
  const kubeStable = useStable(kubeFn);
  const kube = canKube ? kubeStable : undefined;
  // Its Crew tab: seats a bot as one character, or without one, in every free seat (dev servers, pre-selection only).
  const canSpawnBot = canKube && botSpawning && view.preselection;
  const spawnBotStable = useStable((character?: CharacterId) => tactical(character ? { type: "spawnBot", character } : { type: "spawnBot" }));
  const spawnBot = canSpawnBot ? spawnBotStable : undefined;

  // Stable callbacks for memoized HUD children (#785): each keeps its identity while always running the latest closure.
  const actStable = useStable(act);
  const performStable = useStable(perform);
  const selectStable = useStable(select);
  const deselectStable = useCallback(() => selectStable(null), [selectStable]);
  const moveStable = useStable(move);
  const chatStable = useStable(chat);
  const showPanelStable = useStable(showPanel);
  const openPostGameStable = useStable(openPostGame);
  const closeTerminal = useCallback(() => setTerminalId(null), []);
  const cancelLaunch = useCallback(() => setPendingLaunch(null), []);
  const cancelDismantle = useCallback(() => setPendingDismantle(null), []);
  const openResults = useCallback(() => setEndClosed(false), []);
  const recenterStable = useCallback(() => setPan(null), []);
  const readyStable = useCallback(() => {
    void actStable({ type: "ready" });
  }, [actStable]);
  const cheatStable = useStable((cheat: Cheat, on: boolean) => tactical({ type: "cheat", cheat, on }));
  const roleCheatStable = useStable((role: RoleCheat) => tactical({ type: "roleCheat", role }));
  const cheatRoomStable = useStable(() => tactical({ type: "cheatRoom" }));
  const leaveShipStable = useStable(() => tactical({ type: "leaveShip" }));
  const clearQueueStable = useStable(() => tactical({ type: "clearQueue" }));
  const watchStable = useStable((target: PlayerId | null) => watch?.(target));
  const renameItemStable = useStable((item: string, name: string) => request({ type: "renameItem", item, name }));
  const announceStable = useStable((text: string, source: "itrackie" | "megaphone") => request({ type: "announce", text, source }));
  const createThreadStable = useStable((name: string, from: number | undefined, text: string) =>
    request({ type: "createThread", name, ...(from !== undefined && { from }), ...(text?.trim() && { text }) }),
  );
  const toggleStable = useStable((channel: ChannelId, seq: number, line: number) => {
    // While watching (#514) only your own graveyard's checkboxes are yours to tick.
    if (watching && channel === GRAVEYARD_CHANNEL && !readOnly) noticeFailure(requestReliably(gameTransport, { type: "toggleCheckbox", channel, seq, line }, { reuse: false }));
    else noticeFailure(request({ type: "toggleCheckbox", channel, seq, line }, { reuse: false }));
  });
  const channelCreateStable = useStable((name: string, members: PlayerId[]) => request({ type: "createChannel", name, members }));
  const channelInviteStable = useStable((channel: PrivateChannelId, player: string) => noticeFailure(request({ type: "invite", channel, player })));
  const channelRenameStable = useStable((channel: PrivateChannelId, name: string) => request({ type: "renameChannel", channel, name }));
  const channelLeaveStable = useStable((channel: PrivateChannelId) => noticeFailure(request({ type: "leaveChannel", channel })));
  const channelPostPlanStable = useStable((plan: Parameters<NonNullable<Parameters<typeof ITrackie>[0]["channels"]>["onPostPlan"] & {}>[0]) => request({ type: "postPlan", plan }));
  const channelPlanActionStable = useStable((action: Action) => tactical({ type: "action", action }));
  const channelHandlers = useMemo(
    () => ({
      onCreate: channelCreateStable,
      onInvite: channelInviteStable,
      onRename: channelRenameStable,
      onLeave: channelLeaveStable,
      onPostPlan: channelPostPlanStable,
      // Plan actions stay on the Private tab (no room-log switch or character walk-up).
      onPlanAction: channelPlanActionStable,
    }),
    [channelCreateStable, channelInviteStable, channelRenameStable, channelLeaveStable, channelPostPlanStable, channelPlanActionStable],
  );
  const sharePlanetStable = useStable((planet: string, sectors: Parameters<NonNullable<Parameters<typeof TerminalDialog>[0]["onSharePlanet"]>>[1], text: string) =>
    noticeSuccess(request({ type: "sharePlanet", planet, sectors, text }), t(($) => $.astro.sharedToast)),
  );
  const sharePlantsStable = useStable((plants: Parameters<NonNullable<Parameters<typeof TerminalDialog>[0]["onSharePlants"]>>[0], text: string) =>
    noticeSuccess(request({ type: "sharePlants", plants, text }), t(($) => $.botanyTerminal.sharedToast)),
  );
  const sharePilgredStable = useStable((percent: number, text: string) =>
    noticeSuccess(request({ type: "sharePilgred", percent, text }), t(($) => $.pilgred.sharedToast)),
  );
  const shareProjectsStable = useStable(() => noticeFailure(noticeSuccess(request({ type: "shareProjects" }), t(($) => $.projects.sharedToast))));
  const shareTradeStable = useStable((signal: string) => noticeFailure(noticeSuccess(request({ type: "shareTrade", signal }), t(($) => $.comms.merchants.sharedToast))));
  const roomListSelectStable = useStable((t: Target) => {
    select(t);
    if (observer && mobile) showPanel("inspect");
    setFocusActions((n) => n + 1);
  });
  const inspectSelfStable = useStable(() => select({ kind: "player", id: you.id }));
  const inspectSelfMobileStable = useStable(() => {
    select({ kind: "player", id: you.id });
    showPanel("inspect");
  });
  const inventorySelectStable = useStable((t: Target | null) => {
    select(t);
    if (observer && mobile && t) showPanel("inspect");
  });
  const teleportStable = useStable((room: RoomId) => kubeStable("teleport", room));
  const openInspectPanel = useCallback(() => showPanelStable("inspect"), [showPanelStable]);
  const pausedTag = useMemo(() => (botsPaused ? <BotsPausedTag pause={botsPaused} /> : null), [botsPaused]);

  // Lying in bed closes it: no terminal can be used from a bed (owner, 2026-12-02).
  const terminal =
    terminalId && you.lyingIn === undefined && view.actions.some((o) => o.action.type === "access" && o.action.equipment === terminalId)
      ? view.roomEquipment.find((e) => e.id === terminalId) ?? null
      : null;
  /** At a turret: it takes over the room view (TurretCockpit.tsx) instead of opening a window. */
  const turret = terminal?.type === "TURRET_COMMAND" && view.hunters.turrets ? terminal : null;

  // The phone's back button (#847): one level up on the panel on screen, never something that isn't showing.
  const deselect = hasSelection && (observer || !sameTarget(target, { kind: "player", id: you.id })) ? () => setSelected(null) : null;
  const overlayShown =
    focus === "inventory" ? observer || you.alive
    : focus === "map" ? !inExpeditionScreen
    : focus === "notes" ? !observer
    : focus === "trackers" ? trackable
    : focus === "ship";
  /** The scene (or the Icarus panel) shows the selection; a cockpit, a turret, being lost and death don't. */
  const selectionShown = observer || (you.alive && !inCockpit && !turret && !isLost && !inSpace);
  const reportBackStep = useBackButton(mobile && !comatose ? panel : null, {
    room: endShown ? null : overlayShown ? closeFocused : selectionShown ? deselect : null,
    inspect: deselect,
  }, mobile);

  return (
    <GameTransportProvider value={gameTransport}>
    <ServerClockContext.Provider value={clock}>
    <ReplayHudProvider value={replayHud ?? null}>
    <BackdropContext value={mobile ? null : backdrop}>
    <MentionsProvider view={view} observer={observer}>
    <main className="game" ref={mainRef}>
      {!mobile && <SpaceBackdrop ref={setBackdrop} ftl={view.launched !== null} />}
      <Announcer />
      {!observer && !comatose && <WakeUpAnnouncement waking={waking} text={t(($) => $.wake.ready, { day: view.day, cycle: view.cycleOfDay, room: names.room(you.room) })} />}
      {!observer && !comatose && (
        <TerminalDialog
          terminal={turret ? null : terminal}
          view={view}
          onAction={actStable}
          onClose={closeTerminal}
          selected={target}
          onSelect={selectStable}
          onSharePlanet={sharePlanetStable}
          onSharePlants={sharePlantsStable}
          onSharePilgred={sharePilgredStable}
          onShareProjects={shareProjectsStable}
          onShareTrade={shareTradeStable}
        />
      )}
      {!observer && <LaunchDialog action={pendingLaunch} view={view} onSend={performStable} onCancel={cancelLaunch} />}
      {!observer && pendingDismantle && <DismantleDialog action={pendingDismantle} view={view} onSend={performStable} onCancel={cancelDismantle} />}
      {!observer && <LandingWarningDialog warning={landingGate.held?.warning ?? null} onAnswer={landingGate.answer} />}
      {!observer && !readOnly && !comatose && view.phase === "playing" && <Acknowledgements view={view} />}
      <TopBar
        view={view}
        observer={observer}
        strip={mobile}
        canReady={legalIn(view).some((a) => a.type === "ready")}
        nextCycleAt={nextCycleAt}
        botsPaused={botsPaused}
        onReady={readyStable}
        onLeave={onLeave}
        onResults={endClosable ? openResults : undefined}
        cheatsAllowed={canKube}
        onCheat={cheatStable}
        onRoleCheat={roleCheatStable}
        onCheatRoom={Object.hasOwn(view.rooms, CHEAT_ROOM) && view.you.room !== CHEAT_ROOM ? cheatRoomStable : undefined}
        onLeaveShip={readOnly ? undefined : leaveShipStable}
        onOpenPostGame={canOpenPostGame ? openPostGameStable : undefined}
        onClearQueue={readOnly || watching ? undefined : clearQueueStable}
        onWatch={readOnly ? undefined : watchStable}
      />

      {comatose ? (
        <div className="coma-screen">
          <ComaNotice view={view} />
        </div>
      ) : (
        <ThreePanel
          panel={panel}
          storageKey={PANEL_WIDTHS_KEY}
          left={
          observer && !hasSelection ? (
            <RoomOccupants view={view} onSelect={select} />
          ) : (
            <InspectPanel
              view={onCamera ? seen : view}
              observer={observer || onCamera}
              layout={layout}
              target={target}
              onAction={actStable}
              onDeselect={hasSelection ? deselectStable : undefined}
              onKube={kube}
              onSpawnBot={spawnBot}
              onRenameItem={watching || onCamera ? undefined : renameItemStable}
              onAnnounce={readOnly || watching ? undefined : announceStable}
              onSelect={selectStable}
            />
          )
          }
          right={
        <OpenTrackerContext.Provider value={trackable ? openTracker : null}>
        <ITrackie
          view={view}
          observer={observer}
          roomLogRequest={roomLogRequest}
          planetRequest={planetRequest}
          onBackStep={reportBackStep}
          quiet={readOnly}
          onChat={chatStable}
          onCreateThread={createThreadStable}
          onToggle={toggleStable}
          channels={readOnly || watching ? undefined : channelHandlers}
        />
        </OpenTrackerContext.Provider>
          }
        >
          <div className="room-view">
            {!observer && !you.alive ? (
              <DeathNotice view={view} watchId={readOnly || postGame === null ? undefined : replayId} />
            ) : !observer && view.patrolShip && inCockpit ? (
              <PatrolCockpit view={view} ship={view.patrolShip} layout={layout} onAction={act} />
            ) : !observer && turret ? (
              <TurretCockpit terminal={turret} view={view} layout={layout} onAction={act} onLeave={() => setTerminalId(null)} />
            ) : isLost ? (
              <LostPanel view={view} />
            ) : inSpace ? (
              <SpacePanel view={view} />
            ) : inIcarus ? (
              <IcarusPanel
                view={view}
                expedition={view.expedition?.report !== undefined ? view.expedition : null}
                selected={target}
                onSelect={select}
                onAction={act}
                planet={orbitImage(view.navigation.orbitPicture)}
                leave={leaveIcarus}
              />
            ) : layout ? (
              <RoomView
                layout={layout}
                titleId={roomTitleId}
                snap={snapWalks || cameraSwitched}
                room={{
                  id: seenRoom,
                  occupants: allPeople(view, selfless)
                    .filter((p) => p.alive && p.room === seenRoom)
                    .sort((a, b) => a.id.localeCompare(b.id))
                    .map(occupant),
                  nearby,
                  corpses,
                  drones,
                  hostiles,
                  equipment: seen.roomEquipment,
                  onFire: seen.roomOnFire,
                  gas,
                  defaced: seen.roomDefaced,
                  brokenDoors,
                  doorMoves,
                  bubbles,
                  flashes,
                }}
                ship={{
                  reportedBroken,
                  burningRooms,
                  pilgredRepaired: view.pilgredRepaired,
                  humanTankFull: view.humanTankFull,
                  projects: view.projects,
                  research: view.research,
                  pace: shipPace(view.navigation, view.launched !== null),
                  planet: view.launched ? null : orbitImage(view.navigation.orbitPicture),
                  turn: view.navigation.lastTurn,
                }}
                you={{
                  reachable: seenReachable,
                  actingOn: selfless ? null : actingOn,
                  sentCount: selfless ? 0 : sentCount,
                  atTerminal: !selfless && terminalId !== null,
                  teleport: !observer && you.cheats.includes("instantActions"),
                  refusedWalk,
                }}
                camera={{ zoom, pan, fogDepth }}
                selection={{ target: selectedOrNull, door: selectedDoor, inventoryOpen: focus === "inventory" }}
                on={{
                  // A replay counts a door's two taps in tapDoor instead, so the dblclick after them doesn't switch twice.
                  move: onWatchRoom || camera ? ignoreMove : move,
                  walk: selfless || readOnly || watching ? undefined : (cell, sitting, behind, facing, crowded) => view.config.sharedSpots && post({ type: "walk", x: cell.x, y: cell.y, sitting, ...(behind && { behind }), ...(facing && { facing }), ...(crowded && { crowded }) }),
                  sitAtTurret,
                  select: toggleSelect,
                  clear: () => select(null),
                  doorTap: tapDoor,
                  openInventory: () => openChange.inventory(true),
                  zoomStep: (dir) => setZoom((z) => stepZoom(z, dir) ?? z),
                  pan: setPan,
                }}
              />
            ) : (
              <section className="iso-room loading">{t(($) => $.common.loadingShip)}</section>
            )}
            {(observer || you.alive) && (
              <RoomList
                view={seen}
                observer={selfless}
                layout={layout}
                reachable={seenReachable}
                onSelect={roomListSelectStable}
                onMove={moveStable}
                quiet={readOnly}
              />
            )}
            {mobile && <ShipOverlay view={view} observer={observer} open={focus === "ship"} onOpenChange={openChange.ship} />}
            {/* Not in the Icarus or while lost (owner, 2026-11-20, 2026-11-21): its panel takes the whole room view. */}
            {!observer && !mobile && you.alive && !inExpeditionScreen && <SelfHud view={view} onInspect={inspectSelfStable} />}
            {/* Phones: your ID card over the room view's top-left corner (not in the Icarus or while lost, whose panel takes the whole room view). */}
            {!observer && mobile && you.alive && !inExpeditionScreen && (
              <div className="room-top-left">
                <PlayerSummary
                  view={view}
                  tags={pausedTag}
                  onInspect={inspectSelfMobileStable}
                />
              </div>
            )}
            {/* A terminal's window draws the card itself, over it (TerminalDialog). */}
            {!observer && you.alive && !readOnly && !watching && (!terminal || turret) && <TipCard view={view} />}
            {/* Before the overlays, so an open one's panel draws over it (#727). */}
            {inRoom && <ZoomControls zoom={zoom} onZoom={setZoom} onRecenter={pan ? recenterStable : undefined} />}
            {(observer || you.alive) && (
              <InventoryOverlay
                view={seen}
                observer={selfless}
                selected={selectedOrNull}
                onAction={actStable}
                onSelect={inventorySelectStable}
                open={focus === "inventory"}
                onOpenChange={openChange.inventory}
              />
            )}
            {/* Dead or alive (#503); nothing in a replay, which has no notes store. */}
            {!observer && <NotesOverlay open={focus === "notes"} onOpenChange={openChange.notes} holdEscape={holdEscape} />}
            {/* Exactly while global chat is readable, the dead and replays included (#673). */}
            <TrackersOverlay view={view} open={focus === "trackers" && trackable} onOpenChange={openChange.trackers} tab={trackerTab} onTab={pickTrackerTab} planet={trackerPlanet} onOpenPlanet={openPlanetThread} />
            {/* Bottom-left: one card (amber, red on fire, Mush pink on a spore trap or Fairy Ring, else human-skill blue while Terrence's
                wheelchair move is free: only the wheelchair zeroes mpPerMove) holding your room's name with the minimap under it.
                Not in the Icarus or while lost (owner, 2026-11-20, 2026-11-21): its panel takes the whole room view. */}
            {!inExpeditionScreen && (
              <div className={`room-corner${inRoom && seen.roomOnFire ? " alert" : inRoom && (seen.roomTrapped || seen.roomFairyRing) ? " trapped" : inRoom && !selfless && you.alive && view.movement.mpPerMove === 0 ? " helped" : ""}`}>
                {inRoom && (
                  <div className="room-title">
                    <div className="room-icons" role="status">
                      {camera && (
                        <Hint label={t(($) => $.cameraWatch.through)}>
                          <img src={CAMERA_ICON} alt={t(($) => $.cameraWatch.through)} />
                        </Hint>
                      )}
                      {seen.roomOnFire && (
                        <Hint label={t(($) => $.roomList.onFire)}>
                          <img src={FIRE_ICON} alt={t(($) => $.roomList.onFire)} />
                        </Hint>
                      )}
                      {seen.roomTrapped && (
                        <Hint label={t(($) => $.roomList.trapped)}>
                          <img src={skillIcon("trapper")} alt={t(($) => $.roomList.trapped)} />
                        </Hint>
                      )}
                      {seen.roomFairyRing && (
                        <Hint label={t(($) => $.roomList.fairyRing)}>
                          <img src={skillIcon("mycellium_spirit")} alt={t(($) => $.roomList.fairyRing)} />
                        </Hint>
                      )}
                      {!selfless && you.alive && view.movement.mpPerMove === 0 && (
                        <Hint label={t(($) => $.roomList.freeMove)}>
                          <img src={skillIcon("disabled")} alt={t(($) => $.roomList.freeMove)} />
                        </Hint>
                      )}
                      {seen.roomCeasefire !== null && (
                        <Hint label={t(($) => $.roomList.ceasefire, { count: seen.roomCeasefire })}>
                          <img src={skillIcon("diplomacy")} alt={t(($) => $.roomList.ceasefire, { count: seen.roomCeasefire })} />
                        </Hint>
                      )}
                    </div>
                    <h2 id={roomTitleId}>{names.room(seenRoom)}</h2>
                  </div>
                )}
                <Minimap
                  here={you.room}
                  youId={observer ? undefined : you.id}
                  people={allPeople(view, observer)}
                  unidentified={view.unidentified}
                  invalidMarkers={view.invalidMarkers}
                  reachable={reachable}
                  burningRooms={view.burningRooms}
                  brokenDoors={mapBrokenDoors}
                  brokenEquipment={brokenEquipment}
                  open={focus === "map"}
                  onOpenChange={openChange.map}
                  hoverable={focus === "none" || focus === "map"}
                  onTeleport={!observer && kube && you.cheats.includes("infiniteMp") ? teleportStable : undefined}
                  onWatchRoom={onWatchRoom}
                />
              </div>
            )}
            {/* Phones: over the bottom of the room view; the corners' overlays sit above it (--peek-clear, responsive.css).
                Hidden in the Icarus, while lost, and in a patrol ship's cockpit (it would cover the land button). */}
            {endShown ? (
              // Over the room view, which stays mounted underneath (the scene keeps its state).
              <EndScreen
                view={view}
                postGame={postGame}
                draftKey={postGameDraftKey}
                onClose={view.phase !== "ended" ? () => setPostGameOpen(false) : endClosable ? () => setEndClosed(true) : undefined}
                onSubmitPostGame={readOnly ? undefined : (commentary, upvotes) => requestReliably(gameTransport, { type: "postGame", commentary, upvotes })}
                replayId={replayId}
                onLeave={readOnly ? undefined : onLeave}
              />
            ) : canOpenPostGame ? (
              <div className="leave-ship-row">
                <button type="button" className="big" onClick={openPostGame}>
                  {t(($) => $.settings.leaveShip.button)}
                </button>
              </div>
            ) : !observer && mobile && panel === "room" && you.alive && !inExpeditionScreen && !inCockpit && !turret && (
              <PeekBar
                view={onCamera ? seen : view}
                target={target}
                reachable={seenReachable}
                onAction={actStable}
                onMove={moveStable}
                onMore={openInspectPanel}
                onKube={kube}
                onSpawnBot={spawnBot}
                onRenameItem={watching || onCamera ? undefined : renameItemStable}
                onAnnounce={readOnly || watching ? undefined : announceStable}
              />
            )}
          </div>
        </ThreePanel>
      )}

      {mobile && !comatose && <BottomNav panel={panel} onChange={showPanelStable} view={view} />}
      {transport && <div className="game-transport">{transport}</div>}
    </main>
    </MentionsProvider>
    </BackdropContext>
    </ReplayHudProvider>
    </ServerClockContext.Provider>
    </GameTransportProvider>
  );
}
