// What the scene's effects look like in the Pixi renderer, as numbers, written as the CSS filters they
// were first drawn with (the old DOM renderer's). Pure (no Pixi), so it is tested; filters.ts turns a
// Look into a shader.
//
// CSS blur radii are converted to Gaussian sigmas as radius / 2, the way browsers draw drop-shadow().

import type { SceneSprite } from "../scene.ts";

/** A CSS color token the look is drawn in, read from the page so styles/tokens.css stays the source. */
export type Token = "--accent" | "--highlight" | "--danger";

export interface Shadow {
  /** Offset and Gaussian sigma, in CSS pixels. */
  x: number;
  y: number;
  sigma: number;
  /** The shadow is black at this opacity. */
  alpha: number;
}

export interface Glow {
  token: Token;
  sigma: number;
  /** Multiplies the blurred alpha (capped at 1), so the glow's inner part is a solid band. 1 when absent. */
  gain?: number;
  /** Fades in and out with selectionPulse; one shared uniform drives every pulsing glow. */
  pulse?: boolean;
}

/** One sprite's look beyond its image: fog stays a tint (cheap, batched); the rest needs a filter. */
export interface Look {
  /** Multiplies the color: fog, where it can only darken. */
  tint: number;
  /** brightness() above 1, which a tint can't do. 1 when there's none. */
  brightness: number;
  shadow?: Shadow;
  glow?: Glow;
}

/** brightness() as a multiply: fogged rooms at 0.3, a lifted one at 0.5. */
const TINT = { fogged: 0x4d4d4d, foggedLifted: 0x808080 } as const;

const SHADOWS = {
  standing: { x: 0, y: 3, sigma: 1, alpha: 0.6 },
  lying: { x: 0, y: 2, sigma: 0.5, alpha: 0.6 },
} as const satisfies Record<NonNullable<SceneSprite["shadow"]>, Shadow>;

export function lookOf(s: SceneSprite): Look {
  const look: Look = { tint: 0xffffff, brightness: 1, shadow: s.shadow && SHADOWS[s.shadow] };
  switch (s.effect) {
    case "fogged":
    case "foggedLifted":
      look.tint = TINT[s.effect];
      break;
    case "hover":
      look.brightness = 1.2;
      break;
    case "doorHover":
      look.brightness = 1.35;
      look.glow = { token: "--accent", sigma: 1.5 };
      break;
    case "selected":
      // Thick and pulsing: on phones it is the only sign of what the peek bar acts on (the bar shows no name).
      look.glow = { token: "--highlight", sigma: 1.5, gain: 3, pulse: true };
      break;
    case "broken":
      look.glow = { token: "--danger", sigma: 1 };
      break;
  }
  return look;
}

/** Which filter a look needs: sprites with the same key share one filter. "" when none. */
export function filterKey(look: Look): string {
  const { brightness, shadow, glow } = look;
  if (brightness === 1 && !shadow && !glow) return "";
  return [brightness, shadow ? `${shadow.x},${shadow.y},${shadow.sigma},${shadow.alpha}` : "", glow ? `${glow.token},${glow.sigma},${glow.gain ?? 1},${glow.pulse ? "p" : ""}` : ""].join("|");
}

/** How far a filter draws outside the sprite, in CSS pixels: three sigmas of blur past any offset. */
export function paddingOf(look: Look): number {
  const shadow = look.shadow ? Math.max(Math.abs(look.shadow.x), Math.abs(look.shadow.y)) + 3 * look.shadow.sigma : 0;
  const glow = look.glow ? 3 * look.glow.sigma : 0;
  return Math.ceil(Math.max(shadow, glow));
}

/**
 * The selection glow's opacity: from 0.5 to 1 and back every 1.2s (like sel-pulse in iso.css, ease-in-out, alternate), held
 * at 1 with reduced motion. Quicker than the see-through outline's, so the selection is what draws the eye.
 */
export function selectionPulse(now: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  const t = (now % 1200) / 600;
  const p = t <= 1 ? t : 2 - t;
  return 0.5 + 0.5 * (0.5 - 0.5 * Math.cos(Math.PI * p));
}

/** The see-through outline: a 1px rim, its glow (sigma in CSS pixels) and a faint fill, in --glow-rim. */
export const ESP = { glowSigma: 1.5, fill: 0.3, padding: 6, faint: 0.45 } as const;

/**
 * The outline's opacity: from 0.65 to 1 and back every 3.2s (esp-pulse, ease-in-out, alternate), held
 * at 1 with reduced motion. One clock for every outline, where CSS starts each one's when it mounts.
 */
export function espPulse(now: number, reducedMotion: boolean): number {
  if (reducedMotion) return 1;
  const t = (now % 3200) / 1600;
  const p = t <= 1 ? t : 2 - t;
  return 0.65 + 0.35 * (0.5 - 0.5 * Math.cos(Math.PI * p));
}

/** A damage flash (`SceneSprite.flash`, #708): how long it lasts, its red, and how far the sprite's colour goes to it at first. */
export const FLASH = { ms: 350, color: "#ff2020", peak: 0.75 } as const;

