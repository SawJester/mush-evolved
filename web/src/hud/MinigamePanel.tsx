// The iTrackie minigame panel (#742, #745): while a minigame is running, a living player with their own working
// iTrackie, carried or in their room, gets a free action on it (in InspectPanel and PeekBar) that opens this terminal panel.

import { Dialog } from "@base-ui/react/dialog";
import {
  characterGivenName,
  characterName,
  DEFAULT_CONFIG,
  HANGMAN_LETTERS,
  MAX_HANGMAN_WORD_LENGTH,
  MAX_SHIP_NAME_LENGTH,
  SHIP_NAMING_RANK_POINTS,
  SHIP_NAMING_RANKS,
  type HangmanView,
  type ItemView,
  type PlayerView,
  type ShipNamingPicks,
  type ShipNamingRank,
  type ShipNamingView,
} from "@mush2/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { HP_ICON, HP_PIP } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { CrewAvatar, FeedEntry } from "./FeedEntry.tsx";
import { FramedDialog } from "./FramedDialog.tsx";
import { PipBar } from "./PipBar.tsx";
import { SubmitError } from "./SubmitError.tsx";
import { isOwnITrackieHere } from "./targets.ts";
import { UnknownFigure } from "./UnknownFigure.tsx";

export interface MinigameHandlers {
  onHangmanLetter?: ((letter: string) => Submitted) | undefined;
  onHangmanWord?: ((word: string) => Submitted) | undefined;
  onSubmitShipName?: ((name: string) => Submitted) | undefined;
  onVoteShipName?: ((picks: ShipNamingPicks) => Submitted) | undefined;
}

/** Whether `item` is your own working iTrackie, carried or on your room's floor, which can open the running minigame panel right now. */
export function canOpenMinigameOn(
  view: Pick<PlayerView, "minigame" | "inventory" | "roomItems" | "you">,
  item: ItemView | undefined,
): boolean {
  if (!view.minigame.canOpen || !view.minigame.running) return false;
  if (!item || item.broken) return false;
  return isOwnITrackieHere(view, item);
}

/** Splits `masked` into word groups on `" "` so multi-word phrases wrap cleanly between words on narrow screens. */
function splitMaskedWords(masked: readonly (string | null)[]): (string | null)[][] {
  const words: (string | null)[][] = [[]];
  for (const cell of masked) {
    if (cell === " ") {
      words.push([]);
    } else {
      words[words.length - 1]!.push(cell);
    }
  }
  return words.filter((w) => w.length > 0);
}

