import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { MUSH_CHANNEL, type PlayerView } from "@mush2/shared";
import { lyingSprite } from "../art/assets.ts";

/**
 * What a dead player sees where the room was: they see nothing room-based (#45), so the room
 * view is replaced by this notice. The iTrackie still shows the channels the view lets them read.
 * `watchId` (a live multiplayer game's room) adds a link to watch the ship as any spectator does (#846).
 */
export function DeathNotice({ view, watchId }: { view: PlayerView; watchId?: string | undefined }) {
  const { t } = useTranslation();
  const lying = lyingSprite(view.you.character);
  return (
    <section className="death-notice">
      {lying && <div className="death-notice-sprite" style={lying} />}
      <h2>{t(($) => $.death.title)}</h2>
      <p>{view.readChannels.includes(MUSH_CHANNEL) ? t(($) => $.death.bodyMush) : t(($) => $.death.body)}</p>
      {view.phase !== "ended" && <p className="sub">{t(($) => $.death.leave)}</p>}
      {view.phase !== "ended" && watchId && (
        <p>
          <Link to={`/watch/${encodeURIComponent(watchId)}`}>{t(($) => $.death.watch)}</Link>
        </p>
      )}
    </section>
  );
}
