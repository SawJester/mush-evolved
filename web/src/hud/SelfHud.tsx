// Everything about you on desktop, as a HUD over the room view's top-left corner: your ID card (UI coherence step 7), a
// header band in your faction's colour, then a button that opens you in the inspect panel (your portrait, given name and the
// titles you hold, nothing when you hold none). At half size and split off by dividers: AP and MP to the right of the name,
// with your other resources (satiety first, as on phones) in a row under MP, and HP and morale in one row across the foot. On phones the
// summary lives in the top bar instead (PlayerSummary). Items are in the room view's InventoryOverlay.

import { memo } from "react";
import { characterGivenName, characterName, type PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { AP_PIP, HP_ICON, HP_PIP, MORALE_ICON, MORALE_PIP, MP_PIP, bustIcon } from "../art/assets.ts";
import { Hint } from "./IconButton.tsx";
import { PipBar } from "./PipBar.tsx";
import { FactionInfo, IdBadges, factionOf } from "./PlayerSummary.tsx";
import { CompactResourceChips } from "./ResourceChips.tsx";
import { StatInfo } from "./StatInfo.tsx";
import { sameYouExceptSpot } from "./viewCompare.ts";

export const SelfHud = memo(function SelfHud({ view, onInspect }: { view: PlayerView; onInspect: () => void }) {
  const { t } = useTranslation();
  const { you } = view;
  const name = characterName(you.character);
  return (
    <div className="self-hud-top">
      {/* The card isn't one button: each stat opens its own card, and a button can't hold other controls. */}
      <div className={`id-card hud-card ${you.role}`}>
        {/* Your own faction, on your own screen, as the stripe showed before: the band's colour and its text. */}
        <FactionInfo view={view} className="id-band">
          {t(($) => $.idCard.band[you.role])}
        </FactionInfo>
        <div className="id-identity">
          <Hint label={t(($) => $.faction[factionOf(view)].name)}>
            <button type="button" className="id-open" aria-label={t(($) => $.inspect.self, { character: name })} onClick={onInspect}>
              <span className="id-portrait">
                <img className="avatar" src={bustIcon(you.character)} alt="" />
              </span>
            </button>
          </Hint>
          <div className="id-fields">
            <button type="button" className="id-name-btn" aria-label={t(($) => $.inspect.self, { character: name })} onClick={onInspect}>
              <strong className="id-value id-name">{characterGivenName(you.character)}</strong>
            </button>
            <IdBadges view={view} />
          </div>
        </div>
        {/* Half size: health (HP and morale) across the foot; action (AP, MP and your other resources) right of identity. */}
        <span className="id-vitals">
          <StatInfo stat="hp" view={view} value={you.hp} max={view.maxHp}>
            <PipBar label={t(($) => $.stat.hp)} value={you.hp} max={view.maxHp} pip={HP_PIP} icon={HP_ICON} bigIcon thin plainIcon />
          </StatInfo>
          <StatInfo stat="morale" view={view} value={you.morale} max={view.maxMorale}>
            <PipBar label={t(($) => $.stat.morale)} value={you.morale} max={view.maxMorale} pip={MORALE_PIP} icon={MORALE_ICON} bigIcon thin plainIcon />
          </StatInfo>
        </span>
        <span className="id-points">
          <StatInfo stat="ap" view={view} value={you.ap} max={view.maxAp}>
            <PipBar label={t(($) => $.stat.ap)} value={you.ap} max={view.maxAp} pip={AP_PIP} />
          </StatInfo>
          <StatInfo stat="mp" view={view} value={you.mp} max={view.maxMp}>
            <PipBar label={t(($) => $.stat.mp)} value={you.mp} max={view.maxMp} pip={MP_PIP} />
          </StatInfo>
          {/* Home for resources that belong nowhere else (satiety, spores, free IT points, ...): a few show, the row opens them all. */}
          <CompactResourceChips view={view} />
        </span>
      </div>
    </div>
  );
}, (a, b) => {
  const [v, w] = [a.view, b.view];
  return (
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
