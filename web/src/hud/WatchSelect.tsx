import { Select } from "@base-ui/react/select";
import { useTranslation } from "react-i18next";
import type { PlayerId, PlayerView } from "@mush2/shared";
import { ArtImg } from "../art/ArtImg.tsx";
import { bustIcon, TAB_ICONS } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { Hint } from "./IconButton.tsx";

/** Select's value for watching no one (Base UI items need a value; no body id is empty). */
const NONE = "";

/** The character of body `id` as `view` shows it (yourself or anyone in the crew). */
const characterOf = (view: PlayerView, id: PlayerId) => (view.you.id === id ? view.you.character : view.players.find((p) => p.id === id)?.character);

/**
 * Whom a dead Mush watches (#514): an icon button in the top bar (the room icon), glowing while watching. Its options are
 * None and each living Mush teammate (bust and name). Nothing when there is no one to watch, or in a replay (no `onWatch`).
 */
export function WatchSelect({ view, onWatch }: { view: PlayerView; onWatch?: ((target: PlayerId | null) => void) | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const targets = view.spectating?.targets ?? view.watchable ?? [];
  if (!onWatch || targets.length === 0) return null;
  const current = view.spectating ? view.you.id : NONE;
  return (
    <Select.Root value={current} onValueChange={(v) => v !== null && v !== current && onWatch(v === NONE ? null : v)}>
      <Hint label={t(($) => $.watch.label)}>
        <Select.Trigger className="icon-regular watch-select" aria-label={t(($) => $.watch.label)} data-watching={view.spectating ? "" : undefined}>
          <ArtImg src={TAB_ICONS.room} fit="center" />
        </Select.Trigger>
      </Hint>
      <Select.Portal>
        <Select.Positioner sideOffset={4} alignItemWithTrigger={false} className="feature-select-positioner">
          <Select.Popup className="feature-select-popup">
            <Select.List>
              <Select.Item value={NONE} className="feature-select-item watch-option">
                <Select.ItemText>{t(($) => $.watch.none)}</Select.ItemText>
              </Select.Item>
              {targets.map((id) => {
                const character = characterOf(view, id);
                return (
                  <Select.Item key={id} value={id} className="feature-select-item watch-option">
                    <img className="watch-bust" src={bustIcon(character)} alt="" />
                    <Select.ItemText>{character ? names.character(character) : id}</Select.ItemText>
                  </Select.Item>
                );
              })}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
