import { Popover } from "@base-ui/react/popover";
import type { PlayerView, RelayTargetView, ResearchBatchView, RoomId } from "@mush2/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { ArtImg } from "../art/ArtImg.tsx";
import { bustIcon, NERON_ICON, TAB_ICONS } from "../art/assets.ts";

/** A gain range: "+6–9%", or "+6%" when it is a single value. */
export function gainText(t: TFunction, gain: RelayTargetView["gain"]): string {
  return gain.min === gain.max ? t(($) => $.relay.gainOne, { min: gain.min }) : t(($) => $.relay.gain, { min: gain.min, max: gain.max });
}

/** What contributing now would add, and whether your repeat penalty lowers it. */
export type Contribution = Pick<RelayTargetView, "gain" | "penalized">;

/** A work button's badge (Progress, PILGRED's Repair): its gain, red when your repeat penalty would apply. */
export function gainBadge(t: TFunction, target: Contribution | undefined): { text: string; penalty?: string | undefined } | undefined {
  return target && { text: gainText(t, target.gain), penalty: target.penalized && t(($) => $.relay.gainPenalized) };
}

/**
 * A work button's tooltip text: the progress it adds (from the view's `gain`) and, when the action can fail, its chance
 * of failing; then `extra` (a caller's own note). Undefined when there is nothing to say.
 */
export function gainHint(t: TFunction, gain: RelayTargetView["gain"] | undefined, chance: number, extra?: string | false): string | undefined {
  const lines = [
    gain && t(($) => $.relay.gainHint, { gain: gainText(t, gain) }),
    chance < 1 && t(($) => $.relay.failChance, { percent: Math.round((1 - chance) * 100) }),
    extra,
  ].filter((line): line is string => typeof line === "string" && line !== "");
  return lines.length ? lines.join(" ") : undefined;
}

/** How much of a project's progress comes from its open session, as the view gives it: the striped part of its bar (#831). */
export function openSessionShare(target: RelayTargetView | undefined): number {
  return (target?.sessions ?? []).filter((s) => s.status === "open").reduce((n, s) => n + s.percent, 0);
}

/**
 * A target's tokens (who made each and what it is worth now, as a floppy-disk chip with their
 * bust that opens its details), in the order they were made. A research shows only its pending samples as chips, and
 * each verified batch as one chip that opens its details (#722). The chips stay on one line, which scrolls sideways. A NERON project (#831) shows each ended session as one chip and its open session's tokens
 * as the rest, then whether your session is paused, what the session holds back, and an older game's contributions still
 * waiting for the project's next session. PILGRED shows each finished repair stage as one chip, then the current stage's
 * repairs. Only the view's own numbers; nothing is computed here.
 * `chipsOnly` leaves the two lines out, for a project tile's panel: its tile shows them (`RelayLines`).
 */
export function RelayDetails({ target, view, chipsOnly = false }: { target: RelayTargetView | undefined; view: PlayerView; chipsOnly?: boolean }) {
  const { t } = useTranslation();
  const names = useNames();
  if (!target) return null;
  const characterOf = (id: string) => [view.you, ...view.players].find((p) => p.id === id)?.character;
  const who = (id: string) => {
    const character = characterOf(id);
    const unknown = t(($) => $.relay.unknown);
    return { character, name: character ? names.character(character) : unknown, given: character ? names.characterGiven(character) : unknown };
  };
  const kind: BatchKind = target.sessions !== undefined ? "session" : target.pending !== undefined ? "assay" : "stage";
  const sessions = target.sessions ?? [];
  const waitingTokens = target.waitingTokens ?? [];
  const row = (
    <div className="relay-row">
      {target.batches && target.batches.length > 0 && (
        <ul className="relay-batches" aria-label={t(($) => $.relay[BATCH_LISTS[kind]])}>
          {target.batches.map((batch) => (
            <li key={batch.number}>
              <BatchChip batch={batch} who={who} kind={kind} />
            </li>
          ))}
        </ul>
      )}
      {sessions.map((session) => session.tokens.length > 0 && (
        // At most one session per room.
        <TokenList key={session.room} label={t(($) => $.relay.sessionTokens)} tokens={session.tokens} who={who} />
      ))}
      {target.tokens.length > 0 && (
        // A research's tokens are samples, and the pending ones are marked until their assay (docs/plans/archive/research-sabotage.md).
        <TokenList label={target.pending !== undefined ? t(($) => $.relay.samples) : t(($) => $.relay.tokens)} tokens={target.tokens} who={who} />
      )}
    </div>
  );
  if (sessions.length === 0 && waitingTokens.length === 0) return row;
  return (
    <>
      {row}
      {!chipsOnly && <RelayLines target={target} />}
      {waitingTokens.length > 0 && (
        <div className="relay-waiting">
          <div className="relay-row">
            <TokenList label={t(($) => $.relay.waitingTokens)} tokens={waitingTokens} who={who} />
          </div>
        </div>
      )}
    </>
  );
}

