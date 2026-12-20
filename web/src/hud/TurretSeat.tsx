// The ship's six turrets as both space scenes draw them (PatrolCockpit.tsx, TurretCockpit.tsx; owner, 2026-12-10): a
// grid of three rows and two columns, Bravo's turrets on the left with their charges to their left and Alpha's on the
// right with their charges to their right. Each is half size and drawn as it stands in its own room (its turret sprite,
// without the struts under it, its chair and whoever sits on it, seated as in the room view), so they all differ as they
// do on the ship. Each column's seats line up one over the other: each turret is drawn centred on its seat, in a column
// as wide as its widest. Like the rest of the scene's art, the grid grows with the UI scale (space.css).

import { placedEquipment, terminalChairs, type CharacterId, type PlayerView, type RoomId, type ShipLayout } from "@mush2/shared";
import { useMemo, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { FX_CHARGE, sittingFrame } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { atlasUrl } from "../iso/shipLayout.ts";
import { aboveRim, bounds, placeRoom } from "../iso/placement.ts";
import { chairAt, seatFor } from "../iso/IsoRoom.tsx";
import { FxSprite } from "./FxSprite.tsx";

/** The room a turret's equipment id (`LASER_TURRET_A_1:TURRET_COMMAND`) stands in. */
const roomOf = (turret: string) => turret.split(":")[0] as RoomId;

/**
 * The six turrets (`view.hunters.turrets`, with `gunners`), Bravo's in the left column and Alpha's in the right, each
 * column in room order from the top. Nothing for a viewer the view leaves the turrets out for.
 */
export function ShipTurrets({ view, layout }: { view: PlayerView; layout: ShipLayout | undefined }) {
  const { turrets, gunners } = view.hunters;
  if (!turrets) return null;
  const ids = Object.keys(turrets).sort();
  const column = (side: "A" | "B") => ids.filter((id) => roomOf(id).startsWith(`LASER_TURRET_${side}_`)); // i18n-ignore: room ids
  const bravo = column("B");
  const alpha = column("A");
  const rows = Math.max(bravo.length, alpha.length);
  return (
    <div className="space-turrets">
      {Array.from({ length: rows }, (_, i) => [bravo[i], alpha[i]]).flatMap(([b, a], i) => [
        b ? <ShipTurret key={b} layout={layout} turret={b} gunner={gunners?.[b]} charges={turrets[b] ?? 0} side="bravo" /> : <Gap key={`b${i}`} />,
        a ? <ShipTurret key={a} layout={layout} turret={a} gunner={gunners?.[a]} charges={turrets[a] ?? 0} side="alpha" /> : <Gap key={`a${i}`} />,
      ])}
    </div>
  );
}

/** A missing turret's two cells, so the next one stays in its column. */
const Gap = () => (
  <>
    <span />
    <span />
  </>
);

/**
 * One turret in the grid (two of its four columns: `display: contents`): the turret at half size and its charges (a
 * charge icon and the number) on its outer side.
 */
function ShipTurret({ layout, turret, gunner, charges, side }: { layout: ShipLayout | undefined; turret: string; gunner: CharacterId | undefined; charges: number; side: "alpha" | "bravo" }) {
  const { t } = useTranslation();
  const names = useNames();
  const room = names.room(roomOf(turret));
  const count = (
    <span className="space-turret-charges" aria-hidden="true">
      <FxSprite slice={FX_CHARGE} />
      <span className="space-turret-count">{charges}</span>
    </span>
  );
  return (
    <span className={`space-turret ${side}`}>
      {side === "bravo" && count}
      <TurretSeat layout={layout} turret={turret} character={gunner} />
      {side === "alpha" && count}
      <span className="sr-only">{gunner ? t(($) => $.turret.seatManned, { room, name: names.character(gunner), charges }) : t(($) => $.turret.seatEmpty, { room, charges })}</span>
    </span>
  );
}

/**
 * The turret, its chair and whoever sits on it (the chair empty with no `character`), at half size, placed and ordered
 * by the room view's own code (`placeRoom`) as in its turret room, so they line up as they do there; someone down in a
 * sunken turret is cut off at its front rim (`aboveRim`), as there. The box keeps the sitter's place even when the chair
 * is empty, and is as wide on either side of the seat's middle, so turrets centred in a column have their seats in
 * line. Nothing is drawn until the art has loaded.
 */
function TurretSeat({ layout, turret, character }: { layout: ShipLayout | undefined; turret: string; character?: CharacterId }) {
  const parts = useMemo(() => {
    const roomId = roomOf(turret);
    const room = layout?.rooms.find((r) => r.id === roomId);
    const placed = room && placedEquipment(room).find((e) => e.id === turret);
    const tile = placed && room.tiles[placed.tile];
    if (!layout || !room || !tile) return null;
    const chair = terminalChairs(roomId, turret)[0] ?? { x: tile.x, y: tile.y };
    const sprites = placeRoom(layout, room, [{ id: "you", cell: chair, width: 32, height: 48 }]);
    const onChair = (cell: { x: number; y: number }) => cell.x === chair.x && cell.y === chair.y;
    // The turret alone (not the struts under Center Bravo's), the chair, and the sitter.
    const gunKey = `t${placed.tile}`;
    const here = sprites.filter((p) => p.kind === "actor" || p.key === gunKey || (onChair(p.cell) && layout.slices[p.slice]?.flags.includes("chair")));
    const gun = here.find((p) => p.key === gunKey);
    const actor = here.find((p) => p.kind === "actor");
    const rim = gun && actor && aboveRim(gun, actor.left, actor.top);
    const box = bounds(here);
    // How far the box reaches either side of the seat's middle, and how far right that moves the art.
    const middle = actor ? actor.left - box.minX + actor.width / 2 : box.width / 2;
    const reach = Math.max(middle, box.width - middle);
    return { here, box, reach, shift: reach - middle, seat: seatFor(chairAt(layout, room, chair) || undefined), rim };
  }, [layout, turret]);
  if (!layout || !parts) return null;
  const { here, box, reach, shift, seat, rim } = parts;
  return (
    <span className="turret-seat" style={{ width: reach, height: box.height / 2 }} aria-hidden="true">
      <span className="turret-seat-art" style={{ left: shift / 2, width: box.width, height: box.height }}>
        {here.map((p) => {
          const sitting = p.kind === "actor" ? sittingFrame(character, seat.facing) : undefined;
          const url = p.kind === "actor" ? sitting?.url : atlasUrl(layout, p.sheet);
          if (!url) return null;
          const flip = sitting ? seat.flip : p.flipX;
          // The rim's polygon is in the picture as shown; the clip is applied before the mirroring, so mirror it back.
          const clip = sitting && rim && `polygon(${rim.map(([x, y]) => `${flip ? p.width - x : x}px ${y}px`).join(", ")})`;
          const style: CSSProperties = {
            left: p.left - box.minX,
            top: p.top - box.minY,
            width: sitting ? sitting.width : p.width,
            height: sitting ? sitting.height : p.height,
            zIndex: p.order,
            backgroundImage: `url(${url})`,
            backgroundPosition: `-${sitting ? sitting.sx : p.sx}px -${sitting ? sitting.sy : p.sy}px`,
            transform: flip ? "scaleX(-1)" : undefined,
            clipPath: clip || undefined,
          };
          return <span key={p.key} className="fx-sprite" style={style} />;
        })}
      </span>
    </span>
  );
}
