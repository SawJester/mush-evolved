// A body's hidden side in the inspect panel, in a replay's all-seeing mode only (#371): its account name, its HP,
// morale, AP and MP drawn with the bars a player sees for themselves (`SelfHud`), and its spores (a Mush) or
// contamination (a human). The role icon sits before the name in the panel's head (`RoleIcon`); statuses and inventory reuse the
// panel's own `StatusIcons` and carried row.

import type { SeatReveal } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { AP_PIP, CONTAMINATED_ICON, HP_ICON, HP_PIP, MORALE_ICON, MORALE_PIP, MP_PIP, SPORE_ICON } from "../art/assets.ts";
import { playerName } from "../i18n/playerName.ts";
import { PipBar } from "./PipBar.tsx";

export function RevealedStats({ seat }: { seat: SeatReveal }) {
  const { t } = useTranslation();
  const { you, max, name, deleted, isBot } = seat;
  const mush = you.role === "mush";
  return (
    <div className="replay-revealed">
      {/* Missing until the game's summary loads: say nothing, not that the name is hidden. */}
      {name !== undefined && <p className="replay-account">{playerName(t, { name, isBot, ...(deleted && { deleted }) })}</p>}
      <PipBar label={t(($) => $.stat.hp)} value={you.hp} max={max.hp} pip={HP_PIP} icon={HP_ICON} bigIcon thin plainIcon />
      <PipBar label={t(($) => $.stat.morale)} value={you.morale} max={max.morale} pip={MORALE_PIP} icon={MORALE_ICON} bigIcon thin plainIcon />
      <PipBar label={t(($) => $.stat.ap)} value={you.ap} max={max.ap} pip={AP_PIP} />
      <PipBar label={t(($) => $.stat.mp)} value={you.mp} max={max.mp} pip={MP_PIP} />
      <p className="replay-infection">
        <img src={mush ? SPORE_ICON : CONTAMINATED_ICON} alt="" />
        <span>{mush ? t(($) => $.replay.spores, { count: you.spores }) : t(($) => $.replay.contamination, { count: seat.contamination })}</span>
      </p>
    </div>
  );
}
