// Draws placed sprites into an image in Node, straight from the sheets in Mush/: no browser and no game. Shared by
// `npm run ship-render` and the wiki's room pictures (wiki/src/roomPicture.ts). Imports only types from shared:
// `ship-render` runs in plain Node, which can't load shared's index (it imports JSON).

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ShipLayout } from "@mush2/shared";
import type { PlacedSprite } from "../../../web/src/iso/grid.ts";
import { decodePng, type Image } from "./png.ts";

interface Sheet {
  png: Image;
  /** The colour drawn as transparent, for a sheet with no alpha. */
  clear?: number[];
}

/** Reads a layout's sheets from the `Mush/` folder at `mush`, each decoded once. */
export function sheetReader(layout: ShipLayout, mush: string): (id: string) => Sheet {
  const sheets = new Map<string, Sheet>();
  return (id) => {
    let s = sheets.get(id);
    if (!s) {
      const info = layout.sheets[id];
      if (!info) throw new Error(`no sheet "${id}" in the ship art`);
      const clear = info.transparentColor ? [0, 2, 4].map((o) => Number.parseInt(info.transparentColor!.slice(o, o + 2), 16)) : undefined;
      s = { png: decodePng(readFileSync(resolve(mush, info.image))), ...(clear && { clear }) };
      sheets.set(id, s);
    }
    return s;
  };
}

/** The part of the scene to draw, in whole scene pixels. */
export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The sprites in paint order at 1x, cut to `frame`, over `background` (RGB) or, without one, over nothing. */
export function composeSprites(sprites: readonly PlacedSprite[], sheet: (id: string) => Sheet, frame: Frame, background?: readonly [number, number, number]): Image {
  const { left, top, width, height } = frame;
  const rgba = new Uint8Array(width * height * 4);
  if (background) for (let i = 0; i < width * height; i++) rgba.set([...background, 255], i * 4);
  for (const s of [...sprites].sort((a, b) => a.order - b.order)) {
    if (!s.sheet) continue;
    const { png, clear } = sheet(s.sheet);
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        const si = ((s.sy + (s.flipY ? s.height - 1 - y : y)) * png.width + s.sx + (s.flipX ? s.width - 1 - x : x)) * 4;
        const a = png.rgba[si + 3]!;
        if (!a || (clear && png.rgba[si] === clear[0] && png.rgba[si + 1] === clear[1] && png.rgba[si + 2] === clear[2])) continue;
        const dx = Math.round(s.left) + x - left, dy = Math.round(s.top) + y - top;
        if (dx < 0 || dy < 0 || dx >= width || dy >= height) continue;
        const di = (dy * width + dx) * 4;
        // What is already there shows through by `under`; over an opaque pixel the result stays opaque.
        const under = (rgba[di + 3]! * (255 - a)) / 255;
        const alpha = a + under;
        for (let c = 0; c < 3; c++) rgba[di + c] = Math.round((png.rgba[si + c]! * a + rgba[di + c]! * under) / alpha);
        rgba[di + 3] = Math.round(alpha);
      }
    }
  }
  return { width, height, rgba };
}
