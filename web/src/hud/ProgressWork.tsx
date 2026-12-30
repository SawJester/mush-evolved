// The progress bars and the work buttons that fill them, shared by the research lab, NERON's core, PILGRED and the Com
// center's NERON update, so they all look and read alike.

import { Popover } from "@base-ui/react/popover";
import type { Action, ActionOption, PlayerView } from "@mush2/shared";
import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./ActionButton.tsx";
import { ActionLabel } from "./ActionLabel.tsx";
import { type Contribution, gainBadge } from "./RelayDetails.tsx";
import "./settings.css";

/**
 * Each segment's share of a bar split at `marks` (research's assay marks, PILGRED's stages): how much of it is filled (`--value`) and how
 * much of it is pending samples (`--pending`, drawn right after the fill), each 0 to 1 of that segment. Each is as wide
 * as the span it covers (`flexGrow`), so the marks needn't be evenly spaced.
 */
function segmentStyles(marks: readonly number[], percent: number, pending: number): CSSProperties[] {
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  return marks.map((hi, i) => {
    const lo = i === 0 ? 0 : marks[i - 1]!;
    const span = hi - lo;
    const value = clamp((percent - lo) / span);
    const pend = clamp((Math.min(percent + pending, hi) - Math.max(percent, lo)) / span);
    return { "--value": value, "--pending": pend, flexGrow: span } as CSSProperties;
  });
}

/**
 * A research or project's progress bar. With a striped part (samples pending their assay, or a project's open session),
 * the bar is the trigger for a tooltip saying how much it is (hover, focus or tap), so the percent on it stays short. With `segments` it is a row
 * of separate bars with a hairline gap between them (one per mark), still one progressbar to assistive tech.
 */
function ProgressBar({
  label,
  percent,
  complete,
  pending,
  style,
  segments,
}: {
  label: string;
  percent: number;
  complete: number;
  pending: string | undefined;
  style: CSSProperties;
  segments?: CSSProperties[] | undefined;
}) {
  const className = segments ? "progress-segments" : "kit-progress neron";
  const children = segments?.map((segment, i) => <div key={i} className="kit-progress neron" style={segment} />);
  if (!pending)
    return (
      <div className={className} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={complete} aria-valuenow={percent} style={segments ? undefined : style}>
        {children}
      </div>
    );
  return (
    <Popover.Root>
      {/* Base UI makes a non-native trigger focusable itself, so keyboard users can open it too. */}
      <Popover.Trigger
        openOnHover
        delay={200}
        nativeButton={false}
        render={<div />}
        className={`${className} has-pending`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={complete}
        aria-valuenow={percent}
        aria-valuetext={pending}
        style={segments ? undefined : style}
      >
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip">{pending}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * A bar twice the usual height with its percent as a badge at its right end (`.research-progress.tall`): `solid` filled,
 * then `stripes`, which `pending` explains, divided at `marks` (research's assays, PILGRED's stages) if given.
 */
export function TallProgressBar({ label, percent, complete, solid = percent, stripes = 0, pending, marks }: { label: string; percent: number; complete: number; solid?: number; stripes?: number; pending?: string | undefined; marks?: readonly number[] | undefined }) {
  const { t } = useTranslation();
  return (
    <div className="research-progress tall">
      <ProgressBar
        label={label}
        percent={percent}
        complete={complete}
        pending={pending}
        style={{ "--value": Math.min(1, solid / complete), "--pending": Math.min(1, stripes / complete) } as CSSProperties}
        segments={marks && segmentStyles(marks, solid, stripes)}
      />
      {/* The progressbar already says it to assistive tech. */}
      <span className="relay-badge progress-badge" aria-hidden="true">
        {t(($) => $.research.percent, { percent })}
      </span>
    </div>
  );
}

/**
 * The button that adds progress: its cost, `text`, its chance when it can fail, then always last a badge with what it
 * would add (`target`), red when your repeat penalty would apply.
 */
export function ProgressButton({ view, option, onAction, target, text, hideText = false, chance = option.chance, showChance = false, hint, big = false }: {
  view: PlayerView;
  option: ActionOption;
  onAction: (action: Action) => void;
  target: Contribution | undefined;
  text: string;
  /** Keep `text` for screen readers only. */
  hideText?: boolean;
  /** The chance shown, when it isn't the option's own (research's assay odds). */
  chance?: number;
  showChance?: boolean;
  hint?: string | undefined;
  big?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <ActionButton className={big ? "big" : undefined} view={view} option={option} onAction={onAction} hint={hint}>
      <ActionLabel text={text} hideText={hideText} cost={option.cost} chance={chance} showChance={showChance} badge={gainBadge(t, target)} />
    </ActionButton>
  );
}

/** One thing's bar over its button (a big `ProgressButton`), each across the whole row: PILGRED and NERON's update. `stripes`, `pending` as in `TallProgressBar`. */
export function ProgressWork({ label, percent, complete, stripes, pending, marks, children }: {
  label: string;
  percent: number;
  complete: number;
  stripes?: number;
  pending?: string | undefined;
  marks?: readonly number[] | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="progress-work">
      <TallProgressBar label={label} percent={percent} complete={complete} stripes={stripes ?? 0} pending={pending} marks={marks} />
      {children}
    </div>
  );
}
