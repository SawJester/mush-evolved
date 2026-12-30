import type { ActionCost, ActionVisibility } from "@mush2/shared";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ACTION_ICON, RESOURCE_ICONS, VISIBILITY_ICONS } from "../art/assets.ts";

const MIN_FONT_PX = 9;

/** Shrinks the label one pixel at a time, down to MIN_FONT_PX, until it fits inside its button's padding box. */
function useFitText(content: string) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    // Refit whenever the label's content changes.
    void content;
    const label = ref.current;
    const button = label?.parentElement;
    if (!label || !button) return;
    const fit = () => {
      label.style.fontSize = "";
      const style = getComputedStyle(button);
      const room = button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      let size = parseFloat(getComputedStyle(label).fontSize);
      while (size > MIN_FONT_PX && label.scrollWidth > room) {
        size -= 1;
        label.style.fontSize = `${Math.max(size, MIN_FONT_PX)}px`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(button);
    return () => observer.disconnect();
  }, [content]);
  return ref;
}

/**
 * Button content for an action: the icon of the resource that pays for it in place of AP (`cost.paidBy`, a Computer
 * point, a care point...), bold AP cost and the action icon (only when it costs AP), then the label,
 * then the chance of success in parentheses when the action can fail, then an icon when it is private, secret or covert,
 * then, always last, a badge (what the action would add).
 */
export function ActionLabel({
  text,
  cost,
  chance = 1,
  visibility = "public",
  showChance = false,
  hideText = false,
  badge,
  icon,
}: {
  text: string;
  cost: ActionCost;
  chance?: number;
  visibility?: ActionVisibility;
  /** Show the chance even at 100% (the research lab's Progress button, which flips to a sure spoil). */
  showChance?: boolean;
  /** Keep `text` for screen readers only (the Progress buttons, whose badge says enough). */
  hideText?: boolean;
  /** A badge at the end, red with a `penalty`: the words that say so to a screen reader. */
  badge?: { text: string; penalty?: string | undefined } | undefined;
  /** Art before everything else, decorative (a share button's message). */
  icon?: string;
}) {
  const { t } = useTranslation();
  const { paidBy } = cost;
  const ref = useFitText(`${text}|${cost.ap}|${paidBy}|${chance}|${visibility}|${hideText}|${badge?.text}`);
  return (
    <span className="action-label" ref={ref}>
      {icon && <img src={icon} alt="" />}
      {paidBy && <img src={RESOURCE_ICONS[paidBy]} alt="" />}
      {cost.ap > 0 && (
        <>
          <strong aria-hidden="true">{cost.ap}</strong>
          <img src={ACTION_ICON} alt="" />
        </>
      )}
      {hideText ? <span className="sr-only">{text}</span> : text}
      {cost.ap > 0 && <span className="sr-only">{`, ${cost.ap} ${t(($) => $.stat.ap)}`}</span>}
      {paidBy && <span className="sr-only">{t(($) => $.actions.paidBy, { resource: t(($) => $.resources[paidBy].name) })}</span>}
      {(chance < 1 || showChance) && <span className="action-chance">{t(($) => $.actions.chance, { percent: Math.round(chance * 100) })}</span>}
      {visibility !== "public" && <img src={VISIBILITY_ICONS[visibility]} alt={t(($) => $.actions.visibility[visibility])} />}
      {badge && (
        <>
          {/* The space keeps the badge apart in the button's accessible name. */}{" "}
          <span className={badge.penalty ? "relay-badge danger" : "relay-badge"}>{badge.text}</span>
          {badge.penalty && <span className="sr-only">{`, ${badge.penalty}`}</span>}
        </>
      )}
    </span>
  );
}
