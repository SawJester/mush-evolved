// What the room view shows while a turret's window is open (owner, 2026-12-05): the patrol cockpit's space scene
// (PatrolCockpit.tsx), mirrored. The turret sits in the lower left, just above the bar, aiming up and to the right; the
// target is in the middle and the rest of the pack in the upper right, and the stars stream the other way. Every turret
// is drawn as Center Alpha's turret (`turret_alpha`) with its chair and you seated on it, with no name or readout under it. The bar has the turret's
// charges, Shoot between the target arrows, and Leave, which closes the window (as Escape does). The hunters come from
// `view.hunters`, sent only to the living in a turret room, like the window this replaced.

import type { Action, CharacterId, EquipmentView, PlayerView, ShipLayout } from "@mush2/shared";
import { useMemo, type CSSProperties, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { atlasUrl } from "../iso/shipLayout.ts";
import { bounds, placeRoom } from "../iso/placement.ts";
import { chairAt, seatFor } from "../iso/IsoRoom.tsx";
import { sittingFrame } from "../art/assets.ts";
import { SpaceScene } from "./PatrolCockpit.tsx";

interface Props {
  terminal: EquipmentView;
  view: PlayerView;
  /** The ship's art, for the turret's sprite; none is drawn until it loads. */
  layout: ShipLayout | undefined;
  onAction: (action: Action) => void;
  onLeave: () => void;
}

/** Center Alpha's turret room in the art: its turret (`turret_alpha` frame 1, aiming up and to the right) and the chair
    on the same cell are what the cockpit draws, with you seated on it. */
const TURRET_ROOM = "LASER_TURRET_A_1"; // i18n-ignore: art room id
const TURRET_SLICE = "turret_alpha"; // i18n-ignore: slice name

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
      className="turret-cockpit"
      label={t("turret.manning")}
      craft={
        <span className="space-sway">
          <TurretSeat layout={layout} character={view.you.character} />
        </span>
      }
      charges={turrets[terminal.id] ?? 0}
      shootFor={(id) => view.actions.find(({ action: a }) => a.type === "turret_attack" && a.equipment === terminal.id && a.hunter === id)}
      onAction={onAction}
      onKeyDown={onKeyDown}
    >
      <button type="button" onClick={onLeave}>
        {t("turret.leave")}
      </button>
    </SpaceScene>
  );
}

/**
 * The turret, its chair and you sitting on it, at 1x, placed and ordered by the room view's own code (`placeRoom`) as
 * in Center Alpha's turret room, so they line up as they do there. Nothing is drawn until the art has loaded.
 */
function TurretSeat({ layout, character }: { layout: ShipLayout | undefined; character: CharacterId }) {
  const parts = useMemo(() => {
    const room = layout?.rooms.find((r) => r.id === TURRET_ROOM);
    const turret = room?.tiles.find((t) => t.slice === TURRET_SLICE);
    if (!layout || !room || !turret) return null;
    const cell = { x: turret.x, y: turret.y };
    const placed = placeRoom(layout, room, [{ id: "you", cell, width: 32, height: 48 }]);
    const here = placed.filter((p) => p.cell.x === cell.x && p.cell.y === cell.y && (p.kind === "actor" || p.slice === TURRET_SLICE || layout.slices[p.slice]?.flags.includes("chair")));
    const box = bounds(here);
    return { here, box, seat: seatFor(chairAt(layout, room, cell) || undefined) };
  }, [layout]);
  if (!layout || !parts) return null;
  const { here, box, seat } = parts;
  return (
    <span className="turret-seat" style={{ width: box.width, height: box.height }} aria-hidden="true">
      {here.map((p) => {
        const sitting = p.kind === "actor" ? sittingFrame(character, seat.facing) : undefined;
        const url = p.kind === "actor" ? sitting?.url : atlasUrl(layout, p.sheet);
        if (!url) return null;
        const sx = sitting ? sitting.sx : p.sx;
        const sy = sitting ? sitting.sy : p.sy;
        const style: CSSProperties = {
          left: p.left - box.minX,
          top: p.top - box.minY,
          width: sitting ? sitting.width : p.width,
          height: sitting ? sitting.height : p.height,
          zIndex: p.order,
          backgroundImage: `url(${url})`,
          backgroundPosition: `-${sx}px -${sy}px`,
          transform: (sitting ? seat.flip : p.flipX) ? "scaleX(-1)" : undefined,
        };
        return <span key={p.key} className="fx-sprite" style={style} />;
      })}
    </span>
  );
}
