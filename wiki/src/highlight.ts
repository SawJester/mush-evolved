// Picks one thing out of a picture (#903): everything else is darkened and greyed, and the thing gets a light outline with
// a dark edge, so it stands out by more than colour on a light page and a dark one. Pure: pixels in, pixels out.

import type { Image } from "../../tools/src/shipLayout/png.ts";

/** A phone shows a picture about this wide; a wider one is scaled down towards it (`artPixels.ts`). */
const PHONE = 328;
const LIGHT = [255, 255, 255, 255] as const;
const DARK = [16, 16, 32, 255] as const;

/** The outline's light line and dark edge, in the picture's pixels, so they are 2 and 1 pixels wide on a phone. */
const lines = (width: number) => {
  const scale = Math.max(1, width / PHONE);
  return { light: Math.round(2 * scale), dark: Math.round(scale) };
};

/** The room the outline needs around a picture this wide. */
export const highlightMargin = (width: number): number => lines(width).light + lines(width).dark;

/** The thing's pixels that show: 1 where `own` is drawn and `front`, what stands before it, doesn't cover it. */
function visibleMask(own: Image, front: Image): Uint8Array {
  return Uint8Array.from({ length: own.width * own.height }, (_, i) => (own.rgba[i * 4 + 3]! >= 32 && front.rgba[i * 4 + 3]! < 128 ? 1 : 0));
}

/** The mask without its specks: parts cut off by what stands before the thing, under a tenth of its largest part. */
function withoutSpecks(mask: Uint8Array, width: number): Uint8Array {
  const seen = new Uint8Array(mask.length);
  const parts: number[][] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    seen[start] = 1;
    const part = [start];
    // `part` grows as it is walked. Pixels touching at a corner are connected, as in a thin diagonal line.
    for (const i of part) {
      const x = i % width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * width + dx;
          if (x + dx < 0 || x + dx >= width || !mask[j] || seen[j]) continue;
          seen[j] = 1;
          part.push(j);
        }
      }
    }
    parts.push(part);
  }
  const largest = Math.max(0, ...parts.map((p) => p.length));
  const kept = new Uint8Array(mask.length);
  for (const part of parts) if (part.length * 10 >= largest) for (const i of part) kept[i] = 1;
  return kept;
}

/** The mask with its holes filled: whatever can't be reached from the picture's edge. */
function filled(mask: Uint8Array, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(mask.length);
  const queue: number[] = [];
  const reach = (x: number, y: number) => {
    const i = y * width + x;
    if (x < 0 || y < 0 || x >= width || y >= height || outside[i] || mask[i]) return;
    outside[i] = 1;
    queue.push(i);
  };
  for (let x = 0; x < width; x++) {
    reach(x, 0);
    reach(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    reach(0, y);
    reach(width - 1, y);
  }
  for (let i = queue.pop(); i !== undefined; i = queue.pop()) {
    const x = i % width, y = (i - x) / width;
    reach(x - 1, y);
    reach(x + 1, y);
    reach(x, y - 1);
    reach(x, y + 1);
  }
  return outside.map((o) => 1 - o);
}

/**
 * `picture` with the thing drawn by `own` picked out, `front` being what stands before it. All three are the same size;
 * `width` is the picture's without its margin (`highlightMargin`).
 */
export function highlight(picture: Image, own: Image, front: Image, width: number): Image {
  const { width: w, height: h } = picture;
  const inside = filled(withoutSpecks(visibleMask(own, front), w), w, h);
  const rgba = picture.rgba.slice();
  for (let i = 0; i < w * h; i++) {
    if (inside[i]) continue;
    const grey = (rgba[i * 4]! + rgba[i * 4 + 1]! + rgba[i * 4 + 2]!) / 3;
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = Math.round((rgba[i * 4 + c]! + grey) * 0.22);
  }
  const { light, dark } = lines(width);
  const reach = light + dark;
  // How far each pixel around it is from the thing, squared; the nearer line wins.
  const near = new Map<number, number>();
  for (let i = 0; i < w * h; i++) {
    if (!inside[i]) continue;
    const x = i % w, y = (i - x) / w;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const d = dx * dx + dy * dy, j = i + dy * w + dx;
        if (d > reach * reach || x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || inside[j]) continue;
        if (d < (near.get(j) ?? Infinity)) near.set(j, d);
      }
    }
  }
  for (const [j, d] of near) rgba.set(d <= light * light ? LIGHT : DARK, j * 4);
  return { width: w, height: h, rgba };
}
