// Writes Mush/derived/art-bounds.json: for each icon PNG whose visible art doesn't fill its canvas, the canvas size and
// the box its non-transparent pixels fill, so the client can center or trim the art (`ArtImg`, web/src/art/ArtImg.tsx)
// instead of hand-measuring each icon. Images whose art fills the canvas are left out, which keeps the file (bundled
// into the client) small.
//
// Run with `npm run art-bounds` after adding or changing PNGs under the folders in ROOTS. A test fails while the file
// is stale (tools/tests/artBounds).

import { readdirSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import sharp from "sharp";

const MUSH = resolve(import.meta.dirname, "../../../Mush");
export const OUTPUT = resolve(MUSH, "derived/art-bounds.json");
/** Folders (relative to Mush/) whose PNGs are measured: the UI icons. Add one when its art needs centering or trimming. */
export const ROOTS = ["www/img/icons", "derived/ui"];

/** `[canvas width, canvas height, art x, art y, art width, art height]`, in source pixels. */
export type ArtBounds = [number, number, number, number, number, number];

function pngs(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) pngs(path, out);
    else if (entry.isFile() && entry.name.endsWith(".png")) out.push(path);
  }
}

/** The box of pixels with any alpha, or null for a fully transparent image. */
async function measure(path: string): Promise<ArtBounds | null> {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * channels + 3]! === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : [w, h, x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/** Every measured image whose art leaves part of its canvas empty, keyed by its path relative to Mush/. */
export async function computeArtBounds(): Promise<Record<string, ArtBounds>> {
  const files: string[] = [];
  for (const root of ROOTS) pngs(resolve(MUSH, root), files);
  const out: Record<string, ArtBounds> = {};
  for (const file of files) {
    const b = await measure(file);
    if (b && (b[4] < b[0] || b[5] < b[1])) out[relative(MUSH, file).replaceAll("\\", "/")] = b;
  }
  return out;
}

/** One image per line, so a diff shows which icons changed. */
export function formatArtBounds(bounds: Record<string, ArtBounds>): string {
  const lines = Object.entries(bounds).map(([path, b]) => `  ${JSON.stringify(path)}: ${JSON.stringify(b)}`);
  return `{\n${lines.join(",\n")}\n}\n`;
}

if (import.meta.main) {
  const bounds = await computeArtBounds();
  writeFileSync(OUTPUT, formatArtBounds(bounds));
  console.log(`Wrote ${Object.keys(bounds).length} entries to ${relative(process.cwd(), OUTPUT)}`);
}
