// The pictures of rooms on the wiki. On each room page (#902): the room as the game draws it at the start of every game, drawn at build time
// from the ship map and art (CC BY-NC-SA, Mush/). What is and isn't there is decided by the game's own code
// (`withoutBuiltOnly`, `roomAsBuilt`, `roomAppearance`) from the config's starting equipment, so nothing that has to
// be built, installed or completed first shows, and there is no second list to keep.
// On each equipment page (#903): the same picture with that equipment picked out (`highlight.ts`), built first if it
// isn't aboard at the start.

import { DEFAULT_CONFIG, WIKI_ROOMS, wikiEquipmentRooms, withExtraArt, type EquipmentView, type ExtraArt, type ShipArt, type ShipLayout, type ShipMap } from "@mush2/shared";
import extraArt from "@mush2/assets/derived/ship-art-extra.json";
import shipArt from "@mush2/assets/derived/ship-art.json";
import shipMap from "@mush2/assets/derived/ship-map.json";
import { composeSprites, type Frame, sheetReader } from "../../tools/src/shipLayout/compose.ts";
import type { Image } from "../../tools/src/shipLayout/png.ts";
import { equipmentByTileKey, roomAsBuilt, withoutBuiltOnly } from "../../web/src/iso/equipmentTiles.ts";
import { bounds, frameRect, type PlacedSprite, placeRoom } from "../../web/src/iso/placement.ts";
import { SLICE_OUTLINES, insideOutline } from "../../web/src/iso/outlines.ts";
import { roomAppearance } from "../../web/src/iso/roomAppearance.ts";
import { highlight, highlightMargin } from "./highlight.ts";

export const layout: ShipLayout = withoutBuiltOnly({
  ...withExtraArt(shipArt as unknown as ShipArt, extraArt as unknown as ExtraArt),
  ...(shipMap as unknown as ShipMap),
});

/**
 * A room as a game starts, in its own pixels, with `also` built or installed in it when given: its sprites, and which
 * piece of equipment each draws, by sprite key.
 */
function drawnRoom(id: string, also?: string): { sprites: PlacedSprite[]; equipment: Map<string, EquipmentView> } {
  const base = layout.rooms.find((r) => r.id === id);
  if (!base) throw new Error(`the ship map has no room "${id}"`);
  const equipment: EquipmentView[] = (DEFAULT_CONFIG.equipment[id] ?? []).map((e) => ({ id: e.id, type: e.type }));
  if (also) equipment.push({ id: `${id}:${also}`, type: also });
  const room = roomAsBuilt(base, equipment);
  const { hidden, looks } = roomAppearance({ room, equipment, presumed: [], projects: undefined, research: undefined, pilgredRepaired: false, humanTankFull: false });
  const sprites = placeRoom(layout, room)
    .filter((s) => s.sheet && !hidden.has(s.slice))
    .map((s) => {
      const look = looks.get(s.slice);
      const slice = look ? layout.slices[look] : undefined;
      return look && slice ? { ...s, slice: look, sheet: slice.sheet, ...frameRect(slice, 0) } : s;
    });
  return { sprites, equipment: equipmentByTileKey(room, equipment) };
}

/** The sprites of a room at the start of a game. */
export const roomSprites = (id: string): PlacedSprite[] => drawnRoom(id).sprites;

/** What a room's picture covers; its `width` and `height` are the picture's size. */
export function roomFrame(sprites: readonly PlacedSprite[]): Frame {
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

// ---- Equipment (#903) ------------------------------------------------------------------------------------------

/** Equipment bound to another sprite beside it: the Surgery Pod is its bed, not the console (`equipmentTiles.ts`). */
const OWN_SLICE: Readonly<Record<string, string>> = { SURGERY_POD: "surgery" };

export interface EquipmentSpot {
  room: string;
  /** Whether it is only one of the rooms the equipment can be put in later. */
  example: boolean;
  sprites: PlacedSprite[];
  /** The sprite that draws the equipment. */
  piece: PlacedSprite;
}

const spots = new Map<string, EquipmentSpot | undefined>();

/**
 * Where the wiki shows an equipment type: the room that starts with the most of it (the first on the map, if equal), or
 * for one built or installed later the first room that would draw it. Undefined when no room does (the cockpits).
 */
export function equipmentSpot(type: string): EquipmentSpot | undefined {
  if (!spots.has(type)) spots.set(type, findSpot(type));
  return spots.get(type);
}

function findSpot(type: string): EquipmentSpot | undefined {
  const starts = wikiEquipmentRooms(DEFAULT_CONFIG, type);
  const most = Math.max(...starts.map((r) => r.count));
  const rooms = layout.rooms.map((r) => r.id).filter((id) => (starts.length > 0 ? starts.some((r) => r.room === id && r.count === most) : WIKI_ROOMS.includes(id)));
  const found: EquipmentSpot[] = [];
  for (const room of rooms) {
    const { sprites, equipment } = drawnRoom(room, starts.length > 0 ? undefined : type);
    const own = OWN_SLICE[type];
    const piece = sprites.find((s) => equipment.get(s.key)?.type === type && (!own || s.slice === own));
    if (piece) found.push({ room, example: false, sprites, piece });
    // One room is enough for equipment that starts aboard; for the rest, a second says the first is an example.
    if (found.length > (starts.length > 0 ? 0 : 1)) break;
  }
  return found[0] && { ...found[0], example: starts.length === 0 && found.length > 1 };
}

/** What an equipment's picture covers: the room and a margin the outline fits in. */
export function equipmentFrame({ sprites }: EquipmentSpot): Frame {
  const { left, top, width, height } = roomFrame(sprites);
  const m = highlightMargin(width);
  return { left: left - m, top: top - m, width: width + 2 * m, height: height + 2 * m };
}

/** The room's picture with the equipment picked out. */
export function equipmentPicture(spot: EquipmentSpot): Image {
  const { sprites, piece } = spot;
  const frame = equipmentFrame(spot);
  const draw = (some: PlacedSprite[]) => composeSprites(some, sheet, frame);
  const own = draw([piece]);
  // A slab of the room with the equipment in it counts only inside its outline, as in the game.
  const outline = SLICE_OUTLINES[piece.slice];
  if (outline) {
    for (let y = 0; y < piece.height; y++) {
      for (let x = 0; x < piece.width; x++) {
        if (insideOutline(outline, piece.flipX ? piece.width - 1 - x : x, piece.flipY ? piece.height - 1 - y : y)) continue;
        own.rgba[((Math.round(piece.top) + y - frame.top) * frame.width + Math.round(piece.left) + x - frame.left) * 4 + 3] = 0;
      }
    }
  }
  return highlight(draw(sprites), own, draw(sprites.filter((s) => s.order > piece.order)), roomFrame(sprites).width);
}

/** Where an equipment's picture is served, under the wiki's base: one for the three languages. */
export const equipmentPicturePath = (slug: string) => `/equipment-pictures/${slug}.png`;
