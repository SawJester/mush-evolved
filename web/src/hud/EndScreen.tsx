// The post-game pedestal page (#632, #633): stands every seat's character on a podium (hud/Podium.tsx), with what the
// view reveals under each pedestal.
//
// Two states:
// - Early (multiplayer, dead while the game is still running): characters and commentary only (no upvote counts while
//   playing — owner, 2026-12-06 — and no names, roles, glory, verdict or ending art), plus a "still running" notice.
//   Opened from Settings' Leave ship button.
// - Ended: ending art, verdict, replay link (live only), and pedestals with name, role, dead marker, glory, commentary
//   and upvote counts when present. Single player and replays omit commentary, upvotes and the submit form.
//
// In multiplayer, a player allowed to submit (dead, or game ended, and `postGame.mine === null`) can write a commentary
// (up to 500 characters), toggle up to 4 upvotes on other players, and submit + leave the ship in one step (confirming
// first if upvotes remain unused). Drafts persist in localStorage until submitted.

import { Dialog } from "@base-ui/react/dialog";
import {
  MAX_POST_GAME_COMMENTARY_LENGTH,
  MAX_POST_GAME_UPVOTES,
  type CharacterId,
  type CrewReveal,
  type Ending,
  type PlayerId,
  type PlayerView,
  type PostGameEntry,
  type PostGameView,
  type Winner,
} from "@mush2/shared";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { DEAD_ICON, ENDING_ART, STAR_ICON, TRIUMPH_ICONS } from "../art/assets.ts";
import { genderContext } from "../i18n/logContext.ts";
import { useNames } from "../i18n/names.ts";
import { clearPostGameDraft, EMPTY_POST_GAME_DRAFT, loadPostGameDraft, savePostGameDraft, type PostGameDraft } from "../postGameDrafts.ts";
import { failureText, useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { ConfirmPanel } from "./ConfirmPanel.tsx";
import { DialogHeader } from "./DialogHeader.tsx";
import { Podium } from "./Podium.tsx";
import { useReportActions } from "./ReportDialog.tsx";
import "./settings.css";
import "../styles/podium.css";
import "./endScreen.css";

export function EndScreen({
  view,
  postGame = null,
  draftKey,
  open,
  onOpenChange,
  onSubmitPostGame,
  replayId,
  onLeave,
}: {
  view: PlayerView;
  /** Multiplayer post-game standing (#630); null in single player, replays, or while alive. */
  postGame?: PostGameView | null | undefined;
  /** LocalStorage key for this seat's draft (#633); absent in replays and the design kit. */
  draftKey?: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sends the final `postGame` submission reliably (#633); absent in read-only views (replays). */
  onSubmitPostGame?: ((commentary: string, upvotes: PlayerId[]) => Submitted) | undefined;
  /** The game's room, for the "Watch the replay" link; the replay page passes none. */
  replayId?: string | undefined;
  /** Returns to the lobby when a live game is retired by staff (#353); absent in replays. */
  onLeave?: (() => void) | undefined;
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

  const submit = useSubmitState();
  const [confirming, setConfirming] = useState(false);

  const fmt = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);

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

  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className="settings-backdrop" />
          <Dialog.Popup className="settings-popup end-screen">
            <DialogHeader heading={t(ended || retired ? "gameOver.title" : "postGame.title")} closeLabel={t("terminal.close")} />
            {retired ? (
              <>
                <Dialog.Description className="end-verdict">{t("gameOver.retired")}</Dialog.Description>
                {onLeave && (
                  <div className="end-submit-actions">
                    <button type="button" className="big end-leave-button" onClick={onLeave}>
                      {t("gameOver.returnToLobby")}
                    </button>
                  </div>
                )}
              </>
            ) : ended && ending !== "retired" ? (
              <>
                <img className="end-banner" src={ENDING_ART[ending]} alt="" />
                <Dialog.Description className={`end-verdict ${winner}`}>{t(verdictKey(ending, winner))}</Dialog.Description>
              </>
            ) : (
              <Dialog.Description className="end-still-running">{t("postGame.stillRunning")}</Dialog.Description>
            )}

            {!retired && (
            <ul className="end-crew" aria-label={t("gameOver.crew")}>
              {ended
                ? crew.map((member) => {
                    const entry = entryById.get(member.id);
                    const you = member.id === view.you.id;
                    const canUpvote = canSubmit && entry !== undefined && !you;
                    return (
                      <PedestalCard
                        key={member.id}
                        character={member.character}
                        you={you}
                        member={member}
                        entry={entry}
                        fmt={fmt}
                        canUpvote={canUpvote}
                        upvoted={activeUpvoteSet.has(member.id)}
                        upvoteDisabled={submit.pending || (!activeUpvoteSet.has(member.id) && upvotesLeft <= 0)}
                        onToggleUpvote={() => toggleUpvote(member.id)}
                        onReport={
                          !member.isBot && reportActions?.canReportPlayer(member.id)
                            ? (label) =>
                                reportActions.reportPlayer({
                                  target: member.id,
                                  targetBy: "body",
                                  label,
                                  maxCycle: view.cycle,
                                  cyclesPerDay: view.config.cyclesPerDay,
                                })
                            : undefined
                        }
                      />
                    );
                  })
                : postGame!.entries.map((entry) => {
                    const you = entry.id === view.you.id;
                    const canUpvote = canSubmit && !you;
                    return (
                      <PedestalCard
                        key={entry.id}
                        character={entry.character}
                        you={you}
                        entry={entry}
                        fmt={fmt}
                        canUpvote={canUpvote}
                        upvoted={activeUpvoteSet.has(entry.id)}
                        upvoteDisabled={submit.pending || (!activeUpvoteSet.has(entry.id) && upvotesLeft <= 0)}
                        onToggleUpvote={() => toggleUpvote(entry.id)}
                        onReport={
                          reportActions?.canReportPlayer(entry.id)
                            ? (label) =>
                                reportActions.reportPlayer({
                                  target: entry.id,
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
            )}

            {!retired && canSubmit && (
              <section className="end-submit" aria-label={t("postGame.formLabel")}>
                {maxUpvotes > 0 && <p className="end-upvotes-left">{t("postGame.upvotesLeft", { count: upvotesLeft })}</p>}
                <label className="field end-commentary-field">
                  <span className="field-label">{t("postGame.commentaryLabel")}</span>
                  <textarea
                    className="end-commentary-input"
                    value={draft.commentary}
                    maxLength={MAX_POST_GAME_COMMENTARY_LENGTH}
                    rows={3}
                    disabled={submit.pending}
                    placeholder={t("postGame.commentaryPlaceholder")}
                    onChange={(e) => setCommentary(e.target.value)}
                  />
                  <span className="end-commentary-counter">
                    {t("postGame.commentaryCount", {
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
                    {t(submit.pending ? "postGame.submitting" : "postGame.leaveShip")}
                  </button>
                </div>
              </section>
            )}

            {ended && replayId && (
              <p className="end-replay">
                {/* A copy not yet confirmed shows the replay page's "Preparing replay…" until it is. */}
                <Link to={`/replay/${encodeURIComponent(replayId)}`}>{t("gameOver.watchReplay")}</Link>
              </p>
            )}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>

      <ConfirmPanel
        open={confirming}
        onOpenChange={setConfirming}
        heading={t("postGame.unusedUpvotesHeading")}
        message={t("postGame.unusedUpvotesMessage", { count: upvotesLeft })}
        backLabel={t("postGame.goBack")}
        yesLabel={t("postGame.leaveAnyway")}
        yesStyle="warning"
        onYes={doSubmit}
      />
    </>
  );
}

/** The sentence for how a game ended; also the finished games list's (games/GamesPage.tsx). */
export function verdictKey(ending: Ending, winner: Winner | null) {
  if (ending === "retired") return "gameOver.retired";
  if (ending === "humans_dead") return "gameOver.humansDead";
  if (ending === "ship_destroyed") return "gameOver.shipDestroyed";
  if (ending === "eden") return "gameOver.eden"; // always a human win (owner, 2026-11-22)
  return winner === "mush" ? "gameOver.solMush" : "gameOver.solHumans";
}

export function PedestalCard({
  character,
  you,
  member,
  entry,
  fmt,
  canUpvote,
  upvoted,
  upvoteDisabled,
  onToggleUpvote,
  onReport,
}: {
  character: CharacterId;
  you: boolean;
  /** Present only once the game has ended (`view.crew`). */
  member?: CrewReveal | undefined;
  /** Present only in multiplayer post-game (`postGame.entries`). */
  entry?: PostGameEntry | undefined;
  fmt: Intl.NumberFormat;
  canUpvote: boolean;
  upvoted: boolean;
  upvoteDisabled: boolean;
  onToggleUpvote: () => void;
  onReport?: ((label: string) => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const characterName = names.character(character);
  const score = member?.glory !== undefined ? fmt.format(member.glory.score) : null;
  const upvotesReceived = entry?.upvotesReceived ?? null;

  const upvoteLabel = upvoted
    ? t("postGame.removeUpvoteFor", { character: characterName })
    : t("postGame.upvoteFor", { character: characterName });

  return (
    <li
      className={you ? "end-pedestal you" : "end-pedestal"}
      data-alive={member ? String(member.alive) : undefined}
      data-upvoted={upvoted ? "true" : undefined}
    >
      <div className="end-pedestal-stage">
        <Podium character={character} />
      </div>
      <div className="end-pedestal-info">
        <span className="end-crew-character">
          {characterName}
          {!member && you && <span className="end-crew-you"> · {t("gameOver.you")}</span>}
        </span>
        {member && (
          <span className="end-crew-player">
            {/* Player names are never translated. */}
            {member.name ?? t("gameOver.nameHidden")}
            {member.isBot && <span className="end-crew-ai"> · {t("common.ai")}</span>}
            {you && <span className="end-crew-you"> · {t("gameOver.you")}</span>}
          </span>
        )}
        {(member || upvotesReceived !== null) && (
          <div className="end-pedestal-meta">
            {member && !member.alive && <img className="end-crew-dead" src={DEAD_ICON} alt={t("gameOver.dead")} />}
            {/* The bare cause (#416), capitalized by CSS and agreeing with the character's gender (the plain key is
                gender-free); absent for anyone who died before causes were stored. A stored cause with no label (renamed
                or not yet translated) reads Unknown until its label is added; the state keeps it as is. */}
            {member && !member.alive && member.deathCause && (
              <span className="end-crew-cause">
                {i18n.exists(`deathCause.${member.deathCause}`)
                  ? t(`deathCause.${member.deathCause}`, { context: genderContext(member.character) })
                  : t("gameOver.causeUnknown")}
              </span>
            )}
            {member && (
              <span className={`end-crew-role ${member.role}`}>
                {member.role === "mush" ? t("gameOver.roleMush") : t("gameOver.roleHuman")}
              </span>
            )}
            {member && score !== null && (
              <span className="end-crew-glory">
                <img src={TRIUMPH_ICONS[member.role === "mush" ? "mush_triumph" : "triumph"]!} alt="" />
                <span aria-hidden="true">{score}</span>
                <span className="sr-only">{t("glory.aria", { score })}</span>
              </span>
            )}
            {upvotesReceived !== null && (
              <span className="end-crew-upvotes">
                <img src={STAR_ICON} alt="" />
                <span aria-hidden="true">{fmt.format(upvotesReceived)}</span>
                <span className="sr-only">{t("postGame.upvotesReceived", { count: upvotesReceived })}</span>
              </span>
            )}
          </div>
        )}
        {entry?.commentary && <p className="end-crew-commentary">{entry.commentary}</p>}
        {canUpvote && (
          <button
            type="button"
            className="end-upvote-toggle"
            aria-pressed={upvoted}
            aria-label={upvoteLabel}
            disabled={upvoteDisabled}
            onClick={onToggleUpvote}
          >
            <img className={upvoted ? "end-upvote-icon" : "end-upvote-icon off"} src={STAR_ICON} alt="" />
            <span>{upvoted ? t("postGame.upvoted") : t("postGame.upvote")}</span>
          </button>
        )}
        {onReport && (
          <button
            type="button"
            className="end-report-button"
            onClick={() => onReport(member?.name ? `${characterName} (${member.name})` : characterName)}
          >
            {t("report.button")}
          </button>
        )}
      </div>
    </li>
  );
}
