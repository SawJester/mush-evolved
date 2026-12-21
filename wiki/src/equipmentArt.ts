// The sprite each equipment page shows (#680): the one the room draws for that equipment, cut from the ship's sprite
// sheets the way the Inspect panel does (`EquipmentSprite` in web/src/hud/InspectPanel.tsx): a CSS background over the
// sheet, so no image is copied out of Mush/. Read at build time from the ship map and art (CC BY-NC-SA, Mush/derived/).

import { placedEquipment, withExtraArt, type ExtraArt, type ShipArt, type ShipLayout, type ShipMap } from "@mush2/shared";
import extraArt from "@mush2/assets/derived/ship-art-extra.json";
import shipArt from "@mush2/assets/derived/ship-art.json";
import shipMap from "@mush2/assets/derived/ship-map.json";
import { frameRect } from "../../web/src/iso/placement.ts";
import { atlasUrl } from "../../web/src/iso/shipLayout.ts";

const layout: ShipLayout = { ...withExtraArt(shipArt as unknown as ShipArt, extraArt as unknown as ExtraArt), ...(shipMap as unknown as ShipMap) };

/**
 * Equipment the map doesn't bind to its own sprite, as the game draws it: the Surgery Pod's bed (its binding claims the
 * console beside it, `equipmentTiles.ts`), the Super Calculator (`server_active`, as the Inspect panel shows it) and a
 * camera (installed from an item, never on the map).
 */
const OWN_SLICE: Readonly<Record<string, string>> = { SURGERY_POD: "surgery", SUPER_CALC: "server_active", CAMERA: "camera" };

/** The class an equipment page's sprite element takes; `equipment-sprites.css` styles it. */
export const spriteClass = (slug: string) => `wiki-eq-${slug}`;

/** The first tile on the ship that draws this equipment type, or its own slice; undefined when the game draws none. */
function sliceFor(type: string): { slice: string; frame: number } | undefined {
  if (OWN_SLICE[type]) return { slice: OWN_SLICE[type]!, frame: 0 };
  for (const room of layout.rooms) {
    const placed = placedEquipment(room).find((p) => p.type === type);
    const tile = placed && room.tiles[placed.tile];
    if (tile) return { slice: tile.slice, frame: tile.frame };
  }
  return undefined;
}

/**
 * The CSS rule drawing an equipment type's sprite, or undefined when the ship has none for it: the sheet as a
 * background, one em per sprite width, at a whole number of screen pixels per art pixel (as large as fits about 200px,
 * at most three times). A stylesheet rule, not a `style` attribute, so the pages add nothing to the wiki's CSP.
 */
export function spriteRule(type: string, slug: string): string | undefined {
  const found = sliceFor(type);
  const slice = found && layout.slices[found.slice];
  const sheet = slice && layout.sheets[slice.sheet];
  const url = slice && atlasUrl(layout, slice.sheet);
  if (!found || !slice || !sheet || !url) return undefined;
  const { sx, sy } = frameRect(slice, found.frame);
  const w = slice.width;
  const scale = Math.min(3, Math.max(1, Math.floor(200 / w)));
  const flip = slice.flipX || slice.flipY ? ` transform: scale(${slice.flipX ? -1 : 1}, ${slice.flipY ? -1 : 1});` : "";
  return (
    `.${spriteClass(slug)} { font-size: ${w * scale}px; aspect-ratio: ${w} / ${slice.height}; background-image: url("${url}"); ` +
    `background-size: ${sheet.width / w}em ${sheet.height / w}em; background-position: ${-sx / w}em ${-sy / w}em;${flip} }`
  );
}

/** Whether the ship draws a sprite for this equipment type. */
export const hasSprite = (type: string): boolean => sliceFor(type) !== undefined;
