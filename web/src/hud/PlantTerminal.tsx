// The Hydroponics center (`PLANT_CONTROLLER`) terminal window (owner, 2026-11-21): displays planted hydropots on the
// greenhouse floor as a list of `PlantStatusRow`s, and lets a living player with an iTrackie share an editable status snapshot to the Botany feature tab.

import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { useDialogBack } from "./backButton.ts";
import { SubmitError } from "./SubmitError.tsx";
import {
  DEFAULT_CONFIG,
  isAlienFruitType,
  ITEM_TYPES,
  MAX_SHARED_PLANT_EFFECTS_LENGTH,
  MAX_SHARED_PLANT_TEXT_LENGTH,
  sharedCyclesLeft,
  sharedSickCycles,
  TREE_POT_ITEM,
  type EquipmentView,
  type FinalPlantRow,
  type FruitEffect,
  type ItemTypeId,
  type ItemView,
  type PlayerView,
  type SharedPlantRow,
} from "@mush2/shared";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { itemIcon } from "../art/assets.ts";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { useNames } from "../i18n/names.ts";
import { isMushOnlyFruitLore } from "./ConsumeEffects.tsx";
import { FRUIT_BUFF_IDS, fruitBuffNote, PlantStatusRow, type PlantNote, type ResourceLine } from "./PlantStatusRow.tsx";
import { consumeDeltas, RESOURCE_STATS, signedAmount, type StatDelta } from "./StatAmount.tsx";
import { TerminalCollapsible } from "./TerminalCollapsible.tsx";
import { useSharedBy } from "./trackers.ts";

/** Cycle changes a sick plant survives untreated, for the share form's cycles-left field. */
const DEATH_CYCLES = DEFAULT_CONFIG.botany.diseaseDeathCycles;

interface Props {
  terminal: EquipmentView;
  view: PlayerView;
  onShare?: (plants: SharedPlantRow[], text: string) => Submitted;
}

/** Effects of a plant's fruit as plain localized lines (one per line), used to prefill the Share form. */
function prefillEffects(species: ItemTypeId, view: PlayerView, t: TFunction): string {
  const consume = ITEM_TYPES[species]?.consume;
  if (!consume) return "";
  const isAlien = isAlienFruitType(species);
  const fruit = isAlien ? view.fruitEffects?.[species] : undefined;
  if (isAlien && !fruit) return "";
  const lines = consumeDeltas(species, view).map(({ stat, amount }) => `${signedAmount(amount)} ${t(($) => $.stat[stat])}`);
  if (fruit) {
    for (const buff of fruit.buffs) lines.push(t(($) => $.inspect.fruitBuffs[buff]));
    for (const d of fruit.diseases) {
      lines.push(
        t(($) => $.inspect.fruitDiseaseOdds, {
          disease: t(dynamicKey(`status.${d.id}`), { defaultValue: t(dynamicKey(d.id), { defaultValue: d.id }) }),
          percent: Math.round(d.odds * 100),
        }),
      );
    }
  }
  return lines.join("\n").slice(0, MAX_SHARED_PLANT_EFFECTS_LENGTH);
}

/** An alien fruit's buffs and disease odds as `PlantStatusRow` notes. */
function fruitNotes(fruit: Pick<FruitEffect, "buffs" | "diseases"> | undefined, t: TFunction): PlantNote[] {
  if (!fruit) return [];
  return [
    ...fruit.buffs.map((buff) => fruitBuffNote(buff, t)),
    ...fruit.diseases.map((d) => ({
      text: t(($) => $.inspect.fruitDiseaseOdds, {
        disease: t(dynamicKey(`status.${d.id}`), { defaultValue: t(dynamicKey(d.id), { defaultValue: d.id }) }),
        percent: Math.round(d.odds * 100),
      }),
    })),
  ];
}

/** What a live plant's fruit does, as `PlantStatusRow` reads it, respecting the viewer's fruit lore. */
function liveEffects(species: ItemTypeId, view: PlayerView, t: TFunction): { resources: StatDelta[]; notes: PlantNote[]; unknown: boolean } {
  const isAlien = isAlienFruitType(species);
  const fruit = isAlien ? view.fruitEffects?.[species] : undefined;
  if (isAlien && !fruit) return { resources: [], notes: [], unknown: true };
  const notes: PlantNote[] = [
    ...fruitNotes(fruit, t),
    ...(fruit && isMushOnlyFruitLore(view) ? [{ text: t(($) => $.inspect.fruitMushWarning), danger: true }] : []),
  ];
  return { resources: consumeDeltas(species, view), notes, unknown: false };
}

