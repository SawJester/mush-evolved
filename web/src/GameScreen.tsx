// The live game: owns the seat's socket, keeps the newest view and the server's extras from it, and sends the
// view-only GameView's intents back. Everything on screen is GameView's.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { STANDING_CLOSE, TOO_MANY_SOCKETS_CLOSE, type BotPause, type GameClientMessage, type GameServerMessage, type PlayerView, type PostGameView } from "@mush2/shared";
import i18n from "i18next";
import { GameView } from "./GameView.tsx";
import type { ServerClock } from "./hud/serverClock.ts";
import { RenderWatch } from "./RenderWatch.tsx";
import { CLIENT_BUILD, createBuildGate } from "./buildCheck.ts";
import { reloadOnce } from "./CrashBoundary.tsx";
import { createLiveViewClient } from "./liveViewClient.ts";
import { gameSocket, type SeatTicket } from "./net.ts";
import { addAckListener, createGameTransport, type GameTransport, type OwnedGameTransport } from "./gameTransport.ts";
import { GameTransportProvider } from "./gameTransportContext.tsx";
import { showError } from "./Toasts.tsx";
import { refusalText } from "./reliableSubmit.ts";
import { ReconnectingPill } from "./ReconnectingPill.tsx";
import { ConnectingPanel } from "./SystemPanel.tsx";
import { ChatPagesProvider, useChatPageCache } from "./chatPages.tsx";
import { ChatSearchProvider, useChatSearchClient } from "./chatSearchClient.tsx";
import { ChatExportProvider, useChatExportClient } from "./chatExportClient.tsx";
import { ChatReadProvider, chatReadKey, createChatReadStore } from "./chatRead.ts";
import { createNotesStore, NotesProvider } from "./notes.ts";
import { ChatOutboxContext, createChatOutbox } from "./chatOutbox.ts";
import { LogReadProvider, createLogReadStore, logReadKey } from "./logRead.ts";
import { clearPostGameDraft, postGameDraftKey } from "./postGameDrafts.ts";
import { ReportProvider } from "./hud/ReportDialog.tsx";
import { LiveDisqualifyGame } from "./staff/DisqualifyGame.tsx";

/** How slow-render warnings name this screen (dev console only). */
const WATCH_ID = "GameView"; // i18n-ignore: dev console only

