// A row of item attribute icons (broken, heavy, critical, customized, Rebel Blaster, charges, THE List size, plant states, spoilage, a seen TV, hidden, spores, jelly, shield) styled like the status effects on a player.

import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { characterName, CUSTOMIZED_BLASTER_ITEM, isCriticalItem, isSupercriticalItem, REBEL_BLASTER_ITEM, ITEM_TYPES, type CharacterId, type ItemView } from "@mush2/shared";
import { BROKEN_ICON, bustIcon, CHARGES_ICON, CONTAMINATED_ICON, HIDDEN_ICON, ITEM_ATTR_ICONS, JELLY_ICON, SEEN_ICON, SHIELD_ICON, SPOIL_ICONS, skillIcon } from "../art/assets.ts";
import { PlantStateIcon, plantStateIds } from "./PlantStates.tsx";
import { useReplayHud } from "./replayHud.tsx";
import { markPills, StatusIcon, type PillTag } from "./StatusIcons.tsx";

export interface ThingMarkIcon {
  key: string;
  icon: string;
  count: number;
  name: string;
  description: string;
  tags: PillTag[];
}

/** Marks only some players see, with a count badge (spores, green jelly, shielding), shared by items and equipment. */
export function thingMarkIcons(
  { spores, jelly, shield }: { spores?: number | undefined; jelly?: number | undefined; shield?: number | undefined },
  t: TFunction,
): ThingMarkIcon[] {
  const marks: ThingMarkIcon[] = [];
  if (spores !== undefined) {
    marks.push({
      key: "spores",
      icon: CONTAMINATED_ICON,
      count: spores,
      name: t(($) => $.itemAttr.contaminated, { level: spores }),
      description: t(($) => $.itemAttr.contaminatedDesc),
      tags: markPills("spores"),
    });
  }
  if (jelly !== undefined) {
    marks.push({
      key: "jelly",
      icon: JELLY_ICON,
      count: jelly,
      name: t(($) => $.itemAttr.jelly, { count: jelly }),
      description: t(($) => $.itemAttr.jellyDesc),
      tags: markPills("jelly"),
    });
  }
  if (shield !== undefined) {
    marks.push({
      key: "shield",
      icon: SHIELD_ICON,
      count: shield,
      name: t(($) => $.itemAttr.shield, { shield }),
      description: t(($) => $.itemAttr.shieldDesc),
      tags: markPills("shield"),
    });
  }
  return marks;
}

export type ItemAttrSource = Pick<ItemView, "type" | "broken" | "installed" | "charges" | "listSize" | "plant" | "spores" | "jelly" | "shield" | "spoil" | "mush" | "seen" | "hidden">;

