// A row of status effect icons. Each opens a card with its name and what it does on hover, focus, or tap,
// the same way skills do. Which statuses to show is decided by the server's view; the card's pills read the shared
// visibility tables (`statusVisibility`, `MARK_VISIBILITY`) that the view is tested against (#603).

import { Popover } from "@base-ui/react/popover";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_CONFIG,
  MARK_VISIBILITY,
  PERMANENT_STATUS_IDS,
  statusIdsFor,
  statusKind,
  statusVisibility,
  type MarkId,
  type Visibility,
  type VisibilityTag,
} from "@mush2/shared";
import { CONTAMINATED_ICON, isTreated, statusIconClass, statusIconIn } from "../art/assets.ts";
import { RichText } from "../emotes/Emote.tsx";
import { dynamicKey } from "../i18n/dynamicKey.ts";

/**
 * `contamination` is set only when the server sent one (a Mush looking at a contaminated human). `calmed` lists your
 * own disorders a Shrink's Comfort has calmed for now, drawn grayed out. `satiety` is set only for your own character:
 * above 0 it shows as one belly status with the count on its corner, in place of Full belly, grayscale while you can
 * still eat (no `full_belly` in the view's statuses). `stacks` puts a count on a status's corner (Cold Blooded's buff, yours only).
 * `cyclesLeft` gives remaining cycles for timed statuses (such as Stiff Neck), reading `status.descCycles.<id>` when set.
 * `ofOther` marks another player's statuses: a card then reads `status.descOther.<id>` (third person) where one exists,
 * else the holder's own `status.desc.<id>` (second person, or the only version for statuses only others see).
 * `descParams` gives a status's description its values (an Expo Plan's action and sectors, yours only).
 */
export function StatusIcons({
  statuses,
  contamination,
  protecting,
  protectedBy,
  calmed = [],
  satiety,
  stacks = {},
  cyclesLeft = {},
  descParams = {},
  ofOther = false,
}: {
  statuses: readonly string[];
  calmed?: readonly string[];
  contamination?: number | undefined;
  protecting?: string | undefined;
  protectedBy?: string | undefined;
  satiety?: number | undefined;
  stacks?: Readonly<Record<string, number | undefined>>;
  cyclesLeft?: Readonly<Record<string, number | undefined>>;
  descParams?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  ofOther?: boolean;
}) {
  const { t } = useTranslation();
  const fullBelly = statuses.includes("full_belly");
  // With a satiety, the belly status shows (where Full belly would) whenever it is above 0, and only then.
  const shows = (id: string) => (id === "full_belly" && satiety !== undefined ? satiety > 0 : statuses.includes(id));
  const known = statusIdsFor(DEFAULT_CONFIG.diseases.allDiseases, DEFAULT_CONFIG.diseases.allInjuries, DEFAULT_CONFIG.diseases.allDisorders).filter(shows);
  if (known.length === 0 && contamination === undefined) return null;
  const descriptionFor = (id: string): string | undefined => {
    // The Bodyguard lines name the other person; without the name (design kit, an all-seeing replay) there is no text.
    const name = id === "protecting" ? protecting : id === "protected" ? protectedBy : undefined;
    if ((id === "protecting" || id === "protected") && !name) return undefined;
    const count = cyclesLeft[id];
    if (count !== undefined) {
      const withCycles = t(dynamicKey(`status.descCycles.${id}`), { count, defaultValue: "" });
      if (withCycles) return withCycles;
    }
    const other = ofOther ? t(dynamicKey(`status.descOther.${id}`), { name, defaultValue: "" }) : "";
    return other || t(dynamicKey(`status.desc.${id}`), { name, ...descParams[id], defaultValue: "" }) || undefined;
  };
  return (
    <ul className="status-icons" aria-label={t(($) => $.status.label)}>
      {known.map((id) => {
        if (id === "full_belly" && satiety !== undefined) {
          return (
            <li key={id} className={fullBelly ? "status-count" : "status-count status-gray"}>
              <StatusIcon
                icon={statusIconIn(id, statuses)}
                name={t(($) => $.status.satiety, { level: satiety })}
                description={[t(($) => $.stat.satietyInfo.fed), fullBelly ? t(($) => $.status.desc.full_belly) : t(($) => $.stat.satietyInfo.canEat)].join("\n")}
                tags={markPills("satiety")}
              >
                <span aria-hidden="true">{satiety}</span>
              </StatusIcon>
            </li>
          );
        }
        const badge = stacks[id] ?? cyclesLeft[id];
        const baseName = t(dynamicKey(`status.${id}`), { defaultValue: id });
        const name =
          stacks[id] !== undefined
            ? t(($) => $.status.withStacks, { name: baseName, count: stacks[id] })
            : cyclesLeft[id] !== undefined
              ? t(($) => $.status.withCycles, { name: baseName, count: cyclesLeft[id] })
              : baseName;
        return (
          <li key={id} className={calmed.includes(id) ? "status-calmed" : badge !== undefined ? "status-count" : undefined}>
            <StatusIcon icon={statusIconIn(id, statuses)} iconClass={statusIconClass(id)} name={name} description={descriptionFor(id)} tags={statusPills(id, statuses, calmed)}>
              {badge !== undefined && <span aria-hidden="true">{badge}</span>}
            </StatusIcon>
          </li>
        );
      })}
      {contamination !== undefined && (
        <li className="status-count">
          <StatusIcon
            icon={CONTAMINATED_ICON}
            name={t(($) => $.status.contaminated, { level: contamination })}
            description={t(($) => $.status.desc.contaminated)}
            tags={markPills("contamination")}
          >
            <span aria-hidden="true">{contamination}</span>
          </StatusIcon>
        </li>
      )}
    </ul>
  );
}

