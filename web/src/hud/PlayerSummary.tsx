// Who you are and your stats on phones: the ID card over the room view's top-left corner, as the desktop's (SelfHud) is.
// It is styled after the desktop one: your portrait (tap to inspect yourself), your name, titles and faction (in its colour), and
// your stats two rows deep: AP over MP, HP over morale (values only; each one's tooltip has its capacity and a pip bar),
// then your other resources, in a column the card's full height, in as many columns as fit.

import { Popover } from "@base-ui/react/popover";
import { DEFAULT_CONFIG, characterGivenName, type CharacterId, type GloryCause, type PlayerView, type TitleId } from "@mush2/shared";
import { RichText } from "../emotes/Emote.tsx";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { useNames } from "../i18n/names.ts";
import { memo, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AP_PIP, HP_ICON, HP_PIP, MORALE_ICON, MORALE_PIP, MP_PIP, TITLE_ICONS, TRIUMPH_ICONS, bustIcon } from "../art/assets.ts";
import { apColumnHeight } from "./apGauge.ts";
import { PipBar } from "./PipBar.tsx";
import { ResourceGrid } from "./ResourceChips.tsx";
import { StatInfo, type Stat } from "./StatInfo.tsx";
import { sameYouExceptSpot } from "./viewCompare.ts";

/** Your faction, as the key under `faction.*` in the locales. */
export function factionOf(view: PlayerView) {
  const { role, alpha } = view.you;
  return role === "human" ? "human" : alpha ? "alphaMush" : "betaMush";
}

