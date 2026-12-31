// The crew bar (owner, 2026-11-21, 2026-11-29): one of the original's small figures per seat, tightly packed, in the desktop top
// bar, left of the actions (phones get the `compact` button in the top strip instead). Grouped: the living, then the living Mush
// (all of them with names for Mush; the anonymous living alpha Mush count for humans), the empty seats as cryo sleepers
// (during pre-selection, the bodies whose player left, #529, and the lineup's characters nobody plays, with sprites like the rest), the dead, then the dead Mush (all of them for everyone).
// Who is Mush comes from the view's `mush` flag (sent to Mush for all Mush, and to everyone for dead Mush) plus
// `livingAlphaMush` for a human's anonymous living Mush count: Mush icons in the bar, unknown crew members (#576) in the popover.
// Hover, focus or tap opens a popover with each group's count and who is in it: each member's standing sprite with
// their given name underneath (for a human, the living section lists all living crewmates and the Mush section shows one
// unknown crew member per living alpha Mush, without names).
// Phones get `compact` in the top strip: one living figure and how many are alive (human or Mush, not the cryo sleepers),
// styled as a ship resource (icon and value), opening the same popover.

import { Popover } from "@base-ui/react/popover";
import type { CharacterId, PlayerView, Role } from "@mush2/shared";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { CREW_ICONS, standingSprite } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { UnknownFigure } from "./UnknownFigure.tsx";
import { sameCrewState } from "./viewCompare.ts";

export type CrewGroup = keyof typeof CREW_ICONS;
const GROUPS: readonly CrewGroup[] = ["alive", "mush", "cryo", "dead", "deadMush"];

/** You, when the view has a real self; an observer (#652) has none. */
export interface CrewSelf {
  character: CharacterId;
  role: Role;
  alive: boolean;
}

export interface CrewProps {
  players: PlayerView["players"];
  /** Nothing without a self (an observer): no seat is yours, and every Mush flagged in `players` shows by name. */
  you?: CrewSelf | undefined;
  seats: number;
  /** Before the Mush are chosen, unclaimed bodies (#529) show as cryo; after, as the living they are. */
  preselection: boolean;
  /** In pre-selection, the lineup's characters nobody aboard plays (the view's `sleepers`): shown as the cryo sleepers when they fill the empty seats exactly. */
  sleepers?: readonly CharacterId[];
  /** Living alpha Mush aboard: shown to humans (and room-public observers) as anonymous Mush icons in the bar and unknown crew members (#576) in the popover. */
  livingAlphaMush?: number;
  /** Override whether living Mush are shown as anonymous count (true for room-public observer, false for all-seeing observer). */
  anonymousMush?: boolean;
  /** Custom ship name chosen by Ship naming (#744); absent keeps "Daedalus". */
  shipName?: string | undefined;
}

/** Each group's characters (crew order, you first) and how many seats are empty. Pure: the view says who is Mush. */
export function crewGroups({ players, you, seats, preselection, sleepers = [] }: CrewProps): { characters: Record<CrewGroup, CharacterId[]>; cryo: number } {
  const characters: Record<CrewGroup, CharacterId[]> = { alive: [], mush: [], cryo: [], dead: [], deadMush: [] };
  const place = (character: CharacterId, alive: boolean, mush: boolean) =>
    characters[alive ? (mush ? "mush" : "alive") : mush ? "deadMush" : "dead"].push(character);
  if (you) place(you.character, you.alive, you.role === "mush");
  for (const p of players) {
    if (preselection && p.unclaimed) characters.cryo.push(p.character);
    else place(p.character, p.alive, p.mush === true);
  }
  // Unclaimed bodies take no seat (#529): the empty seats plus them.
  const empty = Math.max(0, seats - (players.length - characters.cryo.length) - (you ? 1 : 0));
  // The empty seats are the unclaimed bodies plus the sleepers when the lineup has exactly one character per seat
  // (it does by default); with fewer seats it isn't known which sleepers will board, so they stay anonymous.
  if (preselection && characters.cryo.length + sleepers.length === empty) characters.cryo.push(...sleepers);
  return { characters, cryo: Math.max(empty, characters.cryo.length) };
}

