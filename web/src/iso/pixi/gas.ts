// The gas of a Mass Mushification: clouds about a person's size, each turning in place over a floor cell. As with fire
// (`fire.ts`), each cloud's layer goes at its cell's place in the paint order (`Scene.gas`), so what stands in front covers it.
// A cloud is a clump of the original's smoke puffs (FX_SMOKE in fx.png) in the disease icon's greens, at whole scales. The world
// is drawn at 1x and then enlarged, so a turning cloud stays pixelated.

import { Container, Sprite, type Texture } from "pixi.js";
import { gasAmount } from "../gas.ts";
import type { SceneGas } from "../scene.ts";

/** The disease status icon's greens (icons/ui/status/disease.png), light to dark. */
const GREENS = [0x5effde, 0x1fc89b, 0x02b38e, 0x02a583, 0x018267] as const;
/** Each puff's opacity: a cloud is thicker where its puffs overlap, and people show through it. */
const PUFF_ALPHA = 0.18;
/** How far above its cell's centre a cloud hangs, in pixels: about a person's middle. */
const HEIGHT = 18;
/** Turning speeds, in radians a second. */
const SPIN = { min: 0.35, max: 0.9 };
/** Clouds turn and fade in steps this many times a second, like sprite animation, which also spares redraws. */
const STEPS_PER_SECOND = 15;

const between = (min: number, max: number) => min + Math.random() * (max - min);
const cellKey = (c: { x: number; y: number }) => `${c.x},${c.y}`;

/** A cloud's puffs, from its middle: a big core and an uneven ring, so its turning shows. The puff's art is 7 px across. */
export function cloudPuffs(): { x: number; y: number; scale: number; tint: number }[] {
  const tint = () => GREENS[Math.floor(Math.random() * GREENS.length)]!;
  const puffs = [{ x: 0, y: 0, scale: 4, tint: GREENS[3] as number }];
  const lobes = 6 + Math.floor(Math.random() * 3);
  for (let i = 0; i < lobes; i++) {
    const angle = ((i + between(-0.3, 0.3)) / lobes) * Math.PI * 2;
    const r = between(7, 13);
    puffs.push({ x: Math.round(Math.cos(angle) * r), y: Math.round(Math.sin(angle) * r), scale: Math.random() < 0.4 ? 3 : 2, tint: tint() });
  }
  // Two wisps at its edge.
  for (let i = 0; i < 2; i++) {
    const angle = Math.random() * Math.PI * 2;
    puffs.push({ x: Math.round(Math.cos(angle) * 15), y: Math.round(Math.sin(angle) * 15), scale: 1, tint: tint() });
  }
  return puffs;
}

interface Cloud {
  /** At the cell's centre; the renderer puts it in the paint order. */
  readonly layer: Container;
  /** The clump, turning about its own middle. */
  readonly clump: Container;
  readonly angle: number;
  readonly spin: number;
}

/** The gas in the room being viewed. */
export class RoomGas {
  private readonly clouds = new Map<string, Cloud>();
  private texture: Texture | null = null;
  private key = "";
  private start = 0;
  private step = -1;
  active = false;

  setTexture(texture: Texture): void {
    this.texture = texture;
    for (const { clump } of this.clouds.values()) for (const puff of clump.children) (puff as Sprite).texture = texture;
  }

  /** The room's clouds: new ones for a new room or new gas; otherwise they only move with the scene's origin. */
  setGas(room: string, gas: SceneGas): void {
    const key = `${room}|${gas.start}`;
    if (key !== this.key) {
      this.unsetGas();
      this.key = key;
      this.start = gas.start;
      for (const { cell } of gas.cells) this.clouds.set(cellKey(cell), this.makeCloud());
      this.active = this.clouds.size > 0;
    }
    for (const c of gas.cells) this.clouds.get(cellKey(c.cell))?.layer.position.set(Math.round(c.x), Math.round(c.y));
  }

  private makeCloud(): Cloud {
    const layer = new Container();
    const clump = new Container();
    for (const p of cloudPuffs()) {
      const puff = new Sprite(this.texture ?? undefined);
      puff.anchor.set(0.5);
      puff.position.set(p.x, p.y);
      puff.scale.set(p.scale);
      puff.tint = p.tint;
      puff.alpha = PUFF_ALPHA;
      clump.addChild(puff);
    }
    clump.position.set(Math.round(between(-6, 6)), -HEIGHT + Math.round(between(-5, 5)));
    const angle = Math.random() * Math.PI * 2;
    clump.rotation = angle;
    layer.addChild(clump);
    layer.alpha = 0;
    return { layer, clump, angle, spin: between(SPIN.min, SPIN.max) * (Math.random() < 0.5 ? -1 : 1) };
  }

  /** The layer of the cloud over a cell, if it has one. */
  layerFor(cell: { x: number; y: number }): Container | undefined {
    return this.clouds.get(cellKey(cell))?.layer;
  }

  /** Turns and fades the clouds for `now` (`performance.now()`'s clock); true if that changed anything. With reduced motion they only fade. */
  update(now: number, reducedMotion: boolean): boolean {
    if (!this.active) return false;
    const step = Math.max(0, Math.floor(((now - this.start) / 1000) * STEPS_PER_SECOND));
    if (step === this.step) return false;
    this.step = step;
    const seconds = step / STEPS_PER_SECOND;
    const amount = gasAmount(seconds * 1000);
    for (const c of this.clouds.values()) {
      c.layer.alpha = amount;
      c.clump.rotation = c.angle + (reducedMotion ? 0 : c.spin * seconds);
    }
    return true;
  }

  unsetGas(): void {
    for (const { layer } of this.clouds.values()) {
      layer.removeFromParent();
      layer.destroy({ children: true });
    }
    this.clouds.clear();
    this.key = "";
    this.step = -1;
    this.active = false;
  }

  destroy(): void {
    this.unsetGas();
  }
}
