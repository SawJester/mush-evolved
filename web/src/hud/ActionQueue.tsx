// A full-width top-bar cancel button shown while you have an action under way or queued, covering the top bar's
// normal contents so it stays reachable from every mobile tab and desktop view. Shows the current action's progress
// bar (kit.css's `.kit-progress.counter`, driven by ActionBar) with centered text over a dark backdrop.

import { useTranslation } from "react-i18next";
import type { PlayerView } from "@mush2/shared";
import { useNames } from "../i18n/names.ts";
import { ActionBar } from "../scene/ActionBar.tsx";
import { useMobile } from "../useMobile.ts";
import { describeAction } from "./actionText.ts";

function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

export function ActionQueue({ view, onClear }: { view: PlayerView; onClear?: (() => void) | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const mobile = useMobile();
  const { current, queue } = view.you;
  const active = current?.action ?? queue[0];
  if (!active) return null;

  const action = describeAction(view, names, t(($) => $.stat.ap), active);
  const waiting = current ? queue.length : queue.length - 1;
  const touch = mobile || isCoarsePointer();

  const text = onClear
    ? waiting > 0
      ? t(($) => (touch ? $.queue.cancelTapQueued : $.queue.cancelClickQueued), { action, count: waiting })
      : t(($) => (touch ? $.queue.cancelTap : $.queue.cancelClick), { action })
    : waiting > 0
      ? t(($) => $.queue.underWayQueued, { action, count: waiting })
      : t(($) => $.queue.underWay, { action });

  const content = (
    <>
      {current ? (
        <ActionBar bar={current} className="kit-progress counter action-queue-progress" />
      ) : (
        <div className="kit-progress counter action-queue-progress idle" aria-hidden="true" />
      )}
      <span className="action-queue-label">{text}</span>
    </>
  );

  if (onClear) {
    return (
      <button type="button" className="action-queue-bar" onClick={onClear}>
        {content}
      </button>
    );
  }
  return (
    <div className="action-queue-bar" role="status" aria-label={t(($) => $.queue.label)}>
      {content}
    </div>
  );
}
