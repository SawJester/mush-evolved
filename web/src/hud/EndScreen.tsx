// The post-game page (#632, #633, #749): one full-width row per seat (`PostGameRow`), its portrait beside (phones: above)
// what the view reveals about it.
//
// Two states:
// - Early (multiplayer, dead while the game is still running): characters and commentary only, plus the faction of a seat
//   the viewer's own view already marks Mush (no upvote counts while playing — owner, 2026-12-06 — and no names, other
//   roles, glory, causes of death, verdict or ending art), plus a "still running" notice.
//   Opened from the room view's Leave ship row or Settings' Leave ship button; its × goes back to the death view.
// - Ended: verdict and ending art (at the top of the Overview tab), one tab per tracker, replay link (live only), and rows with name, role, glory, skills (with the Mush toggle on a
//   Mush seat, #750), every title held during the game (#751), cause of death, commentary and upvote counts when present. Single player
//   and replays omit commentary, upvotes and the submit form.
//
// In multiplayer, a player allowed to submit (dead, or game ended, and `postGame.mine === null`) can write a commentary
// (up to 500 characters), toggle up to 4 upvotes on other players, and submit + leave the ship in one step (confirming
// first if upvotes remain unused). Drafts persist in localStorage until submitted.
//
// Not a modal (#748): `GameView` draws it over the room view, in that panel's place. A live multiplayer game's ended page
// has no ×, since the room view is no use once the ship is concluded; single player and replays keep it.