/** A NERON project's status lines (#831): whether your session is paused, and what its open session holds back. */
export function RelayLines({ target }: { target: RelayTargetView }) {
  const { t } = useTranslation();
  const sessions = target.sessions ?? [];
  // Nobody can join a paused session until its owner reopens it, so only an open one says what others would win back.
  const heldBack = sessions.some((s) => s.status === "open") ? target.waiting : 0;
  return (
    <>
      {sessions.some((s) => s.status === "paused") && <p className="relay-line">{t(($) => $.relay.sessionPaused)}</p>}
      {heldBack > 0 && <p className="relay-line">{t(($) => $.relay.heldBack, { percent: heldBack })}</p>}
    </>
  );
}

/** Whether a target has any chip to show in `RelayDetails`. */
export function hasContributions(target: RelayTargetView | undefined): target is RelayTargetView {
  return !!target && [target.tokens, target.batches, target.sessions, target.waitingTokens].some((list) => list && list.length > 0);
}

/** A token as a chip shows it: a waiting one (#831) has the `room` it was made in. */
type ChipToken = { by: string; value: number; penalty?: number; pending?: true; day?: number; room?: RoomId };

function TokenList({ label, tokens, who }: { label: string; tokens: readonly ChipToken[]; who: Who }) {
  return (
    <ul className="relay-tokens" aria-label={label}>
      {tokens.map((token, i) => (
        // Tokens are only ever appended, so the index is a stable key.
        <li key={i}>
          <TokenChip token={token} who={who} />
        </li>
      ))}
    </ul>
  );
}

/** What a batch chip stands for: a research's assay, a NERON project's ended session or a finished PILGRED repair stage. */
type BatchKind = "assay" | "session" | "stage";
const BATCH_LISTS = { assay: "batches", session: "endedSessions", stage: "stages" } as const;
const BATCH_ICONS: Record<BatchKind, string> = { assay: TAB_ICONS.research, session: NERON_ICON, stage: TAB_ICONS.pilgred };

type Who = (id: string) => { character: Parameters<typeof bustIcon>[0]; name: string; given: string };

/**
 * One token as a chip: the contributor's bust over its value as a badge (info, or danger when it has a relay penalty),
 * with a striped edge while it waits for its assay, or (a project's) for a session, its value then what it would be worth. It
 * opens, on tap, click or from the keyboard, who made it and its value, where (a waiting one) and the day it was made
 * (when recorded), its penalty and whether it is pending or waiting.
 */
