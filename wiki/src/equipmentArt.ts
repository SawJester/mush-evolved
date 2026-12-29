// The sprite each equipment page shows (#680): the one the room draws for that equipment, cut from the ship's sprite
// sheets the way the Inspect panel does (`EquipmentSprite` in web/src/hud/InspectPanel.tsx): a CSS background over the
// sheet, so no image is copied out of Mush/. The same sprite the page's room picture picks out (`equipmentSpot`). Read at build time from the ship map and art (CC BY-NC-SA, Mush/derived/).

import { atlasUrl } from "../../web/src/iso/shipLayout.ts";
import { equipmentSpot, layout } from "./roomPicture.ts";

/** The class an equipment page's sprite element takes; `equipment-sprites.css` styles it. */
export const spriteClass = (slug: string) => `wiki-eq-${slug}`;

/**
 * The CSS rule drawing an equipment type's sprite, or undefined when the ship has none for it: the sheet as a
 * background, one em per sprite width, at a whole number of screen pixels per art pixel (as large as fits about 200px,
 * at most three times; `--art-px`, set by `artPixels.ts`, keeps it whole at 125% or 150%). A stylesheet rule, not a `style` attribute, so the pages add nothing to the wiki's CSP.
 */
export function spriteRule(type: string, slug: string): string | undefined {
  const piece = equipmentSpot(type)?.piece;
  const slice = piece && layout.slices[piece.slice];
  const sheet = slice && layout.sheets[slice.sheet];
  const url = slice && atlasUrl(layout, slice.sheet);
  if (!piece || !slice || !sheet || !url) return undefined;
  const { sx, sy } = piece;
  const w = slice.width;
  const scale = Math.min(3, Math.max(1, Math.floor(200 / w)));
  const flip = slice.flipX || slice.flipY ? ` transform: scale(${slice.flipX ? -1 : 1}, ${slice.flipY ? -1 : 1});` : "";
  return (
    `.${spriteClass(slug)} { font-size: calc(${w * scale}px * var(--art-px, 1)); aspect-ratio: ${w} / ${slice.height}; background-image: url("${url}"); ` +
    `background-size: ${sheet.width / w}em ${sheet.height / w}em; background-position: ${-sx / w}em ${-sy / w}em;${flip} }`
  );
}

/** Whether the ship draws a sprite for this equipment type. */
export const hasSprite = (type: string): boolean => equipmentSpot(type) !== undefined;