import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import {
  MAX_POST_GAME_COMMENTARY_LENGTH,
  MAX_POST_GAME_UPVOTES,
  type CharacterId,
  type CrewReveal,
  type CrewTitle,
  type CrewTitleSpan,
  type Ending,
  type FinishedGameEnd,
  type PlayerId,
  type PlayerView,
  type PostGameEntry,
  type PostGameView,
  type Role,
} from "@mush2/shared";
import type { TFunction } from "i18next";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { characterImage, DEAD_ICON, ENDING_ART, SHIP_RESOURCE_ICONS, STAR_ICON, TITLE_ICONS, TRIUMPH_ICONS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { playerName } from "../i18n/playerName.ts";
import { clearPostGameDraft, EMPTY_POST_GAME_DRAFT, loadPostGameDraft, savePostGameDraft, type PostGameDraft } from "../postGameDrafts.ts";
import { failureText, useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { CharacterFigure } from "./CharacterFigure.tsx";
import { ConfirmPanel } from "./ConfirmPanel.tsx";
import { EndStats } from "./EndStats.tsx";
import { FEATURE_ICONS } from "./FeatureRow.tsx";
import { HumansGraph } from "./HumansGraph.tsx";
import { Hint } from "./IconButton.tsx";
import { useReportActions } from "./ReportDialog.tsx";
import { SkillSlots } from "./SkillSlots.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { TerminalTabList } from "./TerminalTabList.tsx";
import { FinalTrackerBody, hasTrackers, TrackerBody } from "./TrackersOverlay.tsx";
import { TRACKED_FEATURES, type TrackedFeature } from "./trackers.ts";
import { verdictKey } from "./verdict.ts";
import "./dialogs.css";
import "./endScreen.css";

export function EndScreen({
  view,
  postGame = null,
  draftKey,
  onClose,
  onSubmitPostGame,
  replayId,
  onLeave,
  staffAction,
}: {
  view: PlayerView;
  /** Multiplayer post-game standing (#630); null in single player, replays, or while alive. */
  postGame?: PostGameView | null | undefined;
  /** LocalStorage key for this seat's draft (#633); absent in replays and the design kit. */
  draftKey?: string | undefined;
  /** The header's ×, back to the room view (or the death view); absent where the page can't be closed (#748). */
  onClose?: (() => void) | undefined;
  /** Sends the final `postGame` submission reliably (#633); absent in read-only views (replays). */
  onSubmitPostGame?: ((commentary: string, upvotes: PlayerId[]) => Submitted) | undefined;
  /** The game's room, for the "Watch the replay" link; the replay page passes none. */
  replayId?: string | undefined;
  /** Returns to the lobby when a live game is retired by staff (#353); absent in replays. */
  onLeave?: (() => void) | undefined;
  /** "Disqualify this game" (#663), shown once a live multiplayer game has ended; it renders nothing for non-staff. */
  staffAction?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const reportActions = useReportActions();
  const { winner, ending, crew } = view;
  const retired = view.phase === "ended" && ending === "retired";
  const ended = view.phase === "ended" && !retired && winner !== null && ending !== null && crew !== null;
  const early = !ended && !retired && postGame !== null;

  const [lastDraftKey, setLastDraftKey] = useState(draftKey);
  const [draft, setDraft] = useState<PostGameDraft>(() => loadPostGameDraft(draftKey));
  if (draftKey !== lastDraftKey) {
    setLastDraftKey(draftKey);
    setDraft(loadPostGameDraft(draftKey));
  }

  const [tab, setTab] = useState<EndTab>("overview");
  const submit = useSubmitState();
  const [confirming, setConfirming] = useState(false);

  const fmt = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);
  const headingId = useId();
  // The page takes the room view's place: move focus to its heading so a screen reader starts there.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  if (!ended && !retired && !early) return null;

  const entryById = new Map<PlayerId, PostGameEntry>();
  if (postGame) {
    for (const entry of postGame.entries) entryById.set(entry.id, entry);
  }

  const canSubmit = postGame !== null && postGame.mine === null && onSubmitPostGame !== undefined;
  const eligibleIds = new Set<PlayerId>();
  if (canSubmit && postGame) {
    for (const entry of postGame.entries) {
      if (entry.id !== view.you.id) eligibleIds.add(entry.id);
    }
  }
  const activeUpvotes = draft.upvotes.filter((id) => eligibleIds.has(id)).slice(0, MAX_POST_GAME_UPVOTES);
  const activeUpvoteSet = new Set(activeUpvotes);
  const maxUpvotes = Math.min(MAX_POST_GAME_UPVOTES, eligibleIds.size);
  const upvotesLeft = Math.max(0, maxUpvotes - activeUpvotes.length);

  const updateDraft = (next: PostGameDraft) => {
    setDraft(next);
    savePostGameDraft(draftKey, next);
    if (submit.failure) submit.clear();
  };

  const setCommentary = (commentary: string) => {
    updateDraft({ commentary: commentary.slice(0, MAX_POST_GAME_COMMENTARY_LENGTH), upvotes: activeUpvotes });
  };

  const toggleUpvote = (id: PlayerId) => {
    if (!eligibleIds.has(id)) return;
    if (activeUpvoteSet.has(id)) {
      updateDraft({ commentary: draft.commentary, upvotes: activeUpvotes.filter((u) => u !== id) });
    } else if (activeUpvotes.length < MAX_POST_GAME_UPVOTES) {
      updateDraft({ commentary: draft.commentary, upvotes: [...activeUpvotes, id] });
    }
  };

  const doSubmit = () => {
    if (!onSubmitPostGame) return;
    setConfirming(false);
    submit.run(onSubmitPostGame(draft.commentary, activeUpvotes), () => {
      clearPostGameDraft(draftKey);
      setDraft(EMPTY_POST_GAME_DRAFT);
    });
  };

  const handleLeaveClick = () => {
    if (upvotesLeft > 0) setConfirming(true);
    else doSubmit();
  };

  // One tab per tracker, each labelled by its feature's icon as in the room view's tracker panel.
  // Once ended (`finalTrackers`), every seat gets the tracker tabs, even without global chat.
  const tabs: EndTab[] = ["overview", ...(ended ? (["stats"] as const) : []), ...(hasTrackers(view) || view.finalTrackers !== null ? TRACKED_FEATURES : [])];
  const shownTab = tabs.includes(tab) ? tab : "overview";
  const heading = retired ? t(($) => $.gameOver.retired) : ended ? t(($) => $.gameOver[verdictKey(ending, winner)]) : t(($) => $.postGame.title);
  const title = (
    <h2 id={headingId} ref={headingRef} tabIndex={-1} className={ended ? `end-title ${winner}` : "end-title"}>
      {heading}
    </h2>
  );
  const close = onClose && <button type="button" className="dialog-header-close" aria-label={t(($) => $.terminal.close)} onClick={onClose} />;

  const overview = (
    <>
      {/* Once ended, the verdict and the ending art open the Overview tab rather than sit over the tabs. */}
      {ended && ending !== "retired" && <EndOutcome heading={title} ending={ending} />}
      {/* Null in a game from before the count was kept (#912). */}
      {ended && view.humansLeft && <HumansGraph humansLeft={view.humansLeft} endCycle={view.cycle} cyclesPerDay={view.config.cyclesPerDay} replayId={replayId} />}
      {early && <p className="end-still-running">{t(($) => $.postGame.stillRunning)}</p>}
      <ul className="end-crew" aria-label={t(($) => $.gameOver.crew)}>
        {(ended ? byGlory(crew) : postGame!.entries).map((seat) => {
          const member = ended ? (seat as CrewReveal) : undefined;
          const entry = entryById.get(seat.id);
          const you = seat.id === view.you.id;
          const canUpvote = canSubmit && entry !== undefined && !you;
          // The upvote spot (#749): the toggle while the viewer may still upvote; once they have submitted (or can't
          // submit), every seat's total after the end, and before it the viewer's own choice, read-only.
          let upvote: UpvoteSpot | null = null;
          if (canUpvote) upvote = { kind: "toggle", upvoted: activeUpvoteSet.has(seat.id) };
          else if (ended && entry && entry.upvotesReceived !== null) upvote = { kind: "total", count: entry.upvotesReceived };
          else if (postGame?.mine && entry && !you) upvote = { kind: "mine", upvoted: postGame.mine.upvotes.includes(seat.id) };
          // The faction before the end only where this viewer's view already says Mush: their own Mush seat, or a seat
          // `OtherPlayerView.mush` marks (Mush teammates for a Mush viewer, dead Mush for everyone).
          const mushSeen = you ? view.you.role === "mush" : view.players.some((p) => p.id === seat.id && p.mush);
          const faction = member ? member.role : mushSeen ? "mush" : null;
          return (
            <PostGameRow
              key={seat.id}
              character={seat.character}
              you={you}
              member={member}
              faction={faction}
              skillSlots={
                // Read-only (`isYou` false): nothing is picked from here, and empty slots stay hidden.
                member && <SkillSlots view={view} skills={member.skills} bookSkill={member.bookSkill} mushSkills={member.mushSkills} isYou={false} onAction={() => {}} />
              }
              commentary={entry?.commentary ?? null}
              fmt={fmt}
              upvote={upvote}
              upvoteDisabled={submit.pending || (!activeUpvoteSet.has(seat.id) && upvotesLeft <= 0)}
              onToggleUpvote={() => toggleUpvote(seat.id)}
              onReport={
                !(member?.isBot ?? false) && reportActions?.canReportPlayer(seat.id)
                  ? (label) =>
                      reportActions.reportPlayer({
                        target: seat.id,
                        targetBy: "body",
                        label,
                        maxCycle: view.cycle,
                        cyclesPerDay: view.config.cyclesPerDay,
                      })
                  : undefined
              }
            />
          );
        })}
      </ul>

      {canSubmit && (
        <section className="end-submit" aria-label={t(($) => $.postGame.formLabel)}>
          {maxUpvotes > 0 && <p className="end-upvotes-left">{t(($) => $.postGame.upvotesLeft, { count: upvotesLeft })}</p>}
          <label className="field end-commentary-field">
            <span className="field-label">{t(($) => $.postGame.commentaryLabel)}</span>
            <textarea
              className="end-commentary-input"
              value={draft.commentary}
              maxLength={MAX_POST_GAME_COMMENTARY_LENGTH}
              rows={3}
              disabled={submit.pending}
              placeholder={t(($) => $.postGame.commentaryPlaceholder)}
              onChange={(e) => setCommentary(e.target.value)}
            />
            <span className="end-commentary-counter">
              {t(($) => $.postGame.commentaryCount, {
                used: fmt.format(draft.commentary.length),
                max: fmt.format(MAX_POST_GAME_COMMENTARY_LENGTH),
              })}
            </span>
          </label>
          {submit.failure && (
            <p className="end-submit-error" role="alert">
              {failureText(submit.failure)}
            </p>
          )}
          <div className="end-submit-actions">
            <button type="button" className="big warning end-leave-button" disabled={submit.pending} onClick={handleLeaveClick}>
              {t(($) => (submit.pending ? $.postGame.submitting : $.postGame.leaveShip))}
            </button>
          </div>
        </section>
      )}

      {ended && replayId && (
        <p className="end-replay">
          {/* A copy not yet confirmed shows the replay page's "Preparing replay…" until it is. */}
          <Link to={`/replay/${encodeURIComponent(replayId)}`}>{t(($) => $.gameOver.watchReplay)}</Link>
        </p>
      )}
      {ended && postGame && staffAction}
    </>
  );

  return (
    <>
      {/* The inspect panel's look (card.css's main.game .panel: chamfered on desktop, square on phones). */}
      <section className="panel end-screen" aria-label={heading}>
        {!ended && (
          <header className="end-head">
            {title}
            {close}
          </header>
        )}
        {retired ? (
          onLeave && (
            <div className="end-submit-actions">
              <button type="button" className="big end-leave-button" onClick={onLeave}>
                {t(($) => $.gameOver.returnToLobby)}
              </button>
            </div>
          )
        ) : (
          <EndTabs tabs={tabs} tab={shownTab} onTab={setTab} close={ended ? close : undefined}>
            {shownTab === "overview" ? (
              overview
            ) : shownTab === "stats" && crew ? (
              <EndStats crew={crew} shipStats={view.shipStats} youId={view.you.id} fmt={fmt} />
            ) : shownTab !== "stats" ? (
              <TrackerBody feature={shownTab} view={view} />
            ) : null}
          </EndTabs>
        )}
      </section>

      <ConfirmPanel
        open={confirming}
        onOpenChange={setConfirming}
        heading={t(($) => $.postGame.unusedUpvotesHeading)}
        message={t(($) => $.postGame.unusedUpvotesMessage, { count: upvotesLeft })}
        backLabel={t(($) => $.postGame.goBack)}
        yesLabel={t(($) => $.postGame.leaveAnyway)}
        yesStyle="warning"
        onYes={doSubmit}
      />
    </>
  );
}

/** The page's tabs: the outcome and crew, the stats (once ended), and one per tracker (where global chat is readable). */
type EndTab = "overview" | "stats" | TrackedFeature;

/**
 * The verdict over the ending art, opening the Overview tab once ended; `aside` sits at the verdict's right (the replay
 * link), and `facts` over the art's top-left corner (the finished game page's days, cycles and date, as on a Voyages card).
 */
function EndOutcome({ heading, ending, aside, facts }: { heading: ReactNode; ending: Exclude<Ending, "retired">; aside?: ReactNode; facts?: ReactNode }) {
  return (
    <div className="end-outcome">
      {aside ? (
        <div className="end-outcome-head">
          {heading}
          {aside}
        </div>
      ) : (
        heading
      )}
      {facts ? (
        <div className="end-banner-box">
          <img className="end-banner" src={ENDING_ART[ending]} width={785} height={294} alt="" />
          {facts}
        </div>
      ) : (
        <img className="end-banner" src={ENDING_ART[ending]} width={785} height={294} alt="" />
      )}
    </div>
  );
}

/** A terminal's tabs over its light card (terminal.css), one gold outline round both (TabOutline); `children` is the shown tab's content. */
function EndTabs({ tabs, tab, onTab, close, children }: { tabs: readonly EndTab[]; tab: EndTab; onTab: (tab: EndTab) => void; close?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Tabs.Root className="tabbed-view end-tabs" value={tab} onValueChange={(v) => onTab(v as EndTab)}>
      {/* Once ended the page has no title line, so its × sits at the end of the tab line. */}
      <div className="end-tab-row">
        <TerminalTabList aria-label={t(($) => $.postGame.tabs)}>
          {tabs.map((id) =>
            id === "overview" || id === "stats" ? (
              <Tabs.Tab key={id} className="terminal-tab" value={id}>
                {t(($) => $.postGame[id])}
              </Tabs.Tab>
            ) : (
              <Hint key={id} label={t(($) => $.itrackie.features[id])}>
                <Tabs.Tab className="terminal-tab end-icon-tab" value={id} aria-label={t(($) => $.itrackie.features[id])}>
                  <img src={FEATURE_ICONS[id]} alt="" />
                </Tabs.Tab>
              </Hint>
            ),
          )}
        </TerminalTabList>
        {close}
      </div>
      <Tabs.Panel className="cut-card outlined-card end-card" value={tab}>
        {/* The card stays put inside its outline (TabOutline), so an inner box scrolls rather than the card. */}
        <div className="end-scroll">{children}</div>
      </Tabs.Panel>
      <TabOutline shape="cut" />
    </Tabs.Root>
  );
}

const FINISHED_TABS: readonly EndTab[] = ["overview", "stats", ...TRACKED_FEATURES];

/**
 * A finished game's end screen for anyone (#792, the finished game page): what the ended page shows, from
 * `FinishedGameEnd` with no viewer seat. No "you", no commentary form, no upvoting, no report button, no ×; Stats
 * starts from the first seat. The replay link (`replayId`) sits at the verdict's right and `facts` over the ending art,
 * as on a Voyages card; `links` closes the Overview tab (back to Voyages).
 */
export function FinishedEndScreen({ end, replayId, links, facts }: { end: FinishedGameEnd; replayId?: string | undefined; links?: ReactNode; facts?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<EndTab>("overview");
  const fmt = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);
  const heading = t(($) => $.gameOver[verdictKey(end.ending, end.winner)]);
  const characterOf = (id: string) => end.crew.find((m) => m.id === id)?.character;
  return (
    <section className="panel end-screen" aria-label={heading}>
      <EndTabs tabs={FINISHED_TABS} tab={tab} onTab={setTab}>
        {tab === "overview" ? (
          <>
            <EndOutcome
              heading={<h2 className={`end-title ${end.winner}`}>{heading}</h2>}
              ending={end.ending}
              facts={facts}
              aside={
                replayId && (
                  <Link className="end-outcome-replay" to={`/replay/${encodeURIComponent(replayId)}`}>
                    {t(($) => $.games.replay)}
                  </Link>
                )
              }
            />
            {end.humansLeft && <HumansGraph humansLeft={end.humansLeft} endCycle={end.cycle} cyclesPerDay={end.cyclesPerDay} replayId={replayId} />}
            <ul className="end-crew" aria-label={t(($) => $.gameOver.crew)}>
              {byGlory(end.crew).map((member) => {
                const entry = end.postGame?.[member.id];
                return (
                  <PostGameRow
                    key={member.id}
                    character={member.character}
                    you={false}
                    member={member}
                    faction={member.role}
                    skillSlots={<SkillSlots skills={member.skills} bookSkill={member.bookSkill} mushSkills={member.mushSkills} isYou={false} onAction={() => {}} />}
                    commentary={entry?.commentary ?? null}
                    fmt={fmt}
                    upvote={entry ? { kind: "total", count: entry.upvotes } : null}
                  />
                );
              })}
            </ul>
            {links}
          </>
        ) : tab === "stats" ? (
          <EndStats crew={end.crew} shipStats={end.shipStats} fmt={fmt} />
        ) : (
          <FinalTrackerBody feature={tab} final={end.finalTrackers} rebels={end.rebels} characterOf={characterOf} />
        )}
      </EndTabs>
    </section>
  );
}

/** The ended page's rows: highest glory first, ties in seat order. A copy, as Stats keeps the seat order. */
export function byGlory(crew: readonly CrewReveal[]): CrewReveal[] {
  return [...crew].sort((a, b) => b.glory.score - a.glory.score);
}

/** What sits in a row's upper-left upvote spot (#749). */
export type UpvoteSpot =
  | { kind: "toggle"; upvoted: boolean }
  | { kind: "mine"; upvoted: boolean }
  | { kind: "total"; count: number };

/** Who played a seat. Nothing for a finished game's bot (its row has an AI tag), or before a replay's names have loaded (#968). */
function CrewPlayerName({ member }: { member: CrewReveal }) {
  const { t } = useTranslation();
  const { name, deleted, isBot } = member;
  if (name === undefined || (isBot && name === null)) return null;
  return <span className="end-crew-player">{playerName(t, { name, isBot, ...(deleted && { deleted }) })}</span>;
}

/** One seat as a full-width row (#749): a header line, then the portrait (glory on it) beside or above the details. */
export function PostGameRow({
  character,
  you,
  member,
  faction,
  skillSlots,
  commentary,
  fmt,
  upvote,
  upvoteDisabled = false,
  onToggleUpvote,
  onReport,
}: {
  character: CharacterId;
  you: boolean;
  /** Present only once the game has ended (`view.crew`). */
  member?: CrewReveal | undefined;
  /** The faction to show: always once ended, before that only a seat this viewer's view already marks Mush. */
  faction: Role | null;
  /** The seat's skill slots on the portrait (`SkillSlots`), once ended (#750). */
  skillSlots?: ReactNode;
  commentary: string | null;
  fmt: Intl.NumberFormat;
  upvote: UpvoteSpot | null;
  upvoteDisabled?: boolean;
  onToggleUpvote?: (() => void) | undefined;
  onReport?: ((label: string) => void) | undefined;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const characterName = names.character(character);
  const art = characterImage(character);
  const score = member ? fmt.format(member.glory.score) : null;
  const upvoted = upvote?.kind === "toggle" && upvote.upvoted;

  return (
    <li className={you ? "end-row you" : "end-row"} data-alive={member ? String(member.alive) : undefined} data-upvoted={upvoted ? "true" : undefined}>
      <div className="end-row-head">
        {upvote && <UpvoteSpotView spot={upvote} characterName={characterName} fmt={fmt} disabled={upvoteDisabled} onToggle={onToggleUpvote} />}
        {/* Plain text until profiles exist. */}
        {member && <CrewPlayerName member={member} />}
        <span className="end-crew-character">{characterName}</span>
        {member?.isBot && <span className="end-crew-ai">{t(($) => $.common.ai)}</span>}
        {you && <span className="end-crew-you">{t(($) => $.gameOver.you)}</span>}
        {faction && <span className={`end-crew-role ${faction}`}>{faction === "mush" ? t(($) => $.gameOver.roleMush) : t(($) => $.gameOver.roleHuman)}</span>}
      </div>
      <div className="end-row-body">
        {/* The inspect panel's portrait (CharacterFigure), so phones crop it and size the skill slots the same way. */}
        <CharacterFigure className="end-row-figure" art={art} alt="">
          {member && score !== null && (
            <span className="end-crew-glory">
              <img src={TRIUMPH_ICONS[member.role === "mush" ? "mush_triumph" : "triumph"]!} alt="" />
              <span aria-hidden="true">{score}</span>
              <span className="sr-only">{t(($) => $.glory.aria, { score })}</span>
            </span>
          )}
          {skillSlots}
        </CharacterFigure>
        <div className="end-row-details">
          {member && member.titles.length > 0 && (
            <ul className="end-crew-titles" aria-label={t(($) => $.titles.label)}>
              {member.titles.map((entry) => (
                <CrewTitleItem key={entry.id} entry={entry} fmt={fmt} />
              ))}
            </ul>
          )}
          {member && !member.alive && (
            <p className="end-crew-death">
              <img className="end-crew-dead" src={DEAD_ICON} alt={t(($) => $.gameOver.dead)} />
              {/* The bare cause (#416), capitalized by CSS and agreeing with the character's gender (the plain key is
                  gender-free); absent for anyone who died before causes were stored. A stored cause with no label (renamed
                  or not yet translated) reads Unknown until its label is added; the state keeps it as is. */}
              {member.deathCause && <span className="end-crew-cause">{names.deathCause(member.deathCause, member.character)}</span>}
            </p>
          )}
          {commentary && <p className="end-crew-commentary">{commentary}</p>}
        </div>
      </div>
      {onReport && (
        <div className="end-row-foot">
          <button type="button" className="end-report-button" onClick={() => onReport(member?.name ? `${characterName} (${member.name})` : characterName)}>
            <img src={SHIP_RESOURCE_ICONS.alerts} alt="" />
            {t(($) => $.report.button)}
          </button>
        </div>
      )}
    </li>
  );
}

/** Formats one title tenure span for a post-game tooltip (#751). */
export function formatTitleSpan(t: TFunction, span: CrewTitleSpan, fmt: Intl.NumberFormat): string {
  return span.to
    ? t(($) => $.titles.heldRange, {
        fromDay: fmt.format(span.from.day),
        fromCycle: fmt.format(span.from.cycle),
        toDay: fmt.format(span.to.day),
        toCycle: fmt.format(span.to.cycle),
      })
    : t(($) => $.titles.heldFrom, {
        fromDay: fmt.format(span.from.day),
        fromCycle: fmt.format(span.from.cycle),
      });
}

function CrewTitleItem({ entry, fmt }: { entry: CrewTitle; fmt: Intl.NumberFormat }) {
  const { t } = useTranslation();
  const names = useNames();
  const content = (
    <>
      <img src={TITLE_ICONS[entry.id]} alt="" />
      {names.title(entry.id)}
    </>
  );
  // Games started before #751 carry only the titles held at the end, with no recorded dates.
  if (entry.held.length === 0) return <li>{content}</li>;
  const lines = entry.held.map((span) => formatTitleSpan(t, span, fmt));
  return (
    <li>
      <Popover.Root>
        <Popover.Trigger openOnHover delay={200} className="end-crew-title">
          {content}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner sideOffset={6}>
            <Popover.Popup className="tooltip end-crew-title-tip">
              {lines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </li>
  );
}

function UpvoteSpotView({
  spot,
  characterName,
  fmt,
  disabled,
  onToggle,
}: {
  spot: UpvoteSpot;
  characterName: string;
  fmt: Intl.NumberFormat;
  disabled: boolean;
  onToggle?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  if (spot.kind === "total") {
    return (
      <span className="end-upvote-total">
        <img className="end-upvote-icon" src={STAR_ICON} alt="" />
        <span aria-hidden="true">{fmt.format(spot.count)}</span>
        <span className="sr-only">{t(($) => $.postGame.upvotesReceived, { count: spot.count })}</span>
      </span>
    );
  }
  const star = <img className={spot.upvoted ? "end-upvote-icon" : "end-upvote-icon off"} src={STAR_ICON} alt="" />;
  if (spot.kind === "mine") {
    const label = spot.upvoted ? t(($) => $.postGame.youUpvoted, { character: characterName }) : t(($) => $.postGame.youDidNotUpvote, { character: characterName });
    return (
      <span className="end-upvote-mine" role="img" aria-label={label}>
        {star}
      </span>
    );
  }
  const label = spot.upvoted ? t(($) => $.postGame.removeUpvoteFor, { character: characterName }) : t(($) => $.postGame.upvoteFor, { character: characterName });
  return (
    <Hint label={label}>
      <button type="button" className="icon-regular end-upvote-toggle" aria-pressed={spot.upvoted} aria-label={label} disabled={disabled} onClick={onToggle}>
        {star}
      </button>
    </Hint>
  );
}
