// The Com center's Minigames tab (#742): lets a viewer with Comms Officer access schedule a minigame for the next ship
// day (picking a type and filling in its form if it has one) or cancel one that hasn't started yet. Anyone without
// Comms Officer access sees only a one-line notice (`minigame` is absent from their view).

import {
  MAX_HANGMAN_WORD_LENGTH,
  MIN_HANGMAN_WORD_LENGTH,
  MINIGAME_TYPE_IDS,
  MINIGAME_TYPES,
  type CommsMinigameView,
  type MinigameType,
} from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { SubmitError } from "./SubmitError.tsx";

interface Props {
  minigame: CommsMinigameView | undefined;
  onSchedule?: ((minigame: MinigameType, word?: string) => Submitted) | undefined;
  onCancel?: (() => Submitted) | undefined;
}

function usesLeftOf(minigame: CommsMinigameView, type: MinigameType): number | null {
  const max = MINIGAME_TYPES[type].maxUses;
  if (max === null) return null;
  return Math.max(0, max - (minigame.uses[type] ?? 0));
}

export function CommsMinigames({ minigame, onSchedule, onCancel }: Props) {
  const { t } = useTranslation();
  const names = useNames();
  const scheduling = useSubmitState();
  const cancelling = useSubmitState();
  const firstAvailable = minigame
    ? MINIGAME_TYPE_IDS.find((id) => {
        const left = usesLeftOf(minigame, id);
        return left === null || left > 0;
      }) ?? MINIGAME_TYPE_IDS[0]!
    : MINIGAME_TYPE_IDS[0]!;
  const [selected, setSelected] = useState<MinigameType>(firstAvailable);
  const [word, setWord] = useState("");

  if (!minigame) {
    return <p className="sub">{t(($) => $.comms.officerOnly)}</p>;
  }

  if (minigame.scheduled) {
    const { type, day, word: scheduledWord } = minigame.scheduled;
    return (
      <div className="research-list">
        {minigame.runningWord !== undefined && (
          <p className="sub">{t(($) => $.minigames.hangman.runningWord, { word: minigame.runningWord })}</p>
        )}
        <section className="research-item" aria-label={t(($) => $.minigames.scheduledHeading)}>
          <div className="research-body">
            <div className="research-title">
              <strong>{names.minigame(type)}</strong>
            </div>
            <p className="sub">{t(($) => $.minigames.scheduledForDay, { day })}</p>
            {scheduledWord !== undefined && (
              <p className="sub">{t(($) => $.minigames.scheduledWord, { word: scheduledWord })}</p>
            )}
            {minigame.canCancel && onCancel && (
              <div>
                <SubmitError failure={cancelling.failure} />
                <button
                  type="button"
                  disabled={cancelling.pending}
                  onClick={() => cancelling.run(onCancel())}
                >
                  {t(($) => $.minigames.cancel)}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  if (!onSchedule) {
    return (
      <div className="research-list">
        {minigame.runningWord !== undefined && (
          <p className="sub">{t(($) => $.minigames.hangman.runningWord, { word: minigame.runningWord })}</p>
        )}
        <p className="sub">{t(($) => $.minigames.noneScheduled)}</p>
      </div>
    );
  }

  const selectedLeft = usesLeftOf(minigame, selected);
  const effectiveSelected = selectedLeft !== null && selectedLeft <= 0 ? firstAvailable : selected;
  const effectiveLeft = usesLeftOf(minigame, effectiveSelected);
  const needsWord = MINIGAME_TYPES[effectiveSelected].hasWord;
  const wordReady = !needsWord || word.trim().length >= MIN_HANGMAN_WORD_LENGTH;
  const canSubmit = minigame.canSchedule && onSchedule !== undefined && (effectiveLeft === null || effectiveLeft > 0) && wordReady && !scheduling.pending;

  return (
    <div className="research-list">
      {minigame.runningWord !== undefined && (
        <p className="sub">{t(($) => $.minigames.hangman.runningWord, { word: minigame.runningWord })}</p>
      )}
      <section className="research-item" aria-label={t(($) => $.minigames.scheduleHeading)}>
        <form
          className="research-body share-planet-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSubmit || !onSchedule) return;
            scheduling.run(onSchedule(effectiveSelected, needsWord ? word : undefined), () => setWord(""));
          }}
        >
          <p className="sub">{t(($) => $.minigames.scheduleHint)}</p>
          <fieldset className="minigame-type-list">
            <legend>{t(($) => $.minigames.typeLabel)}</legend>
            {MINIGAME_TYPE_IDS.map((id) => {
              const left = usesLeftOf(minigame, id);
              const exhausted = left !== null && left <= 0;
              return (
                <label key={id} className="minigame-type-option">
                  <input
                    type="radio"
                    name="minigame-type"
                    value={id}
                    checked={effectiveSelected === id}
                    disabled={exhausted}
                    onChange={() => setSelected(id)}
                  />
                  <span>{names.minigame(id)}</span>
                  {exhausted && <span className="sub">{t(($) => $.minigames.usedUp)}</span>}
                </label>
              );
            })}
          </fieldset>
          {needsWord && (
            <label className="share-planet-text">
              <span>{t(($) => $.minigames.wordLabel)}</span>
              <input
                type="text"
                value={word}
                onChange={(e) => setWord(e.target.value)}
                minLength={MIN_HANGMAN_WORD_LENGTH}
                maxLength={MAX_HANGMAN_WORD_LENGTH}
              />
              <span className="sub">{t(($) => $.minigames.wordHint)}</span>
            </label>
          )}
          <SubmitError failure={scheduling.failure} />
          <button type="submit" disabled={!canSubmit}>
            {t(($) => $.minigames.schedule)}
          </button>
        </form>
      </section>
    </div>
  );
}
