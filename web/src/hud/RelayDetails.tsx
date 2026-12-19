import { Popover } from "@base-ui/react/popover";
import type { PlayerView, RelayTargetView, ResearchBatchView } from "@mush2/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { bustIcon } from "../art/assets.ts";

/** A work button's text with the gain if you contribute now (relay tokens, docs/plans/archive/relay-tokens.md): "Progress +6-9%". */
export function withGain(t: TFunction, action: string, gain: RelayTargetView["gain"] | undefined): string {
  if (!gain) return action;
  const text = gain.min === gain.max ? t("relay.gainOne", { min: gain.min }) : t("relay.gain", { min: gain.min, max: gain.max });
  return t("relay.withGain", { action, gain: text });
}

/**
 * A work button's tooltip text: the progress it adds (from the view's `gain`) and, when the action can fail, its chance
 * of failing; then `extra` (a caller's own note). Undefined when there is nothing to say.
 */
export function gainHint(t: TFunction, gain: RelayTargetView["gain"] | undefined, chance: number, extra?: string): string | undefined {
  const lines = [
    gain && t("relay.gainHint", { gain: gain.min === gain.max ? t("relay.gainOne", { min: gain.min }) : t("relay.gain", { min: gain.min, max: gain.max }) }),
    chance < 1 && t("relay.failChance", { percent: Math.round((1 - chance) * 100) }),
    extra,
  ].filter((line): line is string => typeof line === "string" && line !== "");
  return lines.length ? lines.join(" ") : undefined;
}

/**
 * Under a target's progress bar: the work held back only for lack of other contributors, and its tokens (who made each
 * and what it is worth now, as a floppy-disk chip with their bust, plus its relay penalty when it has one), in the order
 * they were made. A research shows only its pending samples as chips, and each verified batch as one compact chip that
 * opens its details (#722). Only the view's own numbers; nothing is computed here.
 */
export function RelayDetails({ target, view }: { target: RelayTargetView | undefined; view: PlayerView }) {
  const { t } = useTranslation();
  const names = useNames();
  if (!target) return null;
  const characterOf = (id: string) => [view.you, ...view.players].find((p) => p.id === id)?.character;
  const who = (id: string) => {
    const character = characterOf(id);
    return { character, name: character ? names.character(character) : t("relay.unknown") };
  };
  return (
    <>
      {target.waiting > 0 && <p className="relay-waiting">{t("relay.waiting", { percent: target.waiting })}</p>}
      {target.batches && target.batches.length > 0 && (
        <ul className="relay-batches" aria-label={t("relay.batches")}>
          {target.batches.map((batch) => (
            <li key={batch.number}>
              <BatchChip batch={batch} who={who} />
            </li>
          ))}
        </ul>
      )}
      {target.tokens.length > 0 && (
        // A research's tokens are samples, and the pending ones are marked until their assay (docs/plans/archive/research-sabotage.md).
        <ul className="relay-tokens" aria-label={target.pending !== undefined ? t("relay.samples") : t("relay.tokens")}>
          {target.tokens.map((token, i) => {
            const { character, name } = who(token.by);
            const label = token.pending
              ? token.penalty
                ? t("relay.tokenPenalty", { name, percent: token.value, penalty: token.penalty })
                : t("relay.tokenPending", { name, percent: token.value })
              : t("relay.token", { name, percent: token.value });
            return (
              // Tokens are only ever appended, so the index is a stable key.
              <li key={i} className={token.pending ? "relay-token-pending" : undefined} aria-label={label}>
                <img src={bustIcon(character)} alt="" />
                <span aria-hidden="true">{t("research.percent", { percent: token.value })}</span>
                {token.penalty ? (
                  <span className="relay-penalty" aria-hidden="true">
                    {t("relay.penalty", { penalty: token.penalty })}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/**
 * One verified batch as a chip ("Assay 2 · 19%") that opens, on tap, click or from the keyboard, its assay's day and
 * cycle, its verified samples (who, value, penalty) and whose samples spoiled (never why). Batch 0, the samples verified
 * before batches existed, has no date and no spoil record.
 */
function BatchChip({ batch, who }: { batch: ResearchBatchView; who: (id: string) => { character: Parameters<typeof bustIcon>[0]; name: string } }) {
  const { t } = useTranslation();
  const label = batch.number === 0 ? t("relay.batchEarlier", { percent: batch.percent }) : t("relay.batch", { number: batch.number, percent: batch.percent });
  return (
    <Popover.Root>
      <Popover.Trigger className="relay-batch">{label}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} collisionPadding={8}>
          <Popover.Popup className="tooltip resource-card entry-card">
            <strong>{label}</strong>
            {batch.at && <p>{t("relay.batchAt", { day: batch.at.day, cycle: batch.at.cycle })}</p>}
            {batch.tokens.length > 0 && (
              <>
                <p className="entry-list-label">{t("relay.batchVerified")}</p>
                <ul className="entry-list">
                  {batch.tokens.map((token, i) => {
                    const { character, name } = who(token.by);
                    return (
                      <li key={i}>
                        <img src={bustIcon(character)} alt="" />
                        {token.penalty
                          ? t("relay.batchTokenPenalty", { name, percent: token.value, penalty: token.penalty })
                          : t("relay.batchToken", { name, percent: token.value })}
                      </li>
                    );
                  })}
                </ul>
                <p className="entry-flavor">{t("relay.rollNote")}</p>
              </>
            )}
            {batch.spoiled.length > 0 && (
              <>
                <p className="entry-list-label">{t("relay.batchSpoiled")}</p>
                <ul className="entry-list">
                  {batch.spoiled.map((sample, i) => {
                    const { character, name } = who(sample.by);
                    return (
                      <li key={i}>
                        <img src={bustIcon(character)} alt="" />
                        {name}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
