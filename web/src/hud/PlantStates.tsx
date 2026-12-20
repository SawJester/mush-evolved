// A planted hydropot's states (young, thirsty, dried, sick, noOxygen) as the original's icons, styled like a
// player's statuses, plus maturation time for alien fruit species when `view.fruitEffects` exposes it.

import type { ItemView, PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { PLANT_ICONS } from "../art/assets.ts";
import { isMushOnlyFruitLore } from "./ConsumeEffects.tsx";
import { markPills, StatusIcon } from "./StatusIcons.tsx";

export type PlantState = keyof typeof PLANT_ICONS;

export function plantStateIds(plant: NonNullable<ItemView["plant"]>): PlantState[] {
  return [
    ...(plant.age !== null ? (["young"] as const) : []),
    ...(plant.thirst === 1 ? (["thirsty"] as const) : plant.thirst === 2 ? (["dried"] as const) : []),
    ...(plant.sick ? (["sick"] as const) : []),
    ...(plant.outsideGarden ? (["noOxygen"] as const) : []),
  ];
}

/**
 * One plant state's icon. Sick carries a count badge with the cycles left before the plant dies untreated
 * (`plant.cyclesLeft`, sent only to the Botanist role with `sick`), like green jelly's countdown.
 */
export function PlantStateIcon({ state, plant }: { state: PlantState; plant: NonNullable<ItemView["plant"]> }) {
  const { t } = useTranslation();
  const left = state === "sick" ? plant.cyclesLeft : undefined;
  if (left === undefined) {
    return (
      <li>
        <StatusIcon icon={PLANT_ICONS[state]} name={t(($) => $.itemAttr[state])} description={t(($) => $.itemAttr[`${state}Desc`])} tags={markPills(state)} />
      </li>
    );
  }
  return (
    <li className="status-count">
      <StatusIcon icon={PLANT_ICONS[state]} name={t(($) => $.itemAttr.sickCyclesLeft, { count: left })} description={t(($) => $.itemAttr[`${state}Desc`])} tags={markPills(state)}>
        <span aria-hidden="true">{left}</span>
      </StatusIcon>
    </li>
  );
}

export function PlantStates({
  plant,
  view,
  icons = true,
}: {
  plant: NonNullable<ItemView["plant"]>;
  view?: PlayerView;
  icons?: boolean;
}) {
  const { t } = useTranslation();
  const states = icons ? plantStateIds(plant) : [];
  const fruit = view?.fruitEffects?.[plant.species];
  if (states.length === 0 && !fruit) return null;
  const mushWarning = fruit && view ? isMushOnlyFruitLore(view) : false;
  return (
    <>
      {states.length > 0 && (
        <ul className="status-icons" aria-label={t(($) => $.itemAttr.label)}>
          {states.map((state) => (
            <PlantStateIcon key={state} state={state} plant={plant} />
          ))}
        </ul>
      )}
      {fruit && (
        <p className="consume-grow">
          {t(($) => $.inspect.fruitGrowCycles, { count: fruit.growCycles })}
        </p>
      )}
      {mushWarning && (
        <p className="consume-mush-warning">{t(($) => $.inspect.fruitMushWarning)}</p>
      )}
    </>
  );
}
