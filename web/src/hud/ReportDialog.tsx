// Player, message, joke and post-it reporting dialog and context (#74, #978).
//
// `ReportProvider` mounts one modal `ReportDialog` for a game (live, finished, or replay) and exposes `useReportActions`
// so `MessageMenu`, `RoomLog`, `InspectPanel`, `DocumentDialog`, `EndScreen`, and `ReplayPage` can open it without threading props.
//
// Rules enforced here (and authoritatively on the server):
// - Reasons come from `REPORT_REASONS`, each with the code-of-conduct rules it covers (#290).
// - Note is capped at `MAX_REPORT_NOTE_LENGTH` (500) and NOT filtered client- or server-side.
// - Player reports include an optional Day & Cycle picker defaulting to "Not applicable" (`null`).
// - A joke or post-it report never says who wrote it: the reporter isn't told (#978).
// - No "ignore this player" option.
// - On success (including a silently dropped repeat), the reporter sees only "Report sent".

import { Dialog } from "@base-ui/react/dialog";
import {
  cycleToDayCycle,
  MAX_REPORT_NOTE_LENGTH,
  REPORT_REASON_RULES,
  REPORT_REASONS,
  type PlayerId,
  type ReportedText,
  type ReportReason,
  type ReportTargetBy,
  type SubmitReportRequest,
  type SubmitReportResponse,
} from "@mush2/shared";
import type { TFunction } from "i18next";
import { createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../account/api.ts";
import { showSuccess } from "../Toasts.tsx";
import { WARNING_ICON } from "../art/assets.ts";
import { CONDUCT_PATH } from "../conduct/path.ts";
import { DIALOG_LAYER } from "./backButton.ts";
import { FramedDialog } from "./FramedDialog.tsx";
import { Hint } from "./IconButton.tsx";
import "./reportDialog.css";

export interface ReportPlayerTarget {
  kind: "player";
  roomId: string;
  target: PlayerId;
  targetBy: ReportTargetBy;
  /** Display label (character / player name) shown in the dialog header. */
  label: string;
  /** Lowest 1-based cycle selectable in the optional Day & Cycle picker (defaults to 1). */
  minCycle?: number | undefined;
  /** Highest 1-based cycle selectable in the optional Day & Cycle picker. */
  maxCycle?: number | undefined;
  /** Cycles per day for formatting Day & Cycle options (defaults to 8). */
  cyclesPerDay?: number | undefined;
}

export interface ReportMessageTarget {
  kind: "message";
  roomId: string;
  channel: string;
  seq: number;
  /** Author character / player label shown in the dialog summary. */
  authorLabel: string;
  /** Plain preview of the cited message. */
  excerpt: string;
}

/** A joke in your log or a post-it you can see (#978). */
export interface ReportTextTarget {
  kind: "text";
  roomId: string;
  text: ReportedText;
  /** What it says. */
  excerpt: string;
}

export type ReportTarget = ReportPlayerTarget | ReportMessageTarget | ReportTextTarget;

export interface ReportActions {
  /** Whether a player (by body id in the view shown) may be reported here: false for your own seat. */
  canReportPlayer: (target: PlayerId) => boolean;
  reportPlayer: (target: Omit<ReportPlayerTarget, "kind" | "roomId"> & { roomId?: string }) => void;
  reportMessage?: (target: Omit<ReportMessageTarget, "kind" | "roomId"> & { roomId?: string }) => void;
  reportText?: (text: ReportedText, excerpt: string) => void;
}

const ReportContext = createContext<ReportActions | null>(null);

export function useReportActions(): ReportActions | null {
  return useContext(ReportContext);
}

/** The report icon beside a title: the inspect panel's name and a post-it's window. */
export function ReportIconButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Hint label={label}>
      <button type="button" className="title-icon" aria-label={label} onClick={onClick}>
        <img src={WARNING_ICON} alt="" />
      </button>
    </Hint>
  );
}

const RATE_LIMITED = 429;
type ReportFailure = Extract<SubmitReportResponse, { ok: false }>["reason"] | "network";

async function postReport(body: SubmitReportRequest): Promise<SubmitReportResponse> {
  const response = await api.api.reports.$post({ json: body });
  if ((response.status as number) === RATE_LIMITED) {
    try {
      const parsed = (await response.json()) as SubmitReportResponse;
      if (!parsed.ok && parsed.reason === "daily_limit") return parsed;
    } catch {
      // fall through to generic rate_limited
    }
    return { ok: false, reason: "rate_limited" };
  }
  return (await response.json()) as SubmitReportResponse;
}

/** Tells one target from another, so the form starts over for a new one. */
function keyOf(target: ReportTarget): string {
  if (target.kind === "player") return `p:${target.roomId}:${target.target}`;
  if (target.kind === "message") return `m:${target.roomId}:${target.channel}:${target.seq}`;
  return `t:${target.roomId}:${JSON.stringify(target.text)}`;
}