/**
 * Splits a shared status's effects text (the sharer's free text) by each line's shape: "+N <resource>" lines become
 * amounts, a temporary effect exactly as the share form prefills it becomes its name with a popover, the rest notes
 * (cures, ailment odds).
 */
function splitEffects(effects: string, t: TFunction): { resources: ResourceLine[]; notes: PlantNote[] } {
  const stats = new Map<string, StatDelta["stat"]>(RESOURCE_STATS.map((stat) => [t(($) => $.stat[stat]).toLowerCase(), stat]));
  stats.set(t(($) => $.itemAttr.satiety).toLowerCase(), "satiety");
  const buffs = new Map(FRUIT_BUFF_IDS.map((buff) => [t(($) => $.inspect.fruitBuffs[buff]), buff]));
  const resources: ResourceLine[] = [];
  const notes: PlantNote[] = [];
  for (const raw of effects.split("\n")) {
    const text = raw.trim();
    if (!text) continue;
    const match = /^([+\-−])\s*(\d+)\s+(.+)$/.exec(text);
    if (!match) {
      const buff = buffs.get(text);
      notes.push(buff ? fruitBuffNote(buff, t) : { text });
      continue;
    }
    const stat = stats.get(match[3]!.trim().toLowerCase());
    const amount = Number(match[2]) * (match[1] === "+" ? 1 : -1);
    resources.push(stat && amount !== 0 ? { stat, amount } : { text });
  }
  return { resources, notes };
}

/** The terminal's collapsed primer on botany, at the top of the terminal and its tracker. */
function BotanyBasics() {
  const { t } = useTranslation();
  return (
    <TerminalCollapsible heading={t(($) => $.botanyTerminal.basicsHeading)}>
      <p>{t(($) => $.botanyTerminal.basicsGrowth)}</p>
      <p>{t(($) => $.botanyTerminal.basicsCare)}</p>
      <p>{t(($) => $.botanyTerminal.basicsGraft)}</p>
    </TerminalCollapsible>
  );
}

/**
 * The Hydroponics center's plant list as the Botany tracker (#674): the latest shared status (`view.sharedPlants`), which
 * may be a lie, never the live plants; once ended (`view.finalTrackers`, #767), the garden's real plants and fruit
 * effects instead. Read-only.
 */
export function SharedPlantsScreen({ view }: { view: PlayerView }) {
  return view.finalTrackers ? <FinalPlantsScreen plants={view.finalTrackers.plants} /> : <LiveSharedPlantsScreen view={view} />;
}

/** The Botany tracker once the game has ended (#767): the ship's real plants, not a share. Also the finished game page's (#792). */
export function FinalPlantsScreen({ plants }: { plants: readonly FinalPlantRow[] }) {
  const { t } = useTranslation();
  const rows = plants.map((row, i) => (
    <PlantStatusRow
      key={`${row.species}-${i}`}
      species={row.species}
      thirst={row.thirst}
      cyclesLeft={row.cyclesLeft}
      young={row.young}
      resources={RESOURCE_STATS.filter((stat) => (row.deltas[stat] ?? 0) !== 0).map((stat) => ({ stat, amount: row.deltas[stat]! }))}
      notes={fruitNotes(row.fruit, t)}
    />
  ));
  return <PlantsScreenFrame byLine={t(($) => $.trackers.finalReport)} rows={rows} />;
}

