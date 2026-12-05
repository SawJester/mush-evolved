import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

// Each module in an import cycle, loaded first into an empty module graph. A cycle only crashes ("Class extends value
// undefined", "Cannot access X before initialization") when it is entered at the wrong module, so a test file that
// happens to import a different module first hides it; this tries every way in. A module outside every cycle can't
// crash this way, and loading it enters each cycle it reaches at a cycle member, which is tried here on its own, so
// only cycle members are loaded (loading all 400-odd modules took about 8s). Type-only imports are erased, so they
// don't count.
const modules = import.meta.glob("../src/**/*.ts");
const here = dirname(new URL(import.meta.url).pathname);
const key = (abs: string) => `../${abs.slice(resolve(here, "..").length + 1)}`;

/** The runtime imports of each module, as glob keys. Only relative static imports are used in `shared/src`. */
function importGraph(): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const path of Object.keys(modules)) {
    const abs = resolve(here, path);
    const source = readFileSync(abs, "utf8");
    const deps: string[] = [];
    for (const m of source.matchAll(/^(import|export)(\s+type\b)?[^;]*?\sfrom\s*["'](\.{1,2}\/[^"']+)["']/gm)) {
      if (m[2]) continue;
      const dep = key(resolve(dirname(abs), m[3]!));
      if (dep in modules) deps.push(dep);
    }
    graph.set(path, deps);
  }
  return graph;
}

/** Modules in a cycle: strongly connected components of more than one module, or a module importing itself (Tarjan). */
function cycleMembers(graph: Map<string, string[]>): string[] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const found: string[] = [];
  const visit = (v: string) => {
    index.set(v, index.size);
    low.set(v, index.get(v)!);
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v)!) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) !== index.get(v)) return;
    const scc: string[] = [];
    let w: string;
    do {
      w = stack.pop()!;
      onStack.delete(w);
      scc.push(w);
    } while (w !== v);
    if (scc.length > 1 || graph.get(v)!.includes(v)) found.push(...scc);
  };
  for (const v of graph.keys()) if (!index.has(v)) visit(v);
  return found.sort();
}

const graph = importGraph();
const inCycles = cycleMembers(graph);

describe("every shared module in an import cycle", () => {
  it("the scan sees the imports (rules.ts imports something)", () => {
    expect(graph.get("../src/rules.ts")?.length).toBeGreaterThan(0);
  });

  it.each(inCycles)("loads on its own: %s", async (path) => {
    vi.resetModules();
    await expect(modules[path]!()).resolves.toBeDefined();
  });
});