/** The request for `target`, with the form's reason, note and cycle. */
function requestFor(target: ReportTarget, reason: ReportReason, note: string, cycle: number | null): SubmitReportRequest {
  const form = { roomId: target.roomId, reason, ...(note.length > 0 && { note }) };
  switch (target.kind) {
    case "player":
      return { ...form, targetKind: "player", target: target.target, targetBy: target.targetBy, cycle };
    case "message":
      return { ...form, targetKind: "message", channel: target.channel, seq: target.seq };
    case "text":
      return { ...form, ...target.text };
  }
}

/**
 * Provides `useReportActions()` to a subtree and mounts the shared `ReportDialog`.
 */
export function ReportProvider({
  roomId,
  enabled = true,
  allowMessages = true,
  allowTexts = false,
  minCycle,
  maxCycle,
  resolvePlayerTarget,
  children,
}: {
  roomId?: string | undefined;
  enabled?: boolean;
  /** Whether message reporting is offered (true in live games; false in replays). */
  allowMessages?: boolean;
  /** Whether jokes and post-its can be reported: only in a running multiplayer game, from your own eyes (#978). */
  allowTexts?: boolean;
  /** Overrides the Day & Cycle picker's bounds (e.g. a replay's full game span instead of the current frame's cycle). */
  minCycle?: number | undefined;
  maxCycle?: number | undefined;
  /** Optional hook to remap a live `body` target to a `seat` target, or null when it can't be reported (e.g. own seat). */
  resolvePlayerTarget?: ((target: PlayerId, targetBy: ReportTargetBy) => { target: PlayerId; targetBy: ReportTargetBy } | null) | undefined;
  children: ReactNode;
}) {
  const [active, setActive] = useState<ReportTarget | null>(null);

  const reportPlayer = useCallback<ReportActions["reportPlayer"]>(
    (req) => {
      const resolvedRoom = req.roomId ?? roomId;
      if (!resolvedRoom) return;
      const mapped = resolvePlayerTarget ? resolvePlayerTarget(req.target, req.targetBy) : { target: req.target, targetBy: req.targetBy };
      if (!mapped) return;
      setActive({
        kind: "player",
        roomId: resolvedRoom,
        target: mapped.target,
        targetBy: mapped.targetBy,
        label: req.label,
        minCycle: minCycle ?? req.minCycle,
        maxCycle: maxCycle ?? req.maxCycle,
        cyclesPerDay: req.cyclesPerDay,
      });
    },
    [roomId, minCycle, maxCycle, resolvePlayerTarget],
  );

  const reportMessage = useCallback<NonNullable<ReportActions["reportMessage"]>>(
    (req) => {
      const resolvedRoom = req.roomId ?? roomId;
      if (!resolvedRoom) return;
      setActive({
        kind: "message",
        roomId: resolvedRoom,
        channel: req.channel,
        seq: req.seq,
        authorLabel: req.authorLabel,
        excerpt: req.excerpt,
      });
    },
    [roomId],
  );

  const reportText = useCallback<NonNullable<ReportActions["reportText"]>>(
    (text, excerpt) => {
      if (roomId) setActive({ kind: "text", roomId, text, excerpt });
    },
    [roomId],
  );

  const canReportPlayer = useCallback(
    (target: PlayerId) => !resolvePlayerTarget || resolvePlayerTarget(target, "body") !== null,
    [resolvePlayerTarget],
  );

  const value = useMemo<ReportActions | null>(
    () =>
      enabled
        ? { canReportPlayer, reportPlayer, ...(allowMessages && { reportMessage }), ...(allowTexts && { reportText }) }
        : null,
    [enabled, allowMessages, allowTexts, canReportPlayer, reportPlayer, reportMessage, reportText],
  );

  return (
    <ReportContext.Provider value={value}>
      {children}
      <ReportDialog target={active} open={active !== null} onOpenChange={(open) => !open && setActive(null)} />
    </ReportContext.Provider>
  );
}

/** The code-of-conduct rules a reason covers, by number; nothing for "Other". */
function ReasonRulesNote({ reason }: { reason: ReportReason }) {
  const { t } = useTranslation();
  const covered = REPORT_REASON_RULES[reason];
  if (covered === null) return null;
  const text =
    "section" in covered
      ? t(($) => $.report.section, { section: covered.section })
      : t(($) => $.report.rules, { count: covered.rules.length, rules: covered.rules.join(", ") });
  return <span className="sub">{text}</span>;
}

/** The dialog's title, and the line saying what is reported. */
function reportWording(t: TFunction, target: ReportTarget): { heading: string; summary: string } {
  if (target.kind === "player") {
    return { heading: t(($) => $.report.titlePlayer), summary: t(($) => $.report.reportingPlayer, { name: target.label }) };
  }
  if (target.kind === "message") {
    return { heading: t(($) => $.report.titleMessage), summary: t(($) => $.report.reportingMessage, { name: target.authorLabel }) };
  }
  if (target.text.targetKind === "joke") {
    return { heading: t(($) => $.report.titleJoke), summary: t(($) => $.report.reportingJoke) };
  }
  return { heading: t(($) => $.report.titlePostIt), summary: t(($) => $.report.reportingPostIt) };
}