export function ItemAttrIcons({ item, mpPenalty, ownerCharacter, observer = false }: { item: ItemAttrSource; mpPenalty: number; ownerCharacter?: CharacterId | undefined; observer?: boolean | undefined }) {
  const { t } = useTranslation();
  const broken = item.broken === true;
  const installed = item.installed === true;
  const heavy = ITEM_TYPES[item.type]?.heavy === true;
  const critical = isCriticalItem(item);
  const supercritical = isSupercriticalItem(item);
  const customized = item.type === CUSTOMIZED_BLASTER_ITEM;
  const rebelBlaster = item.type === REBEL_BLASTER_ITEM;
  const hasCharges = item.charges !== undefined;
  const listSize = item.listSize;
  const plantStates = item.plant ? plantStateIds(item.plant) : [];
  const marks = thingMarkIcons(item, t);
  const spoil = item.spoil;
  const mush = item.mush === true;
  const seen = item.seen === true;
  const hidden = item.hidden === true;
  // A room camera, or any all-seeing replay (which marks everyone's hidden items), never says the viewer hid it (#652).
  const replayReveal = useReplayHud()?.reveal ?? null;
  const generic = observer || replayReveal !== null;
  if (!ownerCharacter && !broken && !installed && !heavy && !critical && !customized && !rebelBlaster && !hasCharges && listSize === undefined && plantStates.length === 0 && spoil === undefined && !mush && !seen && !hidden && marks.length === 0) return null;
  return (
    <ul className="status-icons" aria-label={t(($) => $.itemAttr.label)}>
      {ownerCharacter && (
        <li key="owner">
          <StatusIcon
            icon={bustIcon(ownerCharacter)}
            name={t(($) => $.itemAttr.owner, { name: characterName(ownerCharacter) })}
            description={t(($) => $.itemAttr.ownerDesc, { name: characterName(ownerCharacter) })}
            tags={markPills("owner")}
          />
        </li>
      )}
      {broken && (
        <li key="broken">
          <StatusIcon icon={BROKEN_ICON} name={t(($) => $.itemAttr.broken)} description={t(($) => $.itemAttr.brokenDesc)} tags={markPills("broken")} />
        </li>
      )}
      {installed && (
        <li key="installed">
          <StatusIcon icon={ITEM_ATTR_ICONS.installed} name={t(($) => $.itemAttr.installed)} description={t(($) => $.itemAttr.installedDesc)} tags={markPills("installed")} />
        </li>
      )}
      {heavy && (
        <li key="heavy">
          <StatusIcon icon={ITEM_ATTR_ICONS.heavy} name={t(($) => $.itemAttr.heavy)} description={t(($) => $.itemAttr.heavyDesc, { mp: mpPenalty })} tags={markPills("heavy")} />
        </li>
      )}
      {critical && (
        <li key="critical">
          <StatusIcon icon={ITEM_ATTR_ICONS.critical} name={supercritical ? t(($) => $.itemAttr.supercritical) : t(($) => $.itemAttr.critical)} description={supercritical ? t(($) => $.itemAttr.supercriticalDesc) : t(($) => $.itemAttr.criticalDesc)} tags={markPills("critical")} />
        </li>
      )}
      {customized && (
        <li key="customized">
          <StatusIcon icon={skillIcon("infantryman")} name={t(($) => $.itemAttr.customized)} description={t(($) => $.itemAttr.customizedDesc)} tags={markPills("customized")} />
        </li>
      )}
      {rebelBlaster && (
        <li key="rebelBlaster">
          <StatusIcon icon={skillIcon("rebel")} name={t(($) => $.itemAttr.rebelBlaster)} description={t(($) => $.itemAttr.rebelBlasterDesc)} tags={markPills("rebelBlaster")} />
        </li>
      )}
      {hasCharges && (
        <li key="charges" className="status-count">
          <StatusIcon icon={CHARGES_ICON} name={t(($) => $.itemAttr.charges, { count: item.charges })} tags={markPills("charges")}>
            <span aria-hidden="true">{item.charges}</span>
          </StatusIcon>
        </li>
      )}
      {listSize !== undefined && (
        <li key="listSize" className="status-count">
          <StatusIcon icon={skillIcon("hunt")} name={t(($) => $.itemAttr.listSize, { count: listSize })} description={t(($) => $.itemAttr.listSizeDesc)} tags={markPills("listSize")}>
            <span aria-hidden="true">{listSize}</span>
          </StatusIcon>
        </li>
      )}
      {item.plant && plantStates.map((state) => <PlantStateIcon key={state} state={state} plant={item.plant!} />)}
      {spoil !== undefined && (
        <li key="spoil">
          <StatusIcon icon={SPOIL_ICONS[spoil]} name={t(($) => $.itemAttr[`spoil_${spoil}`])} description={t(($) => $.itemAttr[`spoil_${spoil}Desc`])} tags={markPills("spoil")} />
        </li>
      )}
      {mush && (
        <li key="mush">
          <StatusIcon icon={CONTAMINATED_ICON} name={t(($) => $.itemAttr.mushCat)} description={t(($) => $.itemAttr.mushCatDesc)} tags={markPills("mush")} />
        </li>
      )}
      {seen && (
        <li key="seen">
          <StatusIcon icon={SEEN_ICON} name={t(($) => $.itemAttr.seen)} description={t(($) => $.itemAttr.seenDesc)} tags={markPills("seen")} />
        </li>
      )}
      {hidden && (
        <li key="hidden">
          <StatusIcon icon={HIDDEN_ICON} name={t(($) => $.itemAttr.hidden)} description={generic ? t(($) => $.itemAttr.hiddenDescReplay) : t(($) => $.itemAttr.hiddenDesc)} tags={markPills("hidden")} />
        </li>
      )}
      {marks.map((mark) => (
        <li key={mark.key} className="status-count">
          <StatusIcon icon={mark.icon} name={mark.name} description={mark.description} tags={mark.tags}>
            <span aria-hidden="true">{mark.count}</span>
          </StatusIcon>
        </li>
      ))}
    </ul>
  );
}