function TokenChip({ token, who }: { token: ChipToken; who: Who }) {
  const { t } = useTranslation();
  const names = useNames();
  const { character, name } = who(token.by);
  const { value: percent, penalty } = token;
  const waiting = token.room !== undefined;
  const label =
    waiting
      ? penalty
        ? t(($) => $.relay.waitingTokenPenalty, { name, percent, penalty })
        : t(($) => $.relay.waitingToken, { name, percent })
      : token.pending
        ? penalty
          ? t(($) => $.relay.tokenPenalty, { name, percent, penalty })
          : t(($) => $.relay.tokenPending, { name, percent })
        : penalty
          ? t(($) => $.relay.batchTokenPenalty, { name, percent, penalty })
          : t(($) => $.relay.token, { name, percent });
  return (
    <Popover.Root>
      <Popover.Trigger className={token.pending || waiting ? "relay-chip pending" : "relay-chip"} aria-label={label}>
        <img src={bustIcon(character)} alt="" />
        <span className={penalty ? "relay-badge danger" : "relay-badge"} aria-hidden="true">
          {t(($) => $.research.percent, { percent })}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} collisionPadding={8}>
          <Popover.Popup className="tooltip resource-card entry-card">
            <strong>{t(($) => $.relay.token, { name, percent })}</strong>
            {token.room && <p>{names.room(token.room)}</p>}
            {token.day !== undefined && <p>{t(($) => $.relay.tokenDay, { day: token.day })}</p>}
            {penalty ? <p>{t(($) => $.relay.tokenPenaltyLine, { penalty })}</p> : null}
            {waiting && <p>{t(($) => $.relay.waitingNote)}</p>}
            {token.pending && <p>{t(($) => $.relay.tokenPendingLine)}</p>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * One verified batch as a chip shaped like a sample's, with the solid verified edge and the research icon in place of a
 * bust over its percent as a badge (info, or warning when any of its samples spoiled), that opens, on tap, click or from the keyboard, its assay's day and
 * cycle, its verified samples (who, value, penalty) and whose samples spoiled (never why). Batch 0, the samples verified
 * before batches existed, has no date and no spoil record. A NERON project's ended session (`project`) is the same chip
 * with NERON's icon: when it was last contributed to, and its contributions. A finished PILGRED stage is too, with
 * PILGRED's icon: when it was reached, and its repairs.
 */
function BatchChip({ batch, who, kind }: { batch: ResearchBatchView; who: Who; kind: BatchKind }) {
  const { t } = useTranslation();
  const label = kind !== "assay"
    ? t(($) => (kind === "session" ? $.relay.endedSession : $.relay.stage), { number: batch.number, percent: batch.percent })
    : batch.number === 0 ? t(($) => $.relay.batchEarlier, { percent: batch.percent }) : t(($) => $.relay.batch, { number: batch.number, percent: batch.percent });
  return (
    <Popover.Root>
      <Popover.Trigger className="relay-chip verified" aria-label={label}>
        <ArtImg src={BATCH_ICONS[kind]} fit="center" alt="" />
        <span className={batch.spoiled.length > 0 ? "relay-badge warning" : "relay-badge"} aria-hidden="true">
          {t(($) => $.research.percent, { percent: batch.percent })}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} collisionPadding={8}>
          <Popover.Popup className="tooltip resource-card entry-card">
            <strong>{label}</strong>
            {batch.at && <p>{t(($) => $.relay.batchAt, { day: batch.at.day, cycle: batch.at.cycle })}</p>}
            {batch.tokens.length > 0 && (
              <>
                <p className="entry-list-label">{kind === "assay" ? t(($) => $.relay.batchVerified) : t(($) => $.relay.tokens)}</p>
                <ul className="entry-list">
                  {batch.tokens.map((token, i) => {
                    const { character, name } = who(token.by);
                    return (
                      <li key={i}>
                        <img src={bustIcon(character)} alt="" />
                        {token.penalty
                          ? t(($) => $.relay.batchTokenPenalty, { name, percent: token.value, penalty: token.penalty })
                          : t(($) => $.relay.batchToken, { name, percent: token.value })}
                      </li>
                    );
                  })}
                </ul>
                <p className="entry-flavor">{t(($) => $.relay.rollNote)}</p>
              </>
            )}
            {batch.spoiled.length > 0 && (
              <>
                <p className="entry-list-label">{t(($) => $.relay.batchSpoiled)}</p>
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
