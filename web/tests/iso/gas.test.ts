import type { LogLine } from "@mush2/shared";
import { Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import { cloudCount, GAS_HOLD_MS, GAS_IN_MS, GAS_MS, gasAmount, gasCells, gasSince } from "../../src/iso/gas.ts";
import { cloudPuffs, RoomGas } from "../../src/iso/pixi/gas.ts";

const line = (key: string, at?: number) => ({ key, ...(at !== undefined && { at }) }) as LogLine;
const floor = Array.from({ length: 100 }, (_, i) => ({ x: i % 10, y: Math.floor(i / 10) }));

describe("gasAmount", () => {
  it("fades in, holds for 8 seconds, then fades out", () => {
    expect(GAS_HOLD_MS).toBe(8000);
    expect(gasAmount(0)).toBe(0);
    expect(gasAmount(GAS_IN_MS / 2)).toBeCloseTo(0.5);
    expect(gasAmount(GAS_IN_MS)).toBe(1);
    expect(gasAmount(GAS_IN_MS + GAS_HOLD_MS)).toBe(1);
    expect(gasAmount(GAS_MS - 200)).toBeLessThan(0.1);
    expect(gasAmount(GAS_MS)).toBe(0);
  });
});

describe("gasSince", () => {
  it("reads the user's own line and the one everyone else gets", () => {
    expect(gasSince([line("massMouldering", 1000)], 2000)).toBe(1000);
    expect(gasSince([line("soiledByMassMouldering", 1000)], 2000)).toBe(1000);
  });

  it("takes the latest, and ignores other lines, untimed ones and those whose gas has gone", () => {
    expect(gasSince([line("soiledByMassMouldering", 1000), line("soiledByMassMouldering", 3000), line("entered", 4000)], 5000)).toBe(3000);
    expect(gasSince([line("entered", 1000), line("soiledByMassMouldering")], 2000)).toBeNull();
    expect(gasSince([line("soiledByMassMouldering", 1000)], 1000 + GAS_MS)).toBeNull();
  });
});

describe("gasCells", () => {
  it("picks dozens of different cells, the same for the same seed", () => {
    const cells = gasCells(floor, 7);
    expect(cells).toHaveLength(cloudCount(100));
    expect(cells.length).toBe(50);
    expect(new Set(cells).size).toBe(cells.length);
    expect(gasCells(floor, 7)).toEqual(cells);
    expect(gasCells(floor, 8)).not.toEqual(cells);
  });

  it("never asks for more clouds than cells, and caps a large room", () => {
    expect(cloudCount(5)).toBe(5);
    expect(cloudCount(1000)).toBe(120);
  });
});

describe("RoomGas", () => {
  const gas = (start: number, dx = 0) => ({ start, cells: [{ cell: { x: 1, y: 2 }, x: 50 + dx, y: 60, at: 0 }] });

  it("makes clouds about a person's size", () => {
    for (let i = 0; i < 50; i++) for (const p of cloudPuffs()) expect(Math.hypot(p.x, p.y) + p.scale * 3.5).toBeLessThanOrEqual(26);
  });

  it("turns a cloud in place, keeps it while the scene moves, and replaces it for new gas", () => {
    const room = new RoomGas();
    room.setTexture(new Texture());
    room.setGas("LABORATORY", gas(0));
    const layer = room.layerFor({ x: 1, y: 2 })!;
    const clump = layer.children[0]!;
    room.update(3000, false);
    const { x, y } = clump.position, turned = clump.rotation;
    expect(layer.alpha).toBe(1);
    expect(room.update(3001, false)).toBe(false);
    expect(room.update(4000, false)).toBe(true);
    expect(clump.rotation).not.toBe(turned);
    expect(clump.position).toMatchObject({ x, y });

    room.setGas("LABORATORY", gas(0, 10));
    expect(room.layerFor({ x: 1, y: 2 })).toBe(layer);
    expect(layer.position.x).toBe(60);

    room.setGas("LABORATORY", gas(5000));
    expect(room.layerFor({ x: 1, y: 2 })).not.toBe(layer);
    room.destroy();
    expect(room.active).toBe(false);
  });

  it("only fades with reduced motion", () => {
    const room = new RoomGas();
    room.setGas("LABORATORY", gas(0));
    const layer = room.layerFor({ x: 1, y: 2 })!;
    const start = layer.children[0]!.rotation;
    room.update(500, true);
    expect(layer.alpha).toBeGreaterThan(0);
    expect(layer.children[0]!.rotation).toBe(start);
  });
});
