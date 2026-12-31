// A finished game's disqualifications for staff (#663), at /staff/games (find a game by its ID) and /staff/games/<id>
// (`GET /api/staff/games/<id>/disqualifications`, audited): disqualify the whole game or chosen players, and reverse
// either. Players are told only of their own; the whole game's shows on its public pages. The server checks the
// permission and the rank again.

import {
  MAX_SANCTION_TEXT_LENGTH,
  type StaffDisqualification,
  type StaffGameRecord,
  type StaffGameResponse,
  type StaffReverseDisqualificationResponse,
} from "@mush2/shared";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { useNames } from "../i18n/names.ts";
import { formatTime, ruleName } from "../sanctions/text.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";
import { DisqualifyForm, type DisqualifyFailure } from "./DisqualifyForm.tsx";
import "./disqualify.css";

const RATE_LIMITED = 429;

async function fetchGame(id: string, signal: AbortSignal): Promise<StaffGameResponse> {
  const response = await api.api.staff.games[":id"].disqualifications.$get({ param: { id } }, { init: { signal } });
  throwIfRateLimited(response);
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffGameResponse;
}

async function postReverse(id: number, reason: string): Promise<StaffReverseDisqualificationResponse> {
  const json = reason ? { reason } : {};
  const response = await api.api.staff.disqualifications[":id"].reverse.$post({ param: { id: String(id) }, json });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffReverseDisqualificationResponse;
}

export function StaffGame({ canViewPlayers }: { canViewPlayers: boolean }) {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [text, setText] = useState(id);
  useEffect(() => setText(id), [id]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (trimmed) void navigate(`/staff/games/${encodeURIComponent(trimmed)}`);
  };

  return (
    <>
      <form className="staff-card staff-player-search" onSubmit={submit} role="search">
        <label className="field">
          <span className="field-label">{t(($) => $.staff.games.idLabel)}</span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={64}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            required
          />
        </label>
        <p className="sub">{t(($) => $.staff.games.idHint)}</p>
        <button type="submit" disabled={!text.trim()}>
          {t(($) => $.staff.games.open)}
        </button>
      </form>
      {id && <LoadedGame key={id} id={id} canViewPlayers={canViewPlayers} />}
    </>
  );
}

function LoadedGame({ id, canViewPlayers }: { id: string; canViewPlayers: boolean }) {
  const { t } = useTranslation();
  const load = useLoad((signal) => fetchGame(id, signal), [id]);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <>
      {notice && (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      )}
      <LoadedView state={load} loading={t(($) => $.staff.games.loading)} error={t(($) => $.staff.games.loadError)}>
        {(answer, reload) => {
          if (!answer.ok) return <p role="alert">{t(($) => $.staff.games.errors[answer.reason])}</p>;
          const changed = (text: string) => {
            setNotice(text);
            reload();
          };
          return (
            <GameRecord
              // The form starts over once what is disqualified has changed.
              key={answer.game.disqualifications.map((d) => `${d.id}:${d.reversedAt}`).join()}
              game={answer.game}
              canViewPlayers={canViewPlayers}
              onDisqualified={() => changed(t(($) => $.staff.games.done))}
              onReversed={() => changed(t(($) => $.staff.games.reversed))}
            />
          );
        }}
      </LoadedView>
    </>
  );
}

