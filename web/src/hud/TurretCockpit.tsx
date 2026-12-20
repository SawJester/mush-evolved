// What the room view shows while a turret's window is open (owner, 2026-12-05): the patrol cockpit's space scene
// (PatrolCockpit.tsx), laid out the same, with the hunters in the same places (owner, 2026-12-10). Where the patrol
// ship flies there is nothing. The ship's six turrets are in the scene's grid (TurretSeat.tsx), yours among them with
// you seated in it. The bar has the turret's charges, Shoot between the target arrows, and Leave, which closes the
// window (as Escape does). The hunters come from `view.hunters`, sent only to gunners.

import type { Action, EquipmentView, PlayerView, ShipLayout } from "@mush2/shared";
import type { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { SpaceScene } from "./PatrolCockpit.tsx";

interface Props {
  terminal: EquipmentView;
  view: PlayerView;
  /** The ship's art, for the turrets' sprites; none is drawn until it loads. */
  layout: ShipLayout | undefined;
  onAction: (action: Action) => void;
  onLeave: () => void;
}

export function TurretCockpit({ terminal, view, layout, onAction, onLeave }: Props) {
  const { t } = useTranslation();
  const { turrets } = view.hunters;
  if (!turrets) return null;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    onLeave();
  };
  return (
    <SpaceScene
      view={view}
      layout={layout}
      className="turret-cockpit"
      label={t(($) => $.turret.manning)}
      charges={turrets[terminal.id] ?? 0}
      shootFor={(id) => view.actions.find(({ action: a }) => a.type === "turret_attack" && a.equipment === terminal.id && a.hunter === id)}
      onAction={onAction}
      onKeyDown={onKeyDown}
    >
      <button type="button" onClick={onLeave}>
        {t(($) => $.turret.leave)}
      </button>
    </SpaceScene>
  );
}
