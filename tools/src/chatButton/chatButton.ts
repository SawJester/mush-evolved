// Builds blank 9-slice versions of the original's small rounded button (the chat and mute buttons in
// Mush/www/img/design, 29x24, each with a glyph drawn into its fill) under Mush/derived/ui/ (CC BY-NC-SA 4.0, see
// Mush/ATTRIBUTION.md). Each output is 11x24: the left cap (columns 0-4), one plain fill column (column 7 of the mute
// button, which no glyph crosses) and the left cap mirrored as the right cap (the art's own right edge has the mute
// glyph over it; its glyph-free rows are an exact mirror of the left edge). CSS `border-image` with a 5px slice then
// draws the button at any size with crisp corners.
//
// Hover: buttonmuteover.png has no alpha channel (its corners are flattened onto a dark blue), so the hover caps come
// from buttonchatover.png (the same shape as the mute button's, within about 3 colour levels), and the hover fill column
// from buttonmuteover.png with its top and bottom rim pixels taken from buttonchatover.png, which keeps their alpha.
//
// Run with `npm run chat-button`.

import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

const MUSH = resolve(import.meta.dirname, "../../../Mush");
const DESIGN = resolve(MUSH, "www/img/design");
export const OUT_DIR = resolve(MUSH, "derived/ui");

const W = 29;
const H = 24;
const CAP = 5;
const FILL_COLUMN = 7;
export const OUT_W = CAP * 2 + 1;

type Raw = { data: Buffer; width: number; height: number };

async function load(name: string): Promise<Raw> {
  const { data, info } = await sharp(resolve(DESIGN, name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== W || info.height !== H) throw new Error(`${name}: expected ${W}x${H}, got ${info.width}x${info.height}`);
  return { data, width: info.width, height: info.height };
}

function px(img: Raw, x: number, y: number): Buffer {
  const i = (y * img.width + x) * 4;
  return img.data.subarray(i, i + 4);
}

/** One 11x24 RGBA image: caps from `cap`, the middle column from `fill` (rows 0 and 23 from `rim`). */
export function compose(cap: Raw, fill: Raw, rim: Raw): Buffer {
  const out = Buffer.alloc(OUT_W * H * 4);
  const put = (x: number, y: number, p: Buffer) => p.copy(out, (y * OUT_W + x) * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < CAP; x++) {
      put(x, y, px(cap, x, y));
      put(OUT_W - 1 - x, y, px(cap, x, y));
    }
    const edge = y === 0 || y === H - 1;
    put(CAP, y, edge ? px(rim, CAP - 1, y) : px(fill, FILL_COLUMN, y));
  }
  return out;
}

export async function generateChatButton(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const [mute, muteOver, chatOver] = await Promise.all([load("buttonmute.png"), load("buttonmuteover.png"), load("buttonchatover.png")]);
  const outputs: [string, Buffer][] = [
    ["chat-button.png", compose(mute, mute, mute)],
    ["chat-button-over.png", compose(chatOver, muteOver, chatOver)],
  ];
  for (const [name, data] of outputs) {
    await sharp(data, { raw: { width: OUT_W, height: H, channels: 4 } })
      .png({ compressionLevel: 9 })
      .toFile(resolve(OUT_DIR, name));
    console.log(`  derived/ui/${name}: ${OUT_W}x${H}`);
  }
}

if (import.meta.main) {
  await generateChatButton();
}