/**
 * A pill on a status card (#603): who can see it (from the shared tables, so it says what the server does), whether
 * it is permanent, a health status's kind, and its state (treated, calmed; drawn outlined).
 */
export type PillTag =
  | { kind: "visibility"; tag: VisibilityTag }
  | { kind: "permanent" }
  | { kind: "health"; health: "disease" | "disorder" | "injury" }
  | { kind: "state"; state: "treated" | "calmed" };

export const visibilityPills = (vis: Visibility): PillTag[] => vis.map((tag) => ({ kind: "visibility", tag }));

/** An item or player mark's visibility pills, from the shared table the view is tested against. */
export const markPills = (mark: MarkId): PillTag[] => visibilityPills(MARK_VISIBILITY[mark]);

/** A status's pills: visibility, Permanent, its kind, then Treated or Calmed. */
export function statusPills(id: string, statuses: readonly string[], calmed: readonly string[] = []): PillTag[] {
  const health = statusKind(DEFAULT_CONFIG, id);
  return [
    ...visibilityPills(statusVisibility(id)),
    ...(PERMANENT_STATUS_IDS.includes(id) ? [{ kind: "permanent" } as const] : []),
    ...(health ? [{ kind: "health", health } as const] : []),
    ...(calmed.includes(id) ? [{ kind: "state", state: "calmed" } as const] : isTreated(id, statuses) ? [{ kind: "state", state: "treated" } as const] : []),
  ];
}

function pillKey(tag: PillTag): string {
  switch (tag.kind) {
    case "visibility":
      return tag.tag.kind;
    case "permanent":
      return "permanent";
    case "health":
      return tag.health;
    case "state":
      return tag.state;
  }
}

function pillLabel(t: TFunction, tag: PillTag): string {
  switch (tag.kind) {
    case "visibility": {
      const v = tag.tag;
      if (v.kind === "confidential") return t(($) => $.tag.confidential, { group: t(($) => $.tag.group[v.group]) });
      if (v.kind === "expertise") return t(($) => $.tag.expertise, { skill: t(dynamicKey(`skills.names.${v.skill}`), { defaultValue: v.skill }) });
      const kind = v.kind;
      return t(($) => $.tag[kind]);
    }
    case "permanent":
      return t(($) => $.tag.permanent);
    case "health":
      return t(($) => $.tag[tag.health]);
    case "state":
      return t(($) => $.tag[tag.state]);
  }
}

/** A row of pills; each tag gets its colour from `data-tag` (primitives.css), but the word carries the meaning. */
export function TagPills({ tags }: { tags: readonly PillTag[] }) {
  const { t } = useTranslation();
  if (tags.length === 0) return null;
  return (
    <ul className="tag-pills" aria-label={t(($) => $.tag.label)}>
      {tags.map((tag, i) => (
        // The list is built fresh from fixed tables, so positions are stable.
        <li key={i} className={tag.kind === "state" ? "tag-pill tag-pill-outline" : "tag-pill"} data-tag={pillKey(tag)}>
          {pillLabel(t, tag)}
        </li>
      ))}
    </ul>
  );
}

/** An icon button that opens a card with its name, its pills and, when there is one, a description. */
export function StatusIcon({
  icon,
  iconClass,
  name,
  description,
  tags = [],
  children,
}: {
  icon: string;
  /** A class that recolours the icon (`statusIconClass`). */
  iconClass?: string | undefined;
  name: string;
  description?: string | undefined;
  tags?: readonly PillTag[];
  children?: React.ReactNode;
}) {
  // A description with several lines is a list, as a skill's effects are (SkillSlots.tsx); one line stays a paragraph.
  const lines = description?.split("\n").filter(Boolean) ?? [];
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} className="status-icon" aria-label={name}>
        <img src={icon} className={iconClass} alt="" />
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card status-card">
            <strong>{name}</strong>
            <TagPills tags={tags} />
            {lines.length === 1 && (
              <p>
                <RichText text={lines[0]!} />
              </p>
            )}
            {lines.length > 1 && (
              <ul>
                {lines.map((line, i) => (
                  <li key={i}>
                    <RichText text={line} />
                  </li>
                ))}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
