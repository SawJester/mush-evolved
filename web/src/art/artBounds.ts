// Where the visible art sits in each icon's canvas (Mush/derived/art-bounds.json, written by `npm run art-bounds`), looked
// up by the bundled URL. assets.ts registers every URL it imports, so any icon from there can be centered or trimmed with
// `ArtImg` (ArtImg.tsx) instead of a hand-measured offset.

import boundsJson from "@mush2/assets/derived/art-bounds.json";

/** Canvas and visible-art box of one image, in source pixels. */
export type ArtBounds = { width: number; height: number; x: number; y: number; artWidth: number; artHeight: number };

const BY_PATH: Record<string, readonly number[]> = boundsJson;
const byUrl = new Map<string, ArtBounds>();

/** Records the bounds of each glob-imported file (key: its glob path, which contains `Mush/`), by its URL. */
export function registerArtUrls(map: Record<string, string>): void {
  for (const [path, url] of Object.entries(map)) {
    const b = BY_PATH[path.replace(/^.*?\bMush\//, "")];
    if (b) byUrl.set(url, { width: b[0]!, height: b[1]!, x: b[2]!, y: b[3]!, artWidth: b[4]!, artHeight: b[5]! });
  }
}

/** Where the art sits in this image's canvas, or undefined when it fills the canvas (or the image isn't measured). */
export function artBounds(url: string): ArtBounds | undefined {
  return byUrl.get(url);
}

/**
 * How far to shift the image, in whole source pixels, to put its art in the middle of its canvas (an odd leftover
 * pixel stays where it is, so pixels stay crisp).
 */
export function centerShift(b: ArtBounds): { x: number; y: number } {
  const right = b.width - b.x - b.artWidth;
  const bottom = b.height - b.y - b.artHeight;
  return { x: Math.trunc((right - b.x) / 2), y: Math.trunc((bottom - b.y) / 2) };
}
