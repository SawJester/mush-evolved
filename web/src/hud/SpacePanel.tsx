// What the room view shows while you are out in space after ejecting (owner, 2026-12-18, #390): a place of your own with
// no doors, drawn as a plain panel like the lost one (LostPanel.tsx). Your items are in the inventory panel as anywhere.

import type { PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";

interface Props {
  view: PlayerView;
}

export function SpacePanel({ view }: Props) {
  const { t } = useTranslation();
  const names = useNames();
  return (
    <section className="iso-room space-cockpit patrol-cockpit lost-panel" aria-label={names.room(view.you.room)}>
      <h2>{t(($) => $.expedition.space.heading)}</h2>
      <p>{t(($) => $.expedition.space.text)}</p>
    </section>
  );
}
