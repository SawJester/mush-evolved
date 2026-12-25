// Pure helpers for drawing Mush/derived/ship-plan.json (the minimap's deck
// plan). No DOM: shapes come out as SVG path data in plan cells.

import { GRAVITY_SIMULATOR, type Alerts, type CellRun, type RoomId, type ShipPlan } from "@mush2/shared";

/** One broken piece of equipment to highlight on the minimap. */
export interface MinimapBrokenEquipment {
  id: string;
  room: RoomId;
  equipment: string;
}

/**
 * Equipment to highlight as broken on the minimap: every reported equipment breakdown (by a player or by the
 * Anomaly detector), plus the Gravity Simulator when broken (its state is public on `alerts.gravity`).
 */
export function reportedBrokenEquipment(alerts: Pick<Alerts, "reports" | "gravity">): MinimapBrokenEquipment[] {
  const list: MinimapBrokenEquipment[] = alerts.reports.flatMap((r) =>
    r.kind === "equipment" ? [{ id: r.id, room: r.room, equipment: r.equipment }] : [],
  );
  if (alerts.gravity === "broken" && !list.some((e) => e.equipment === GRAVITY_SIMULATOR)) {
    list.push({ id: `LABORATORY:${GRAVITY_SIMULATOR}`, room: "LABORATORY", equipment: GRAVITY_SIMULATOR });
  }
  return list;
}

/**
 * Finds the plan runs for a piece of equipment: exact id first, then `${room}:${type}` (for built-only
 * equipment like sofas whose runtime id has a numeric suffix), falling back to a 3x3 patch in the room's
 * centre if the room has no tile for it (e.g. a sofa built in the Nexus or Hydroponics).
 */
export function equipmentRuns(plan: ShipPlan, entry: MinimapBrokenEquipment): CellRun[] {
  const exact = plan.equipment.find((e) => e.id === entry.id);
  if (exact) return exact.runs;
  const byType = plan.equipment.find((e) => e.id === `${entry.room}:${entry.equipment}`);
  if (byType) return byType.runs;
  const room = plan.rooms.find((r) => r.id === entry.room);
  if (!room || room.runs.length === 0) return [];
  const cells = room.runs.flatMap(([x, y, n]) => Array.from({ length: n }, (_, i) => [x + i, y] as const));
  const cellSet = new Set(cells.map(([x, y]) => `${x},${y}`));
  const [cx, cy] = cells[Math.floor(cells.length / 2)]!;
  const out: CellRun[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!cellSet.has(`${cx + dx},${cy + dy}`)) continue;
      const last = out.at(-1);
      if (last && last[1] === cy + dy && last[0] + last[2] === cx + dx) last[2]++;
      else out.push([cx + dx, cy + dy, 1]);
    }
  }
  return out;
}

/** One SVG path covering every run: a 1-cell-tall rectangle per run. */
export function runsPath(runs: CellRun[]): string {
  return runs.map(([x, y, n]) => `M${x} ${y}h${n}v1h${-n}z`).join("");
}

/** Path for single cells, such as a door's. */
export const cellsPath = (cells: [number, number][]) => runsPath(cells.map(([x, y]) => [x, y, 1]));

/** Path along the outer edge of a room's cells, to stroke as its outline (`runsPath` would stroke every row). */
export function outlinePath(runs: CellRun[]): string {
  const cells = runs.flatMap(([x, y, n]) => Array.from({ length: n }, (_, i) => [x + i, y] as const));
  const inside = new Set(cells.map(([x, y]) => `${x},${y}`));
  return cells
    .map(([x, y]) =>
      [
        inside.has(`${x},${y - 1}`) ? "" : `M${x} ${y}h1`,
        inside.has(`${x},${y + 1}`) ? "" : `M${x} ${y + 1}h1`,
        inside.has(`${x - 1},${y}`) ? "" : `M${x} ${y}v1`,
        inside.has(`${x + 1},${y}`) ? "" : `M${x + 1} ${y}v1`,
      ].join(""),
    )
    .join("");
}

/**
 * Where to draw `count` square icons in a room so that none touches or crosses
 * a wall. The icons are as big as `maxSize` (in cells) unless the room is too
 * narrow: then they shrink to the largest size
 * that fits, never below one cell (which always fits). Every icon in a room has
 * the same size. Positions are icon centres, spread evenly through the room in
 * reading order; more people than spots share spots.
 */
export function iconSpots(runs: CellRun[], count: number, maxSize: number): { size: number; spots: { x: number; y: number }[] } {
  const cells = new Set(runs.flatMap(([x, y, n]) => Array.from({ length: n }, (_, i) => `${x + i},${y}`)));
  if (cells.size === 0) return { size: maxSize, spots: [] };
  const xs = runs.flatMap(([x, , n]) => [x, x + n]);
  const ys = runs.flatMap(([, y]) => [y, y + 1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];

  // Does an icon of `size` centred here lie entirely on room cells?
  const fits = (cx: number, cy: number, size: number) => {
    const eps = 1e-9;
    for (let x = Math.floor(cx - size / 2 + eps); x < Math.ceil(cx + size / 2 - eps); x++) {
      for (let y = Math.floor(cy - size / 2 + eps); y < Math.ceil(cy + size / 2 - eps); y++) {
        if (!cells.has(`${x},${y}`)) return false;
      }
    }
    return true;
  };
  const candidates = (size: number) => {
    const found: { x: number; y: number }[] = [];
    for (let y = y0; y <= y1; y += 0.5) for (let x = x0; x <= x1; x += 0.5) if (fits(x, y, size)) found.push({ x, y });
    return found;
  };

  let size = maxSize;
  let spots = candidates(size);
  while (spots.length === 0 && size > 1) {
    size = Math.max(1, Math.round((size - 0.2) * 10) / 10);
    spots = candidates(size);
  }
  if (count === 0) return { size, spots: [] };
  return { size, spots: Array.from({ length: count }, (_, i) => spots[Math.floor(((i + 0.5) * spots.length) / count)]!) };
}