export default function GameScreen({ ticket, onLeave, waking = false }: { ticket: SeatTicket; onLeave: () => void; waking?: boolean }) {
  const [view, setView] = useState<PlayerView | null>(null);
  const [cheatsAllowed, setCheatsAllowed] = useState(false);
  const [botSpawning, setBotSpawning] = useState(false);
  /** Server clock minus ours, from each view message, so action bars (server ms) drain at the right moment. */
  const [clock, setClock] = useState<ServerClock>({ offset: 0 });
  const [nextCycleAt, setNextCycleAt] = useState<number | null>(null);
  const [botsPaused, setBotsPaused] = useState<BotPause | null>(null);
  /** Post-game standing (#630): multiplayer only, sent once dead or ended; null otherwise. */
  const [postGame, setPostGame] = useState<PostGameView | null>(null);
  /** The last walk the server refused because someone holds the cell (#799), `n` new each time. */
  const [refusedWalk, setRefusedWalk] = useState<{ x: number; y: number; n: number } | null>(null);
  const draftKey = useMemo(() => postGameDraftKey(ticket.roomId, ticket.token), [ticket]);
  const transportRef = useRef<OwnedGameTransport | null>(null);
  /** Who watches the connection (`useConnected`): kept here, since the socket under them changes with the seat. */
  const connListeners = useRef(new Set<() => void>());
  /** Who waits for an ack (a form's submission, #589), by `reqId`. */
  const ackListeners = useRef(new Map<string, Set<(error: string | undefined) => void>>());
  // Stable, so the page cache's `request` (and everything that depends on it) doesn't change every render. Returns
  // whether the message went out: nothing is queued while the socket is down (#608).
  const send = useCallback((msg: GameClientMessage) => transportRef.current?.send(msg) ?? false, []);
  const chatPages = useChatPageCache(send);
  const handleChatPages = chatPages.handle;
  const chatPagesOpened = chatPages.opened;
  const chatPagesClosed = chatPages.closed;
  const chatPagesReset = chatPages.reset;
  /** Whose eyes the views are through (#514): your own body, or the teammate you watch. A change drops fetched pages. */
  const readerRef = useRef<string | null>(null);
  // The iTrackie's Search tab (#618): its latest query and answer.
  const chatSearch = useChatSearchClient(send);
  const handleChatSearch = chatSearch.handle;
  // A channel's whole transcript for printing (#701).
  const chatExport = useChatExportClient(send);
  const handleChatExport = chatExport.handle;
  const chatExportDisconnected = chatExport.disconnected;
  // How far this seat has read each channel (#400): one store per seat ticket.
  const chatRead = useMemo(() => createChatReadStore({ key: chatReadKey(ticket.roomId, ticket.token), send }), [ticket, send]);
  // How far this seat has read the room log (#513): one store per seat ticket.
  const logRead = useMemo(() => createLogReadStore({ key: logReadKey(ticket.roomId, ticket.token), send }), [ticket, send]);
  // Flush room log read counts before any action or cheat so the server receives them before a room change (move,
  // patrol takeoff/landing, expedition launch, accommodate, move cheats). No-op when nothing is pending.
  const flushBefore = useCallback(
    (msg: GameClientMessage) => {
      if (msg.type === "action" || msg.type === "kube" || msg.type === "cheat" || msg.type === "cheatRoom") logRead.flush();
    },
    [logRead],
  );
  const sendFromView = useCallback(
    (msg: GameClientMessage) => {
      flushBefore(msg);
      return send(msg);
    },
    [send, flushBefore],
  );
  // What components reach through context (gameTransportContext.tsx): stable per seat, over whichever socket is
  // current, and flushing as `sendFromView` does, so an action sent through it never loses the flush.
  const transport = useMemo<GameTransport>(
    () => ({
      send: sendFromView,
      request(msg, reqId) {
        flushBefore(msg);
        return transportRef.current?.request(msg, reqId) ?? false;
      },
      isOpen: () => transportRef.current?.isOpen() ?? false,
      subscribe(fn) {
        connListeners.current.add(fn);
        return () => connListeners.current.delete(fn);
      },
      // Kept here, not on the socket's transport, so a form waiting across a reconnect still hears its ack.
      onAck: (reqId, fn) => addAckListener(ackListeners.current, reqId, fn),
    }),
    [sendFromView, flushBefore],
  );
  // Chat from Send until acked (#588): one outbox per seat ticket, told when the socket opens or closes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ticket` is a trigger: a new seat starts a new outbox.
  const outbox = useMemo(() => createChatOutbox(transport), [ticket, transport]);
  useEffect(() => {
    const unsubscribe = transport.subscribe(outbox.connectionChanged);
    return () => {
      unsubscribe();
      outbox.dispose();
    };
  }, [transport, outbox]);
  // Acked chat leaves the outbox only once the view that shows it is committed, and before the browser paints, so a sent
  // message never vanishes for a frame between its ack and its view (chatOutbox.ts).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `view` is a trigger: each new view may show acked messages.
  useLayoutEffect(() => outbox.viewArrived(), [view, outbox]);
  // This seat's private notes (#503): one store per seat ticket, saving with acked requests (#591).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `ticket` is a trigger: a new seat starts a new store.
  const notes = useMemo(() => createNotesStore((msg, reqId) => transportRef.current?.request(msg, reqId) ?? false), [ticket]);

  useEffect(() => {
    setPostGame(null);
    readerRef.current = null;
    const socket = gameSocket(ticket.roomId, ticket.token);
    // The only caller of `socket.reconnect()`: probes a quiet socket and reconnects a dead one (gameTransport.ts).
    const live = createGameTransport(socket);
    transportRef.current = live;
    const connectionChanged = () => {
      for (const fn of [...connListeners.current]) fn();
    };
    live.subscribe(connectionChanged);
    const buildGate = createBuildGate(CLIENT_BUILD, live.reconnect, () => reloadOnce("the server's build never matched"));
    const liveViews = createLiveViewClient(live.send, live.reconnect, (nextView, meta) => {
      setView(nextView);
      const reader = `${nextView.spectating ? "watch" : "seat"}:${nextView.you.id}`;
      if (readerRef.current !== null && readerRef.current !== reader) chatPagesReset();
      readerRef.current = reader;
      // While watching (#514) the room log is the teammate's: it marks nothing read for this seat.
      if (!nextView.spectating) logRead.onView(nextView);
      setCheatsAllowed(meta.cheatsAllowed);
      setBotSpawning(meta.botSpawning);
      setClock((prev) => {
        const offset = meta.now - Date.now();
        return "offset" in prev && Math.abs(prev.offset - offset) < 50 ? prev : { offset };
      });
      setNextCycleAt(meta.nextCycleAt);
      setBotsPaused(meta.botsPaused);
    });
    socket.addEventListener("message", (e: MessageEvent<string>) => {
      const msg = JSON.parse(e.data) as GameServerMessage;
      if (msg.type === "build") {
        buildGate.onBuild(msg.version);
      } else if (msg.type === "view" || msg.type === "viewDiff") {
        if (!buildGate.acceptView()) return;
        liveViews.onMessage(msg);
      } else if (msg.type === "ack") {
        // Chat's acks go to the outbox, which shows a refusal on its message (#588); a note's to the notes store (#591);
        // a form's to its submission (#589).
        if (!outbox.ack(msg.id, msg.error) && !notes.ack(msg.id, msg.error)) for (const fn of [...(ackListeners.current.get(msg.id) ?? [])]) fn(msg.error);
      } else if (msg.type === "chatRead") {
        chatRead.fromServer(msg.read);
      } else if (msg.type === "logUnread") {
        logRead.fromServer(msg.read);
      } else if (msg.type === "notes") {
        notes.fromServer(msg.notes);
      } else if (msg.type === "postGame") {
        setPostGame({ entries: msg.entries, mine: msg.mine });
      } else if (handleChatPages(msg)) {
        // A fetched page, or ticks on one (chatPages.tsx).
      } else if (handleChatSearch(msg)) {
        // A search's answer (chatSearchClient.tsx); a refusal falls through to the toast.
      } else if (handleChatExport(msg)) {
        // An export's transcript or refusal (chatExportClient.tsx), shown in the export view.
      } else if (msg.type === "walkRefused") {
        setRefusedWalk((r) => ({ x: msg.x, y: msg.y, n: (r?.n ?? 0) + 1 }));
      } else if (msg.type === "error") showError(refusalText(msg.message));
    });
    // 4001 = invalid seat token (e.g. the local server was restarted). 4002 = the ship can't be loaded by this build
    // (#384), and STANDING_CLOSE = the account's standing blocks resuming (#659); the lobby's Resume then says so.
    socket.addEventListener("close", (e: CloseEvent) => {
      liveViews.onClose();
      notes.disconnected();
      chatPagesClosed();
      chatExportDisconnected();
      if (e.code === 4001) clearPostGameDraft(draftKey);
      if (e.code === 4001 || e.code === 4002 || e.code === STANDING_CLOSE) onLeave();
      // Too many sockets from this address (#626): the transport keeps retrying, with backoff, until one closes.
      else if (e.code === TOO_MANY_SOCKETS_CLOSE) showError(i18n.t(($) => $.errors.too_many_connections));
    });
    // Counts read go to the server at most every few seconds; send what's pending when the socket (re)opens and before
    // the page is hidden or closed, so little reading is lost.
    const flush = () => {
      chatRead.flush();
      logRead.flush();
      notes.flush();
    };
    // A dropped connection the tab never heard of (a phone locked, a network change) is the transport's: it probes on
    // becoming visible and on "online", and the server sends the current view on every reconnect.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onOpen = () => {
      buildGate.onOpen();
      flush();
      // Pages still wanted whose request went nowhere, or died with the old socket (#609).
      chatPagesOpened();
    };
    socket.addEventListener("open", onOpen);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      buildGate.dispose();
      liveViews.dispose();
      chatRead.dispose();
      logRead.dispose();
      notes.dispose();
      live.dispose();
      if (transportRef.current === live) transportRef.current = null;
      socket.close();
      connectionChanged();
    };
  }, [ticket, draftKey, onLeave, handleChatPages, chatPagesOpened, chatPagesClosed, chatPagesReset, handleChatSearch, handleChatExport, chatExportDisconnected, chatRead, logRead, notes, outbox]);

  // Reports are always made as your own body, also while watching a teammate (#514).
  const ownBodyId = view?.spectating?.viewer ?? view?.you.id;
  const resolveReportTarget = useCallback(
    (target: string, targetBy: "body" | "seat") => (target === ownBodyId ? null : { target, targetBy }),
    [ownBodyId],
  );

  // Bots' texts can't be reported, and single player has nobody else. A watched teammate's log isn't yours to report.
  const hasOtherPlayers = view?.players.some((p) => p.id !== ownBodyId && !p.isBot) ?? false;
  const canReportTexts = view?.phase === "playing" && !view.spectating && hasOtherPlayers;

  if (!view) return <ConnectingPanel />;
  return (
    <GameTransportProvider value={transport}>
    <ChatOutboxContext.Provider value={outbox}>
    <ChatPagesProvider value={chatPages.value}>
    <ChatSearchProvider value={chatSearch.value}>
    <ChatExportProvider value={chatExport.value}>
    <ChatReadProvider value={chatRead}>
    <LogReadProvider value={view.spectating ? null : logRead}>
    <NotesProvider value={notes}>
    <ReportProvider roomId={ticket.roomId} resolvePlayerTarget={resolveReportTarget} allowTexts={canReportTexts}>
    <RenderWatch id={WATCH_ID}>
    <GameView
      view={view}
      send={sendFromView}
      refusedWalk={refusedWalk}
      onLeave={onLeave}
      waking={waking}
      cheatsAllowed={cheatsAllowed}
      botSpawning={botSpawning}
      clock={clock}
      nextCycleAt={nextCycleAt}
      botsPaused={botsPaused}
      postGame={postGame}
      postGameDraftKey={draftKey}
      replayId={ticket.roomId}
      endStaffAction={<LiveDisqualifyGame roomId={ticket.roomId} />}
    />
    </RenderWatch>
    </ReportProvider>
    <ReconnectingPill />
    </NotesProvider>
    </LogReadProvider>
    </ChatReadProvider>
    </ChatExportProvider>
    </ChatSearchProvider>
    </ChatPagesProvider>
    </ChatOutboxContext.Provider>
    </GameTransportProvider>
  );
}