function LiveSharedPlantsScreen({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const shared = view.sharedPlants;
  const byLine = useSharedBy(shared, view);
  if (!shared) return <p className="sub">{t(($) => $.trackers.nothingShared)}</p>;
  const rows = shared.plants.map((row, i) => {
    const { resources, notes } = splitEffects(row.effects, t);
    return (
      <PlantStatusRow
        key={`${row.species}-${i}`}
        species={row.species}
        thirst={row.thirst}
        cyclesLeft={row.sickCycles === null ? null : sharedCyclesLeft(row.sickCycles, DEATH_CYCLES)}
        young={row.young}
        resources={resources}
        notes={notes}
        unknown={resources.length === 0 && notes.length === 0 ? t(($) => $.botanyTerminal.effectsUnknown) : undefined}
      />
    );
  });
  return <PlantsScreenFrame byLine={byLine} rows={rows} note={shared.text} />;
}

function PlantsScreenFrame({ byLine, rows, note }: { byLine: string; rows: ReactNode[]; note?: string | undefined }) {
  const { t } = useTranslation();
  return (
    <div className="plant-terminal" role="group" aria-label={t(($) => $.botanyTerminal.label)}>
      <BotanyBasics />
      <p className="sub shared-by">{byLine}</p>
      {rows.length === 0 ? (
        <p className="sub">{t(($) => $.botanyTerminal.empty)}</p>
      ) : (
        <ul className="plant-status-list" aria-label={t(($) => $.botanyTerminal.listLabel)}>
          {rows}
        </ul>
      )}
      {note && <p className="shared-note">{note}</p>}
    </div>
  );
}

export function PlantTerminal({ terminal, view, onShare }: Props) {
  const { t } = useTranslation();
  const [sharing, setSharing] = useState(false);
  const refocusShare = useRef(false);

  const planted: (ItemView & { plant: NonNullable<ItemView["plant"]> })[] = view.roomItems.filter(
    (item): item is ItemView & { plant: NonNullable<ItemView["plant"]> } => item.type === TREE_POT_ITEM && item.plant !== undefined,
  );

  if (sharing && onShare) {
    const initialRows: SharedPlantRow[] = planted.map(({ plant }) => ({
      species: plant.species,
      effects: prefillEffects(plant.species, view, t),
      thirst: plant.thirst,
      sickCycles: plant.sick ? sharedSickCycles(plant.cyclesLeft ?? DEATH_CYCLES, DEATH_CYCLES) : null,
      young: plant.age !== null,
    }));
    return (
      <SharePlantsForm
        initialRows={initialRows}
        onPost={onShare}
        onPosted={() => setSharing(false)}
        onBack={() => {
          refocusShare.current = true;
          setSharing(false);
        }}
      />
    );
  }

  return (
    <div className="plant-terminal" role="group" aria-label={t(($) => $.botanyTerminal.label)}>
      <BotanyBasics />
      {terminal.broken && <p className="sub">{t(($) => $.botanyTerminal.broken)}</p>}
      {planted.length === 0 ? (
        <p className="sub">{t(($) => $.botanyTerminal.empty)}</p>
      ) : (
        <ul className="plant-status-list" aria-label={t(($) => $.botanyTerminal.listLabel)}>
          {planted.map(({ id, plant }) => {
            const { resources, notes, unknown } = liveEffects(plant.species, view, t);
            return (
              <PlantStatusRow
                key={id}
                species={plant.species}
                thirst={plant.thirst}
                cyclesLeft={plant.sick ? (plant.cyclesLeft ?? null) : null}
                young={plant.age !== null}
                resources={resources}
                notes={notes}
                unknown={unknown ? t(($) => $.botanyTerminal.effectsUnknown) : undefined}
              />
            );
          })}
        </ul>
      )}
      {onShare && view.canSharePlants && (
        <div className="plant-terminal-actions">
          <button
            type="button"
            ref={(el) => {
              if (el && refocusShare.current) {
                refocusShare.current = false;
                el.focus();
              }
            }}
            onClick={() => setSharing(true)}
          >
            {t(($) => $.botanyTerminal.share)}
          </button>
        </div>
      )}
    </div>
  );
}

/** Editable share form inside the Hydroponics center terminal window (mirrors SharePlanetForm). */
function SharePlantsForm({
  initialRows,
  onPost,
  onPosted,
  onBack,
}: {
  initialRows: SharedPlantRow[];
  /** Stays, with what was entered, until the server acks the share (#589); `onPosted` then. */
  onPost: (rows: SharedPlantRow[], text: string) => Submitted;
  onPosted: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const posting = useSubmitState();
  const names = useNames();
  const headingId = useId();
  const [rows, setRows] = useState<SharedPlantRow[]>(() => initialRows.map((r) => ({ ...r })));
  const [text, setText] = useState("");
  const firstInput = useRef<HTMLTextAreaElement>(null);
  useDialogBack(onBack);
  useEffect(() => firstInput.current?.focus(), []);

  const updateRow = (index: number, patch: Partial<SharedPlantRow>) => {
    setRows((list) => list.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const removeRow = (index: number) => {
    setRows((list) => list.filter((_, i) => i !== index));
  };

  return (
    <form
      className="share-planet-form share-plants-form"
      aria-labelledby={headingId}
      onSubmit={(e) => {
        e.preventDefault();
        if (!posting.pending) posting.run(onPost(rows, text), onPosted);
      }}
    >
      <h3 id={headingId}>{t(($) => $.botanyTerminal.shareTitle)}</h3>
      <p className="sub">{t(($) => $.botanyTerminal.shareHint)}</p>
      {rows.length === 0 ? (
        <p className="sub">{t(($) => $.botanyTerminal.empty)}</p>
      ) : (
        <ul className="share-plants-rows">
          {rows.map((row, i) => {
            const icon = itemIcon(row.species);
            const label = names.item(row.species);
            return (
              <li key={`${row.species}-${i}`} className="share-plants-row">
                <div className="share-plants-row-head">
                  <div className="plant-status-head">
                    {icon && <img className="plant-status-icon" src={icon} alt="" />}
                    <strong className="plant-status-name">{label}</strong>
                  </div>
                  <button type="button" className="share-plants-remove" onClick={() => removeRow(i)}>
                    {t(($) => $.botanyTerminal.removeRow)}
                  </button>
                </div>
                <label className="share-plants-field">
                  <span>{t(($) => $.botanyTerminal.effectsLabel)}</span>
                  <textarea
                    ref={i === 0 ? firstInput : undefined}
                    value={row.effects}
                    onChange={(e) => updateRow(i, { effects: e.target.value })}
                    maxLength={MAX_SHARED_PLANT_EFFECTS_LENGTH}
                    rows={2}
                    placeholder={t(($) => $.botanyTerminal.effectsPlaceholder)}
                  />
                </label>
                <div className="share-plants-controls">
                  <label className="share-plants-select">
                    <span>{t(($) => $.botanyTerminal.thirstLabel)}</span>
                    <select
                      value={row.thirst}
                      onChange={(e) => updateRow(i, { thirst: Number(e.target.value) as 0 | 1 | 2 })}
                    >
                      <option value={0}>{t(($) => $.botanyTerminal.thirstNone)}</option>
                      <option value={1}>{t(($) => $.itemAttr.thirsty)}</option>
                      <option value={2}>{t(($) => $.botanyTerminal.driedOut)}</option>
                    </select>
                  </label>
                  <label className="share-plants-check">
                    <input
                      type="checkbox"
                      checked={row.sickCycles !== null}
                      onChange={(e) => updateRow(i, { sickCycles: e.target.checked ? 1 : null })}
                    />
                    <span>{t(($) => $.itemAttr.sick)}</span>
                  </label>
                  {row.sickCycles !== null && (
                    <label className="share-plants-cycles">
                      <span>{t(($) => $.botanyTerminal.cyclesLabel)}</span>
                      <input
                        type="number"
                        min={1}
                        max={DEATH_CYCLES}
                        value={sharedCyclesLeft(row.sickCycles, DEATH_CYCLES)}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          const clamped = Number.isFinite(parsed)
                            ? Math.max(1, Math.min(DEATH_CYCLES, parsed))
                            : 1;
                          updateRow(i, { sickCycles: sharedSickCycles(clamped, DEATH_CYCLES) });
                        }}
                      />
                    </label>
                  )}
                  <label className="share-plants-check">
                    <input
                      type="checkbox"
                      checked={row.young}
                      onChange={(e) => updateRow(i, { young: e.target.checked })}
                    />
                    <span>{t(($) => $.itemAttr.young)}</span>
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="sub share-planet-disclaimer">{t(($) => $.botanyTerminal.shareDisclaimer)}</p>
      <label className="share-planet-text">
        <span>{t(($) => $.botanyTerminal.noteLabel)}</span>
        <textarea
          ref={rows.length === 0 ? firstInput : undefined}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_SHARED_PLANT_TEXT_LENGTH}
          rows={3}
          placeholder={t(($) => $.botanyTerminal.notePlaceholder)}
        />
      </label>
      <span className="sub share-planet-count" aria-hidden="true">
        {text.length}/{MAX_SHARED_PLANT_TEXT_LENGTH}
      </span>
      <SubmitError failure={posting.failure} />
      <div className="share-planet-buttons">
        <button type="button" onClick={onBack}>
          {t(($) => $.astro.back)}
        </button>
        <button type="submit" disabled={posting.pending}>
          {t(($) => $.botanyTerminal.sharePost)}
        </button>
      </div>
    </form>
  );
}