export const CrewBar = memo(function CrewBar({ compact = false, livingAlphaMush = 0, ...props }: CrewProps & { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const { characters, cryo } = crewGroups(props);
  // Humans and room-public observers see living Mush as an anonymous count; Mush and all-seeing observers see flagged Mush by name.
  const anonymousMush = props.anonymousMush ?? props.you?.role === "human";
  const humanMush = anonymousMush ? livingAlphaMush : 0;
  const barCount = (group: CrewGroup) =>
    group === "cryo"
      ? cryo
      : group === "alive"
        ? Math.max(0, characters.alive.length - humanMush)
        : group === "mush" && anonymousMush
          ? humanMush
          : characters[group].length;
  const popoverCount = (group: CrewGroup) => (group === "cryo" ? cryo : group === "mush" && anonymousMush ? humanMush : characters[group].length);
  const barShown = GROUPS.filter((g) => barCount(g) > 0);
  const popoverShown = GROUPS.filter((g) => popoverCount(g) > 0);
  const living = characters.alive.length + characters.mush.length;
  const summary = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(barShown.map((g) => t(($) => $.crew.count[g], { count: barCount(g) })));
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={200}
        nativeButton={false}
        render={<span role="button" tabIndex={0} />}
        className={compact ? "ship-resource crew-button" : "crew-bar"}
        aria-label={t(($) => $.crew.label, { summary })}
      >
        {compact ? (
          <>
            <img src={CREW_ICONS.alive} alt="" width={7} height={15} />
            <span className="ship-resource-value">{living}</span>
          </>
        ) : (
          barShown.map((g) => Array.from({ length: barCount(g) }, (_, i) => <img key={`${g}${i}`} src={CREW_ICONS[g]} alt="" width={7} height={15} />))
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} {...(compact ? { align: "end" as const } : {})}>
          <Popover.Popup className="tooltip resource-card crew-card">
            <strong>{props.shipName ? t(($) => $.crew.titleNamed, { ship: props.shipName }) : t(($) => $.crew.title)}</strong>
            {popoverShown.map((g) => (
              <section key={g} className="crew-group">
                <h3 className="title-section-heading">
                  <img src={CREW_ICONS[g]} alt="" />
                  <span>{t(($) => $.crew.count[g], { count: popoverCount(g) })}</span>
                </h3>
                {g === "mush" && humanMush > 0 && (
                  <ul className="crew-figures">
                    {Array.from({ length: humanMush }, (_, i) => (
                      <li key={i}>
                        <UnknownFigure className="crew-figure" width={32} height={48} label={t(($) => $.crew.unknown)} />
                      </li>
                    ))}
                  </ul>
                )}
                {characters[g].length > 0 && (
                  <ul className="crew-figures">
                    {characters[g].map((c) => (
                      <li key={c}>
                        <span className="crew-figure" style={standingSprite(c)} aria-hidden="true" />
                        <span className="crew-figure-name">{names.characterGiven(c)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}, (a, b) =>
  a.compact === b.compact &&
  a.livingAlphaMush === b.livingAlphaMush &&
  a.seats === b.seats &&
  a.preselection === b.preselection &&
  a.sleepers === b.sleepers &&
  a.anonymousMush === b.anonymousMush &&
  a.shipName === b.shipName &&
  a.you?.character === b.you?.character &&
  a.you?.role === b.you?.role &&
  a.you?.alive === b.you?.alive &&
  sameCrewState(a.players, b.players));

/** The crew bar's props from a view; with `observer`, without `view.you` (a placeholder, not a crewmate). */
export const crewProps = (view: PlayerView, observer = false, anonymousMush?: boolean): CrewProps => ({
  players: view.players,
  ...(!observer && { you: { character: view.you.character, role: view.you.role, alive: view.you.alive } }),
  seats: view.config.seats,
  preselection: view.preselection,
  livingAlphaMush: view.livingAlphaMush,
  sleepers: view.sleepers,
  ...(view.shipName !== undefined && { shipName: view.shipName }),
  ...(anonymousMush !== undefined && { anonymousMush }),
});
