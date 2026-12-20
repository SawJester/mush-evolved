// A resource gain or loss drawn as its signed amount followed by the resource's icon ("+1" then the AP gem), the one
// look for food, drug and fruit effects everywhere (consumable tooltips, the Hydroponics center, the Botany card).

import type { ConsumeStat, ItemTypeId, PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { AP_SLOT_ICON, HP_ICON, MORALE_ICON, MP_SLOT_ICON, SATIETY_ICON } from "../art/assets.ts";

export type ResourceStat = ConsumeStat;

export const RESOURCE_STATS: readonly ResourceStat[] = ["ap", "mp", "satiety", "morale", "hp"];

export const RESOURCE_STAT_ICONS: Readonly<Record<ResourceStat, string>> = {
  ap: AP_SLOT_ICON,
  mp: MP_SLOT_ICON,
  satiety: SATIETY_ICON,
  morale: MORALE_ICON,
  hp: HP_ICON,
};

export interface StatDelta {
  stat: ResourceStat;
  amount: number;
}

/** "+3" or "−2" (a real minus sign). */
export function signedAmount(n: number): string {
  return `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
}

/**
 * What eating or drinking `type` gains or loses for a human, in `RESOURCE_STATS` order, zeroes left out: a lookup in
 * `view.consumeEffects`, which the server computes (ship-wide bonuses included; drug and fruit effects only when the
 * viewer knows them). The caller decides what to show when a drug or fruit is unknown.
 */
export function consumeDeltas(type: ItemTypeId, view: PlayerView): StatDelta[] {
  const deltas = view.consumeEffects?.[type];
  if (!deltas) return [];
  return RESOURCE_STATS.filter((stat) => (deltas[stat] ?? 0) !== 0).map((stat) => ({ stat, amount: deltas[stat]! }));
}

/** One amount then its icon; the icon's alt names the resource, so a screen reader hears "+1 AP". */
export function StatAmount({ stat, amount }: StatDelta) {
  const { t } = useTranslation();
  return (
    <>
      <span className="stat-amount-value">{signedAmount(amount)}</span>
      <img className="stat-amount-icon" src={RESOURCE_STAT_ICONS[stat]} alt={t(($) => $.stat[stat])} />
    </>
  );
}

/**
 * A list of amounts: `column` lines them up one per line (amounts right-aligned, icons in a column), `row` runs them
 * side by side and wraps. `className` adds to `stat-amounts` (the consumable tooltips add `consume-effects`).
 */
export function StatAmounts({
  deltas,
  layout = "column",
  className,
}: {
  deltas: readonly StatDelta[];
  layout?: "column" | "row";
  className?: string;
}) {
  if (deltas.length === 0) return null;
  return (
    <ul className={`stat-amounts stat-amounts-${layout}${className ? ` ${className}` : ""}`}>
      {deltas.map((d) => (
        <li key={d.stat}>
          <StatAmount stat={d.stat} amount={d.amount} />
        </li>
      ))}
    </ul>
  );
}