export function ReportDialog({
  target,
  open,
  onOpenChange,
}: {
  target: ReportTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [note, setNote] = useState("");
  const [cycle, setCycle] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReportFailure | null>(null);
  const [lastKey, setLastKey] = useState<string | null>(null);
  const requestId = useRef(0);

  const targetKey = target ? keyOf(target) : null;
  if (targetKey !== lastKey) {
    setLastKey(targetKey);
    setReason("harassment");
    setNote("");
    setCycle("");
    setError(null);
    setBusy(false);
  }

  // Invalidate any in-flight submission if the dialog closes, switches targets, or unmounts.
  useEffect(() => {
    if (!open && !targetKey) return;
    return () => {
      requestId.current += 1;
    };
  }, [open, targetKey]);

  const fmt = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);

  const cycleOptions = useMemo(() => {
    if (!target || target.kind !== "player" || !target.maxCycle || target.maxCycle < 1) return [];
    const perDay = target.cyclesPerDay ?? 8;
    const start = Math.max(1, target.minCycle ?? 1);
    const list: { value: number; day: number; cycleOfDay: number }[] = [];
    for (let c = start; c <= target.maxCycle; c++) {
      const { day, cycleOfDay } = cycleToDayCycle(c, perDay);
      list.push({ value: c, day, cycleOfDay });
    }
    return list;
  }, [target]);

  if (!target) return null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const body = requestFor(target, reason, note.trim(), cycle === "" ? null : Number(cycle));

    const reqId = ++requestId.current;
    postReport(body)
      .then(
        (res) => {
          if (requestId.current !== reqId) return;
          if (res.ok) {
            onOpenChange(false);
            showSuccess(t(($) => $.report.sent));
          } else {
            setError(res.reason);
          }
        },
        () => {
          if (requestId.current !== reqId) return;
          setError("network");
        },
      )
      .finally(() => {
        if (requestId.current === reqId) setBusy(false);
      });
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
  };

  const { heading, summary } = reportWording(t, target);
  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <FramedDialog
        className="report-dialog"
        backdropClassName="report-dialog-backdrop"
        backLayer={DIALOG_LAYER.confirm}
        heading={heading}
        closeLabel={t(($) => $.terminal.close)}
      >
          <Dialog.Description className="sub report-target-summary">
            {summary}
          </Dialog.Description>
          {target.kind !== "player" && <blockquote className="report-excerpt">{target.excerpt}</blockquote>}

          <form className="report-form" onSubmit={submit}>
            <fieldset className="report-reasons">
              <legend className="field-label">{t(($) => $.report.reasonLabel)}</legend>
              {REPORT_REASONS.map((r) => (
                <label key={r} className="report-reason-option">
                  <input
                    type="radio"
                    name="report-reason"
                    value={r}
                    checked={reason === r}
                    disabled={busy}
                    onChange={() => {
                      setReason(r);
                      if (error) setError(null);
                    }}
                  />
                  <span>
                    {t(($) => $.report.reasons[r])} <ReasonRulesNote reason={r} />
                  </span>
                </label>
              ))}
            </fieldset>
            <a className="report-conduct-link" href={CONDUCT_PATH} target="_blank" rel="noopener noreferrer">
              {t(($) => $.report.conductLink)}
            </a>

            {target.kind === "player" && cycleOptions.length > 0 && (
              <label className="field report-cycle-field">
                <span className="field-label">{t(($) => $.report.cycleLabel)}</span>
                <select
                  className="report-cycle-select"
                  value={cycle}
                  disabled={busy}
                  onChange={(e) => setCycle(e.target.value)}
                >
                  <option value="">{t(($) => $.report.cycleNotApplicable)}</option>
                  {cycleOptions.map((o) => (
                    <option key={o.value} value={String(o.value)}>
                      {t(($) => $.report.cycleOption, { day: fmt.format(o.day), cycle: fmt.format(o.cycleOfDay) })}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="field report-note-field">
              <span className="field-label">{t(($) => $.report.noteLabel)}</span>
              <textarea
                className="report-note-input"
                value={note}
                maxLength={MAX_REPORT_NOTE_LENGTH}
                rows={4}
                disabled={busy}
                placeholder={t(($) => $.report.notePlaceholder)}
                onChange={(e) => {
                  setNote(e.target.value.slice(0, MAX_REPORT_NOTE_LENGTH));
                  if (error) setError(null);
                }}
              />
              <span className="sub report-note-counter">
                {t(($) => $.report.noteCount, {
                  used: fmt.format(note.length),
                  max: fmt.format(MAX_REPORT_NOTE_LENGTH),
                })}
              </span>
            </label>

            {error && (
              <p className="form-error" role="alert">
                {t(($) => $.report.errors[error])}
              </p>
            )}

            <div className="report-actions">
              <button type="button" disabled={busy} onClick={() => onOpenChange(false)}>
                {t(($) => $.report.cancel)}
              </button>
              <button type="submit" className="warning" disabled={busy}>
                {t(($) => (busy ? $.report.sending : $.report.submit))}
              </button>
            </div>
          </form>
      </FramedDialog>
    </Dialog.Root>
  );
}
