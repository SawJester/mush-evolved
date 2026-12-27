// @vitest-environment jsdom
// The end screen's graph of humans left (#912): its layout, and what choosing a point does.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HumansLeft } from "@mush2/shared";
import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { HumansGraph } from "../../src/hud/HumansGraph.tsx";
import { humansGraph, POINT_WIDTH } from "../../src/hud/humansGraph.ts";
import { type ReplayHud, ReplayHudProvider } from "../../src/hud/replayHud.tsx";
import { parseReplayParams } from "../../src/replay/transport.ts";

afterEach(cleanup);

const LEFT: HumansLeft = {
  start: 16,
  moments: [
    { kind: "chosen", cycle: 3, mind: "p1", character: "chun", input: 20 },
    { kind: "chosen", cycle: 3, mind: "p2", character: "ian", input: 20 },
    { kind: "converted", cycle: 9, mind: "p3", character: "hua", input: 80 },
    { kind: "died", cycle: 9, mind: "p4", character: "frieda", input: 81 },
    { kind: "cured", cycle: 12, mind: "p3", character: "hua", input: 99 },
  ],
};

const show = (props: { replayId?: string } = {}, hud: ReplayHud | null = null) =>
  render(
    <MemoryRouter>
      <ReplayHudProvider value={hud}>
        <HumansGraph humansLeft={LEFT} endCycle={20} cyclesPerDay={8} {...props} />
      </ReplayHudProvider>
    </MemoryRouter>,
  );
const readout = () => document.querySelector(".humans-readout")!.textContent;

describe("humansGraph", () => {
  it("gives each replay step one point, and keeps points of one cycle a finger apart", () => {
    const { points, width } = humansGraph(LEFT, 20, 8);
    expect(points.map((p) => [p.before, p.humans])).toEqual([[16, 14], [14, 13], [13, 12], [12, 13]]);
    expect(points[0]!.changes).toEqual([{ kind: "chosen", characters: ["chun", "ian"] }]);
    for (const [i, p] of points.entries()) if (i > 0) expect(p.x - points[i - 1]!.x).toBeGreaterThanOrEqual(POINT_WIDTH);
    expect(points.at(-1)!.x).toBeLessThan(width);
  });

  it("doesn't join steps that were never stamped", () => {
    const moments = LEFT.moments.map(({ input: _, ...m }) => m);
    expect(humansGraph({ start: 16, moments }, 20, 8).points).toHaveLength(5);
  });
});

describe("HumansGraph", () => {
  it("lists every point as a link to its replay step, all-seeing, following who it happened to", () => {
    show({ replayId: "room-1" });
    const links = within(screen.getByRole("list", { name: "Humans left" })).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("aria-label"))).toEqual([
      "Day 1 · cycle 3. Chosen as Mush: Chun and Ian. 14 humans left.",
      "Day 2 · cycle 1. Became Mush: Hua. 13 humans left.",
      "Day 2 · cycle 1. Died: Frieda. 12 humans left.",
      "Day 2 · cycle 4. Cured: Hua. 13 humans left.",
    ]);
    const [path, query] = links[2]!.getAttribute("href")!.split("?");
    expect(path).toBe("/replay/room-1");
    expect(parseReplayParams(query!)).toMatchObject({ input: 81, seat: "p4", allSeeing: true, room: null });
  });

  it("says what a point is on focus, without opening anything", () => {
    show({ replayId: "room-1" });
    fireEvent.focus(screen.getAllByRole("link")[1]!);
    expect(readout()).toContain("Became Mush: Hua.");
  });

  it("moves the replay it is inside instead", () => {
    const openMoment = vi.fn();
    show({}, { reveal: null, channels: [], characterOf: () => undefined, jump: () => {}, openMoment } as unknown as ReplayHud);
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getAllByRole("button")[2]!);
    expect(openMoment).toHaveBeenCalledExactlyOnceWith(81, "p4");
  });

  it("shows a point on a finger's first tap and opens it on the second", () => {
    const openMoment = vi.fn();
    show({}, { reveal: null, channels: [], characterOf: () => undefined, jump: () => {}, openMoment } as unknown as ReplayHud);
    const point = screen.getAllByRole("button")[1]!;
    const tap = () => {
      fireEvent(point, Object.assign(new MouseEvent("pointerdown", { bubbles: true }), { pointerType: "touch" }));
      fireEvent.focus(point);
      fireEvent.click(point);
    };
    tap();
    expect(openMoment).not.toHaveBeenCalled();
    expect(readout()).toContain("Became Mush: Hua. 13 humans left. Tap again");
    tap();
    expect(openMoment).toHaveBeenCalledOnce();
  });

  it("has no links without a replay, and still says what happened", () => {
    show();
    expect(screen.queryByRole("link")).toBeNull();
    fireEvent.click(screen.getAllByRole("button")[0]!);
    expect(readout()).toContain("Chosen as Mush: Chun and Ian.");
  });
});