function HangmanBody({ hangman, handlers }: { hangman: HangmanView; handlers?: MinigameHandlers | undefined }) {
  const { t } = useTranslation();
  const letterSubmit = useSubmitState();
  const wordSubmit = useSubmitState();
  const [wordGuess, setWordGuess] = useState("");
  const guessedMap = new Map(hangman.guessed.map((g) => [g.letter, g.hit]));
  const words = splitMaskedWords(hangman.masked);
  const wordReady = hangman.canGuessWord && handlers?.onHangmanWord !== undefined && wordGuess.trim().length > 0 && !wordSubmit.pending;

  return (
    <div className="hangman-panel">
      <div className="hangman-status-row">
        <PipBar
          label={t(($) => $.minigames.hangman.hp)}
          value={hangman.hp}
          max={hangman.maxHp}
          pip={HP_PIP}
          icon={HP_ICON}
          bigIcon
          thin
          plainIcon
        />
      </div>

      {hangman.outcome !== null && (
        <div className="hangman-outcome" role="status">
          <p>
            <strong>
              {hangman.outcome.kind === "won"
                ? t(($) => $.minigames.hangman.won, {
                    name: characterName(hangman.outcome.winner),
                    points: DEFAULT_CONFIG.glory.MINIGAME_HANGMAN.points,
                  })
                : hangman.outcome.kind === "solved_no_winner"
                ? t(($) => $.minigames.hangman.solvedNoWinner)
                : t(($) => $.minigames.hangman.lost)}
            </strong>
          </p>
          {hangman.word !== undefined && (
            <p className="sub">{t(($) => $.minigames.hangman.revealWord, { word: hangman.word })}</p>
          )}
        </div>
      )}

      {hangman.outcome === null && hangman.word !== undefined && (
        <p className="sub">{t(($) => $.minigames.hangman.officerWord, { word: hangman.word })}</p>
      )}

      <div className="hangman-word" role="group" aria-label={t(($) => $.minigames.hangman.wordBoard)}>
        {words.map((letters, wi) => (
          <span key={wi} className="hangman-word-group">
            {letters.map((ch, li) => (
              <span key={li} className={`hangman-slot${ch !== null ? " hangman-slot-revealed" : ""}`}>
                {ch ?? "\u00a0"}
              </span>
            ))}
          </span>
        ))}
      </div>

      {hangman.outcome === null && hangman.mute && (
        <p className="sub">{t(($) => $.minigames.hangman.muteNotice)}</p>
      )}
      {hangman.outcome === null && !hangman.mute && hangman.officer && (
        <p className="sub">{t(($) => $.minigames.hangman.officerNotice)}</p>
      )}
      {hangman.outcome === null && !hangman.mute && hangman.waitForOther && (
        <p className="sub">{t(($) => $.minigames.hangman.waitForOther)}</p>
      )}

      <SubmitError failure={letterSubmit.failure} />
      <div className="hangman-keyboard" role="group" aria-label={t(($) => $.minigames.hangman.lettersLabel)}>
        {HANGMAN_LETTERS.map((letter) => {
          const hit = guessedMap.get(letter);
          const already = hit !== undefined;
          const cls = `hangman-key${hit === true ? " hangman-key-hit" : hit === false ? " hangman-key-miss" : ""}`;
          return (
            <button
              key={letter}
              type="button"
              className={cls}
              disabled={!hangman.canGuessLetter || !handlers?.onHangmanLetter || already || letterSubmit.pending}
              onClick={() => handlers?.onHangmanLetter && letterSubmit.run(handlers.onHangmanLetter(letter))}
            >
              {letter.toUpperCase()}
            </button>
          );
        })}
      </div>

      {hangman.outcome === null && !hangman.mute && !hangman.officer && handlers?.onHangmanWord !== undefined && (
        <div className="hangman-word-guess">
          {hangman.wordUsedThisCycle ? (
            <p className="sub">{t(($) => $.minigames.hangman.wordUsedThisCycle)}</p>
          ) : (
            <form
              className="hangman-word-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!wordReady || !handlers?.onHangmanWord) return;
                wordSubmit.run(handlers.onHangmanWord(wordGuess), () => setWordGuess(""));
              }}
            >
              <label className="hangman-word-input">
                <span>{t(($) => $.minigames.hangman.guessWordLabel)}</span>
                <input
                  type="text"
                  value={wordGuess}
                  onChange={(e) => setWordGuess(e.target.value)}
                  maxLength={MAX_HANGMAN_WORD_LENGTH}
                  disabled={!hangman.canGuessWord || !handlers?.onHangmanWord || wordSubmit.pending}
                />
              </label>
              <SubmitError failure={wordSubmit.failure} />
              <button type="submit" disabled={!wordReady}>
                {t(($) => $.minigames.hangman.guessWord)}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

const RANK_GLYPHS: Record<ShipNamingRank, string> = { 1: "①", 2: "②", 3: "③" };

function picksKey(picks: ShipNamingPicks): string {
  return `${picks[1] ?? ""}|${picks[2] ?? ""}|${picks[3] ?? ""}`;
}

function ShipNamingBody({ shipNaming, handlers }: { shipNaming: ShipNamingView; handlers?: MinigameHandlers | undefined }) {
  const { t } = useTranslation();
  const submit = useSubmitState();
  const voteSubmit = useSubmitState();
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<ShipNamingPicks>(() => ({ ...shipNaming.myBallot }));
  const b1 = shipNaming.myBallot[1];
  const b2 = shipNaming.myBallot[2];
  const b3 = shipNaming.myBallot[3];
  const serverBallotKey = picksKey(shipNaming.myBallot);
  useEffect(() => {
    const next: ShipNamingPicks = {};
    if (b1 !== undefined) next[1] = b1;
    if (b2 !== undefined) next[2] = b2;
    if (b3 !== undefined) next[3] = b3;
    setDraft(next);
  }, [b1, b2, b3]);

  const ready = shipNaming.canSubmit && handlers?.onSubmitShipName !== undefined && name.trim().length > 0 && !submit.pending;
  const draftCount = SHIP_NAMING_RANKS.filter((r) => draft[r] !== undefined).length;
  const draftChanged = picksKey(draft) !== serverBallotKey;
  const ballotReady =
    shipNaming.canVote &&
    handlers?.onVoteShipName !== undefined &&
    !voteSubmit.pending &&
    draftChanged &&
    (draftCount > 0 || shipNaming.hasSubmittedBallot);

  const toggleRank = (entryId: number, rank: ShipNamingRank) => {
    setDraft((prev) => {
      const next: ShipNamingPicks = { ...prev };
      if (next[rank] === entryId) {
        delete next[rank];
      } else {
        next[rank] = entryId;
      }
      return next;
    });
  };

  const outcome = shipNaming.outcome;

  return (
    <div className="ship-naming-panel">
      {shipNaming.phase === "submitting" && (
        <>
          <p className="sub">
            {t(($) => $.minigames.shipNaming.submissionsHint, {
              used: shipNaming.submittedCount,
              max: shipNaming.maxSubmissions,
            })}
          </p>
          {shipNaming.mute ? (
            <p className="sub">{t(($) => $.minigames.shipNaming.muteNotice)}</p>
          ) : shipNaming.submittedCount >= shipNaming.maxSubmissions ? (
            <p className="sub">{t(($) => $.minigames.shipNaming.limitReached)}</p>
          ) : handlers?.onSubmitShipName !== undefined ? (
            <form
              className="ship-naming-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!ready || !handlers?.onSubmitShipName) return;
                submit.run(handlers.onSubmitShipName(name), () => setName(""));
              }}
            >
              <label className="ship-naming-input">
                <span>{t(($) => $.minigames.shipNaming.nameLabel)}</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={MAX_SHIP_NAME_LENGTH}
                  disabled={!shipNaming.canSubmit || !handlers?.onSubmitShipName || submit.pending}
                />
              </label>
              <SubmitError failure={submit.failure} />
              <button type="submit" disabled={!ready}>
                {t(($) => $.minigames.shipNaming.submit)}
              </button>
            </form>
          ) : null}
        </>
      )}

      {shipNaming.phase === "voting" && (
        <>
          <p className="sub">{t(($) => $.minigames.shipNaming.votingHint)}</p>
          {shipNaming.mute && <p className="sub">{t(($) => $.minigames.shipNaming.votingMuteNotice)}</p>}
          {shipNaming.hasSubmittedBallot && <p className="sub">{t(($) => $.minigames.shipNaming.ballotSubmitted)}</p>}
        </>
      )}

      {shipNaming.phase === "ended" && outcome !== null && (
        <div className="ship-naming-outcome" role="status">
          <p>
            <strong>
              {outcome.kind === "won"
                ? outcome.gloryAwarded
                  ? t(($) => $.minigames.shipNaming.won, {
                      shipName: outcome.name,
                      name: characterName(outcome.winner),
                      points: outcome.points,
                      glory: DEFAULT_CONFIG.glory.MINIGAME_SHIP_NAMING.points,
                    })
                  : t(($) => $.minigames.shipNaming.wonNoGlory, {
                      shipName: outcome.name,
                      name: characterName(outcome.winner),
                      points: outcome.points,
                    })
                : t(($) => $.minigames.shipNaming.noVotes)}
            </strong>
          </p>
        </div>
      )}

      {shipNaming.entries.length === 0 ? (
        <p className="sub">{t(($) => $.minigames.shipNaming.empty)}</p>
      ) : (
        <>
          <ul className="feed ship-naming-list" aria-label={t(($) => $.minigames.shipNaming.listLabel)}>
            {shipNaming.entries.map((entry) => {
              const chosenRank = SHIP_NAMING_RANKS.find((r) => draft[r] === entry.id);
              const isWinner = outcome?.kind === "won" && outcome.entryId === entry.id;
              const entryClass = [
                "ship-naming-entry",
                entry.mine ? "ship-naming-mine" : "",
                isWinner ? "ship-naming-winner" : "",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <FeedEntry
                  key={entry.id}
                  layout="speech"
                  at={undefined}
                  className={entryClass}
                  marker={
                    entry.by !== undefined ? (
                      <CrewAvatar character={entry.by} />
                    ) : (
                      <UnknownFigure width={32} height={48} />
                    )
                  }
                  name={
                    <>
                      <strong>{entry.by !== undefined ? characterName(entry.by) : t(($) => $.minigames.shipNaming.anonymous)}</strong>
                      {entry.mine && <span className="ship-naming-you">{t(($) => $.minigames.shipNaming.yours)}</span>}
                      {entry.points !== undefined && (
                        <span className="ship-naming-points">{t(($) => $.minigames.shipNaming.points, { count: entry.points })}</span>
                      )}
                      {isWinner && <span className="ship-naming-winner-badge">{t(($) => $.minigames.shipNaming.winnerBadge)}</span>}
                    </>
                  }
                >
                  <div className="ship-naming-name">{entry.name}</div>
                  {shipNaming.phase === "voting" && !shipNaming.mute && handlers?.onVoteShipName !== undefined && (
                    <div className="ship-naming-ranks" role="group" aria-label={entry.name}>
                      {SHIP_NAMING_RANKS.map((rank) => {
                        const selected = draft[rank] === entry.id;
                        const usedElsewhere = draft[rank] !== undefined && draft[rank] !== entry.id;
                        const otherRankHere = chosenRank !== undefined && chosenRank !== rank;
                        const disabled =
                          !shipNaming.canVote ||
                          voteSubmit.pending ||
                          usedElsewhere ||
                          otherRankHere;
                        return (
                          <button
                            key={rank}
                            type="button"
                            aria-pressed={selected}
                            aria-label={t(($) => $.minigames.shipNaming.rankButton, {
                              rank,
                              points: SHIP_NAMING_RANK_POINTS[rank],
                              name: entry.name,
                            })}
                            className="ship-naming-rank-btn"
                            disabled={disabled}
                            onClick={() => toggleRank(entry.id, rank)}
                          >
                            {RANK_GLYPHS[rank]}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {entry.votes.length > 0 && (
                    <div className="ship-naming-votes" role="group" aria-label={t(($) => $.minigames.shipNaming.votesLabel)}>
                      {entry.votes.map((v, vi) => (
                        <span key={`${v.voter}-${v.rank}-${vi}`} className="ship-naming-vote-chip">
                          {RANK_GLYPHS[v.rank]} {characterGivenName(v.voter)}
                        </span>
                      ))}
                    </div>
                  )}
                </FeedEntry>
              );
            })}
          </ul>
          {shipNaming.phase === "voting" && !shipNaming.mute && handlers?.onVoteShipName !== undefined && (
            <div className="ship-naming-ballot-actions">
              <SubmitError failure={voteSubmit.failure} />
              <button
                type="button"
                disabled={!ballotReady}
                onClick={() => handlers?.onVoteShipName && voteSubmit.run(handlers.onVoteShipName(draft))}
              >
                {shipNaming.hasSubmittedBallot
                  ? t(($) => $.minigames.shipNaming.updateBallot)
                  : t(($) => $.minigames.shipNaming.submitBallot)}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Free action button on your working iTrackie while a minigame is running; opens the minigame panel. */
export function MinigameButton({ view, handlers }: { view: PlayerView; handlers?: MinigameHandlers | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const [opened, setOpened] = useState(false);
  const running = view.minigame.running;
  const open = opened && running !== null && view.minigame.canOpen;

  return (
    <>
      <button type="button" onClick={() => setOpened(true)}>
        {t(($) => $.minigames.openPanel)}
      </button>
      <Dialog.Root open={open} onOpenChange={(next) => !next && setOpened(false)}>
        {open && running && (
          <FramedDialog
            className="minigame-dialog"
            heading={names.minigame(running.type)}
            closeLabel={t(($) => $.minigames.close)}
          >
            <p className="sub">{t(($) => $.minigames.cyclesLeft, { count: running.cyclesLeft })}</p>
            <div className="minigame-body">
              {running.hangman ? (
                <HangmanBody hangman={running.hangman} handlers={handlers} />
              ) : running.shipNaming ? (
                <ShipNamingBody shipNaming={running.shipNaming} handlers={handlers} />
              ) : (
                <p className="sub">{t(($) => $.minigames.runningPlaceholder)}</p>
              )}
            </div>
          </FramedDialog>
        )}
      </Dialog.Root>
    </>
  );
}