/**
 * How red a flashing sprite is `elapsed` ms into its flash: `FLASH.peak` at once, easing out to 0 at `FLASH.ms` (one
 * smooth fade, no blink). Always 0 with reduced motion.
 */
export function flashAmount(elapsed: number, reducedMotion: boolean): number {
  if (reducedMotion || elapsed < 0 || elapsed >= FLASH.ms) return 0;
  const left = 1 - elapsed / FLASH.ms;
  return FLASH.peak * left * left;
}

/** One of the clocks a defaced room glitches on: each tears its own patch, in its own time. */
export interface GlitchClock {
  /** One burst at most starts in each stretch this long, somewhere in all but its last `GLITCH.restMs`. */
  slotMs: number;
  /** How far this clock runs ahead of the others. */
  phaseMs: number;
  burstMs: number;
  /** The bands jump each time this passes within a burst. */
  stepMs: number;
  /** The share of slots with no burst. */
  calm: number;
  /** How many neighbouring sprites tear together: a filter pass each, and never the whole room. */
  sprites: number;
}

/**
 * A defaced room's glitch (`SceneSprite.glitch`, #827): short bursts in which a patch of the room tears sideways in bands,
 * on several clocks that drift in and out of step, so they look sporadic. One clock's bursts start at least `restMs`
 * apart, so any second sees at most one from each: with three clocks, the three WCAG 2.3.1 allows. Don't add a fourth.
 */
export const GLITCH = {
  restMs: 1000,
  clocks: [
    { slotMs: 1700, phaseMs: 0, burstMs: 200, stepMs: 100, calm: 0.2, sprites: 8 },
    { slotMs: 2300, phaseMs: 700, burstMs: 120, stepMs: 120, calm: 0.25, sprites: 4 },
    { slotMs: 3700, phaseMs: 1900, burstMs: 320, stepMs: 160, calm: 0.3, sprites: 6 },
  ] satisfies readonly GlitchClock[] as readonly GlitchClock[],
  /** With reduced motion: this many sprites, scattered over the room, hold one faint distortion. */
  stillSprites: 24,
  /** Art pixels: how tall a band is, how far one moves at most, and how far red and cyan part. */
  band: 3,
  shift: 4,
  stillShift: 1,
  split: 1,
} as const;

/** A repeatable value in [0, 1) for two whole numbers. */
function noise(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** Where one clock is at a moment: which burst (null when calm), which step of it, and how long until that changes. */
export interface GlitchMoment {
  burst: number | null;
  step: number;
  nextIn: number;
}

/** Clock number `clock` (into `GLITCH.clocks`) at `now`. */
export function glitchAt(now: number, clock: number): GlitchMoment {
  const { slotMs, phaseMs, burstMs, stepMs, calm } = GLITCH.clocks[clock]!;
  const at = now + phaseMs;
  const slot = Math.floor(at / slotMs);
  const t = at - slot * slotMs;
  if (noise(slot, clock * 8) < calm) return { burst: null, step: 0, nextIn: slotMs - t };
  const start = noise(slot, clock * 8 + 1) * (slotMs - GLITCH.restMs);
  if (t < start) return { burst: null, step: 0, nextIn: start - t };
  if (t >= start + burstMs) return { burst: null, step: 0, nextIn: slotMs - t };
  const step = Math.floor((t - start) / stepMs);
  return { burst: slot, step, nextIn: Math.min(burstMs, (step + 1) * stepMs) - (t - start) };
}

type Glitchable = Pick<SceneSprite, "key" | "kind" | "x" | "y" | "width" | "height">;

/**
 * The sprites a clock's burst tears, by key: one picked for the burst and those nearest it. Every other burst or so centres on
 * something other than floor, whose many small tiles would otherwise nearly always win. The same burst always picks the same.
 */
export function glitchPatch(sprites: readonly Glitchable[], burst: number, clock: number): Set<string> {
  const standing = sprites.filter((s) => s.kind !== "ground");
  const from = standing.length && noise(burst, clock * 8 + 2) < 0.6 ? standing : sprites;
  const center = from[Math.floor(noise(burst, clock * 8 + 3) * from.length)];
  if (!center) return new Set();
  const far = (s: Glitchable) => Math.hypot(s.x + s.width / 2 - center.x - center.width / 2, s.y + s.height / 2 - center.y - center.height / 2);
  return new Set(
    sprites
      .map((s) => ({ key: s.key, d: far(s) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, GLITCH.clocks[clock]!.sprites)
      .map((s) => s.key),
  );
}

/** The sprites that hold the still distortion with reduced motion, by key: spread evenly through the paint order. */
export function glitchStill(sprites: readonly Glitchable[]): Set<string> {
  const every = Math.max(1, sprites.length / GLITCH.stillSprites);
  const keys = new Set<string>();
  for (let i = 0; i < sprites.length; i += every) keys.add(sprites[Math.floor(i)]!.key);
  return keys;
}
