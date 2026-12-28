// The picture on each room page (#902): the room as the game draws it at the start of every game, drawn at build time
// from the ship map and art (CC BY-NC-SA, Mush/). What is and isn't there is decided by the game's own code
// (`withoutBuiltOnly`, `roomAsBuilt`, `roomAppearance`) from the config's starting equipment, so nothing that has to
// be built, installed or completed first shows, and there is no second list to keep.

import { DEFAULT_CONFIG, withExtraArt, type EquipmentView, type ExtraArt, type ShipArt, type ShipLayout, type ShipMap } from "@mush2/shared";
import extraArt from "@mush2/assets/derived/ship-art-extra.json";
import shipArt from "@mush2/assets/derived/ship-art.json";
import shipMap from "@mush2/assets/derived/ship-map.json";
import { composeSprites, sheetReader } from "../../tools/src/shipLayout/compose.ts";
import type { Image } from "../../tools/src/shipLayout/png.ts";
import { roomAsBuilt, withoutBuiltOnly } from "../../web/src/iso/equipmentTiles.ts";
import { bounds, type PlacedSprite, placeRoom } from "../../web/src/iso/placement.ts";
import { roomAppearance } from "../../web/src/iso/roomAppearance.ts";

const layout: ShipLayout = withoutBuiltOnly({
  ...withExtraArt(shipArt as unknown as ShipArt, extraArt as unknown as ExtraArt),
  ...(shipMap as unknown as ShipMap),
});

/** The sprites of a room at the start of a game, in its own pixels. */
export function roomSprites(id: string): PlacedSprite[] {
  const base = layout.rooms.find((r) => r.id === id);
  if (!base) throw new Error(`the ship map has no room "${id}"`);
  const equipment: EquipmentView[] = (DEFAULT_CONFIG.equipment[id] ?? []).map((e) => ({ id: e.id, type: e.type }));
  const room = roomAsBuilt(base, equipment);
  const { hidden } = roomAppearance({ room, equipment, presumed: [], projects: undefined, research: undefined, pilgredRepaired: false, humanTankFull: false });
  return placeRoom(layout, room).filter((s) => s.sheet && !hidden.has(s.slice));
}

/** What a room's picture covers; its `width` and `height` are the picture's size. */
export function roomFrame(sprites: readonly PlacedSprite[]) {
  const { minX, minY, width, height } = bounds(sprites);
  const left = Math.floor(minX), top = Math.floor(minY);
  return { left, top, width: Math.ceil(minX + width) - left, height: Math.ceil(minY + height) - top };
}

/**
 * Where `Mush/` is. From the folder the build runs in (npm runs a workspace's script in the workspace), not from this
 * file: Astro bundles it into another folder before it runs.
 */
const MUSH = `${process.cwd()}/../Mush`;
const sheet = sheetReader(layout, MUSH);

/** The room's picture, on a transparent background. */
export function roomPicture(id: string): Image {
  const sprites = roomSprites(id);
  return composeSprites(sprites, sheet, roomFrame(sprites));
}

/** Where a room's picture is served, under the wiki's base: one for the three languages. */
export const roomPicturePath = (slug: string) => `/room-pictures/${slug}.png`;