function GameRecord({
  game,
  canViewPlayers,
  onDisqualified,
  onReversed,
}: {
  game: StaffGameRecord;
  canViewPlayers: boolean;
  onDisqualified: () => void;
  onReversed: () => void;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  // Nothing chosen at first, so the whole game is never one click away.
  const [scope, setScope] = useState<"game" | "players" | null>(null);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const active = game.disqualifications.filter((d) => d.reversedAt === null);
  const gameIsOut = active.some((d) => d.seat === null);
  const seatsOut = new Set(active.map((d) => d.seat));
  const outrankedAccounts = new Set(game.players.filter((p) => p.outranked).map((p) => p.accountId));
  const nameOf = (accountId: string) => game.names[accountId] ?? accountId;

  // A player's disqualification links only to their own sanction, so several players at once have none to offer.
  const pickedAccounts = game.players.filter((p) => picked.includes(p.seat)).map((p) => p.accountId);
  const linkable = game.sanctions.filter((s) => scope === "game" || (pickedAccounts.length === 1 && pickedAccounts[0] === s.accountId));
  const path = encodeURIComponent(game.roomId);
  const toggle = (seat: string, on: boolean) => setPicked(on ? [...picked, seat] : picked.filter((s) => s !== seat));

  return (
    <div className="staff-dossier">
      <section className="staff-card" aria-labelledby="staff-game">
        <h2 id="staff-game">{t(($) => $.staff.players.inGame, { roomId: game.roomId })}</h2>
        <p className="sub">{t(($) => $.staff.ships.endedAt, { date: formatTime(i18n.resolvedLanguage, game.endedAt) })}</p>
        <p className="staff-ship-meta">
          <Link to={`/games/${path}`}>{t(($) => $.staff.games.page)}</Link>
          <Link to={`/replay/${path}`}>{t(($) => $.staff.ships.watchReplay)}</Link>
        </p>
        {gameIsOut && <p className="staff-highlight">{t(($) => $.staff.games.gameDone)}</p>}
      </section>

      <section className="staff-card" aria-labelledby="staff-game-form">
        <h2 id="staff-game-form">{t(($) => $.staff.games.disqualify)}</h2>
        <fieldset className="field">
          <legend className="field-label">{t(($) => $.staff.games.scope)}</legend>
          {(["game", "players"] as const).map((s) => (
            <label key={s} className="staff-audit-check">
              <input type="radio" name="disqualify-scope" checked={scope === s} onChange={() => setScope(s)} />
              {t(($) => $.staff.games.scopes[s])}
            </label>
          ))}
        </fieldset>
        {scope && <p className="sub">{t(($) => (scope === "game" ? $.staff.games.gameEffect : $.staff.games.playersEffect))}</p>}
        {scope === "players" && (
          <fieldset className="field">
            <legend className="field-label">{t(($) => $.staff.games.players)}</legend>
            {game.players.length === 0 && <p>{t(($) => $.staff.games.noPlayers)}</p>}
            {game.players.map((p) => {
              const isOut = seatsOut.has(p.seat);
              return (
                <label key={p.seat} className="staff-audit-check">
                  <input
                    type="checkbox"
                    checked={picked.includes(p.seat)}
                    disabled={isOut || p.outranked}
                    onChange={(e) => toggle(p.seat, e.target.checked)}
                  />
                  <span>
                    {`${nameOf(p.accountId)} · ${names.character(p.character)}`}
                    {isOut && ` · ${t(($) => $.staff.games.alreadyOut)}`}
                    {!isOut && p.outranked && ` · ${t(($) => $.staff.games.errors.outranked)}`}
                  </span>
                </label>
              );
            })}
          </fieldset>
        )}
        {scope && (
          <DisqualifyForm
            roomId={game.roomId}
            seats={scope === "players" ? [...picked] : undefined}
            sanctions={linkable.map((s) => ({ ...s, name: nameOf(s.accountId) }))}
            blocked={scope === "game" ? gameIsOut : picked.length === 0}
            onDone={onDisqualified}
          />
        )}
      </section>

      <section aria-labelledby="staff-game-list">
        <h2 id="staff-game-list">{t(($) => $.staff.players.disqualificationsTitle)}</h2>
        {game.disqualifications.length === 0 ? (
          <p className="sub">{t(($) => $.staff.games.none)}</p>
        ) : (
          <ul className="staff-list">
            {game.disqualifications.map((d) => (
              <DisqualificationRow
                key={d.id}
                disqualification={d}
                nameOf={nameOf}
                canViewPlayers={canViewPlayers}
                isRetiredShip={game.retired && d.seat === null}
                outranked={d.accountId !== null && outrankedAccounts.has(d.accountId)}
                onReversed={onReversed}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DisqualificationRow({
  disqualification: d,
  nameOf,
  canViewPlayers,
  isRetiredShip,
  outranked,
  onReversed,
}: {
  disqualification: StaffDisqualification;
  nameOf: (accountId: string) => string;
  canViewPlayers: boolean;
  /** The whole game of a ship staff retired: it can't be reversed. */
  isRetiredShip: boolean;
  /** The player ranks at or above the reader. */
  outranked: boolean;
  onReversed: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DisqualifyFailure | null>(null);
  const isActive = d.reversedAt === null;
  const canReverse = isActive && !isRetiredShip && !outranked;
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const staffName = (id: string | null) => (id === null ? t(($) => $.staff.players.operator) : nameOf(id));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(null);
    postReverse(d.id, reason.trim())
      .then(
        (r) => {
          if (r.ok) onReversed();
          else setFailure(r.reason);
        },
        () => setFailure("network"),
      )
      .finally(() => setBusy(false));
  };
  let subject = <strong>{t(($) => $.staff.games.scopes.game)}</strong>;
  if (d.seat !== null) {
    const name = d.accountId === null ? t(($) => $.staff.games.deletedAccount) : nameOf(d.accountId);
    const isLinked = canViewPlayers && d.accountId !== null;
    subject = <strong>{isLinked ? <Link to={`/staff/players/${encodeURIComponent(d.accountId!)}`}>{name}</Link> : name}</strong>;
  }
  return (
    <li className={isActive ? "staff-card staff-row" : "staff-card staff-row staff-sanction-inactive"}>
      <div className="staff-who">{subject}</div>
      <p className="sub">{t(($) => $.staff.players.issuedBy, { name: staffName(d.issuedBy), time: time(d.issuedAt) })}</p>
      {d.ruleCode && <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, d.ruleCode) })}</p>}
      {d.reason && <p className="standing-reason">{t(($) => $.sanctions.reason, { reason: d.reason })}</p>}
      {d.sanctionId !== null && <p className="sub">{t(($) => $.staff.games.linkedTo, { id: d.sanctionId })}</p>}
      {d.reversedAt !== null && <p>{t(($) => $.staff.players.reversedBy, { name: staffName(d.reversedBy), time: time(d.reversedAt) })}</p>}
      {d.reverseReason && <p>{t(($) => $.staff.games.reverseReasonLine, { reason: d.reverseReason })}</p>}
      {isActive && isRetiredShip && <p className="sub">{t(($) => $.staff.games.errors.retired_ship)}</p>}
      {failure && (
        <p className="form-error" role="alert">
          {t(($) => $.staff.games.errors[failure])}
        </p>
      )}
      {canReverse && !open && (
        <button type="button" className="warning staff-revoke" onClick={() => setOpen(true)}>
          {t(($) => $.staff.games.reverse)}
        </button>
      )}
      {canReverse && open && (
        <form className="staff-revoke-form" onSubmit={submit}>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.reasonOptional)}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} autoComplete="off" />
          </label>
          <div className="staff-buttons">
            <button type="submit" className="warning" disabled={busy}>
              {t(($) => $.staff.games.reverse)}
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              {t(($) => $.staff.cancel)}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