/** Your faction name and high-level win goals in a popover (hover, focus, or tap). */
export function FactionInfo({ view, className, children }: { view: PlayerView; className: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} nativeButton={false} render={<span role="button" tabIndex={0} />} className={className}>
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card">
            <strong>{t(($) => $.faction[factionOf(view)].name)}</strong>
            <p>{t(($) => $.faction.goal[view.you.role])}</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The glory causes paid only to whoever plays `character` (`config.glory[…].character`), in config order. */
function characterGloryCauses(character: CharacterId): GloryCause[] {
  return (Object.entries(DEFAULT_CONFIG.glory) as [GloryCause, { character?: CharacterId }][]).filter(([, rule]) => rule.character === character).map(([cause]) => cause);
}

/**
 * Your own glory on the ID card (#549): the real score (Mush score for a Mush), shown once. Opening the popover
 * (hover, focus, or tap) explains it and, for a Mush, shows the human-ledger figure ("as a human: X") so they can
 * quote it in chat. Hidden while comatose (`you.glory === null`).
 */
export function GloryBadge({ view, className }: { view: PlayerView; className?: string }) {
  const { t, i18n } = useTranslation();
  const { glory, role } = view.you;
  if (glory === null) return null;
  const fmt = new Intl.NumberFormat(i18n.language);
  const score = fmt.format(glory.score);
  const icon = TRIUMPH_ICONS[role === "mush" ? "mush_triumph" : "triumph"]!;
  const paths = characterGloryCauses(view.you.character);
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={200}
        nativeButton={false}
        render={<span role="button" tabIndex={0} />}
        className={className ? `glory-badge ${className}` : "glory-badge"}
        aria-label={t(($) => $.glory.aria, { score })}
      >
        <img src={icon} alt="" />
        <span>{score}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card">
            <strong>{t(($) => $.glory.label)}</strong>
            <p>{t(($) => $.glory.description)}</p>
            {paths.length > 0 && (
              <>
                <strong className="glory-path-heading">{t(($) => $.glory.pathHeading)}</strong>
                <ul className="glory-paths">
                  {paths.map((cause) => (
                    <li key={cause}>
                      <RichText text={t(dynamicKey(`glory.paths.${cause}`), { points: fmt.format(DEFAULT_CONFIG.glory[cause].points) })} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {role === "mush" && <p className="glory-as-human">{t(($) => $.glory.asHuman, { score: fmt.format(glory.asHuman) })}</p>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Your portrait, as on the desktop ID card: tapping it inspects you (the Inspect panel). */
function SelfPortrait({ view, onInspect }: { view: PlayerView; onInspect: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="id-open" aria-label={t(($) => $.inspect.self, { character: characterGivenName(view.you.character) })} onClick={onInspect}>
      <span className="id-portrait">
        <img className="avatar" src={bustIcon(view.you.character)} alt="" />
      </span>
    </button>
  );
}

/** Each stat's pip art, as the desktop HUD draws it. */
const PIPS: Record<Stat, { pip: string; icon?: string; thin?: boolean }> = {
  ap: { pip: AP_PIP },
  mp: { pip: MP_PIP },
  hp: { pip: HP_PIP, icon: HP_ICON, thin: true },
  morale: { pip: MORALE_PIP, icon: MORALE_ICON, thin: true },
};

/**
 * One stat as a small icon + value chip, for the phone layout where the pip bars take too much room. Its capacity is left
 * to the card tapping it opens (StatInfo, which also names it for screen readers), with the stat's pip bar standing beside it.
 */
function StatChip({ stat, view, value, max, icon, big = false }: { stat: Stat; view: PlayerView; value: number; max: number; icon: string; big?: boolean }) {
  const { t } = useTranslation();
  const { pip, icon: barIcon, thin = false } = PIPS[stat];
  const bar = (
    <PipBar
      label={t(($) => $.stat[stat])}
      value={value}
      max={max}
      pip={pip}
      {...(barIcon ? { icon: barIcon, bigIcon: true, plainIcon: true } : {})}
      thin={thin}
      vertical
      height={apColumnHeight(max)}
    />
  );
  return (
    <StatInfo stat={stat} view={view} value={value} max={max} bar={bar}>
      <span className="stat-chip">
        <img className={big ? "big" : undefined} src={icon} alt="" />
        <span>{value}</span>
      </span>
    </StatInfo>
  );
}

/** One title you hold, as its icon alone; opening the popover (hover, focus, or tap) says what it is and what it does. */
function HeldTitleIcon({ id }: { id: TitleId }) {
  const { t } = useTranslation();
  const names = useNames();
  const name = names.title(id);
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} nativeButton={false} render={<span role="button" tabIndex={0} />} className="id-title-badge" aria-label={name}>
        <img src={TITLE_ICONS[id]} alt="" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card">
            <strong>{name}</strong>
            <p>{t(($) => $.titles.effects[id])}</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The ID card's icon-only row under your name: glory first, then any titles you hold. */
export function IdBadges({ view }: { view: PlayerView }) {
  const held = view.titles.filter((title) => title.holder === view.you.character);
  if (view.you.glory === null && held.length === 0) return null;
  return (
    <div className="id-badges">
      <GloryBadge view={view} />
      {held.map((title) => (
        <HeldTitleIcon key={title.id} id={title.id} />
      ))}
    </div>
  );
}

/** `tags` (AI paused) go under your name, faction, glory and titles. `onInspect` opens the Inspect panel on you. */
export const PlayerSummary = memo(function PlayerSummary({ view, tags, onInspect }: { view: PlayerView; tags: ReactNode; onInspect: () => void }) {
  const { t } = useTranslation();
  const { you } = view;
  const statsRef = useRef<HTMLDivElement>(null);
  return (
    <div className={`nameplate ${you.role}`}>
      <SelfPortrait view={view} onInspect={onInspect} />
      <div className="who">
        <strong className="id-value id-name">{characterGivenName(you.character)}</strong>
        <FactionInfo view={view} className="nameplate-faction">
          {t(($) => $.faction[factionOf(view)].name)}
        </FactionInfo>
        <IdBadges view={view} />
        {tags && <span className="nameplate-tags">{tags}</span>}
      </div>
      {/* Two rows, filled a column at a time: AP over MP, HP over morale, then the resources. */}
      <div className="stat-chips" ref={statsRef}>
        <StatChip stat="ap" view={view} value={you.ap} max={view.maxAp} icon={AP_PIP} />
        <StatChip stat="mp" view={view} value={you.mp} max={view.maxMp} icon={MP_PIP} />
        <StatChip stat="hp" view={view} value={you.hp} max={view.maxHp} icon={HP_ICON} big />
        <StatChip stat="morale" view={view} value={you.morale} max={view.maxMorale} icon={MORALE_ICON} big />
        <ResourceGrid view={view} gridRef={statsRef} />
      </div>
    </div>
  );
}, (a, b) => {
  const [v, w] = [a.view, b.view];
  return (
    a.tags === b.tags &&
    a.onInspect === b.onInspect &&
    sameYouExceptSpot(v.you, w.you) &&
    v.maxHp === w.maxHp &&
    v.maxMorale === w.maxMorale &&
    v.maxAp === w.maxAp &&
    v.maxMp === w.maxMp &&
    v.titles === w.titles &&
    v.movement === w.movement &&
    v.caps === w.caps &&
    v.statuses === w.statuses &&
    v.cycle === w.cycle &&
    v.config.gardenRoom === w.config.gardenRoom
  );
});
