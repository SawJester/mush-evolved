// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { actionTarget, CORPSE_ITEM, SUPPORT_DRONE_ITEM, type Action, type PlayerView } from "@mush2/shared";
import { begun, useActingOn } from "../../src/iso/useActingOn.ts";

const shower: Action = { type: "shower", equipment: "e1" };
const heal: Action = { type: "heal", target: "p2" };
const examine: Action = { type: "examine", target: { kind: "equipment", id: "e2" } };
const under = (action: Action, since: number) => ({ action, since, until: since + 1000 });

describe("begun", () => {
  it("is a newly started timed action", () => {
    expect(begun({ current: null, queue: [] }, { current: under(shower, 1), queue: [] })).toBe(shower);
    expect(begun({ current: under(shower, 1), queue: [heal] }, { current: under(heal, 2), queue: [] })).toBe(heal);
  });
  it("is nothing while the same action is under way, even if the queue was cleared", () => {
    expect(begun({ current: under(shower, 1), queue: [] }, { current: under(shower, 1), queue: [] })).toBeUndefined();
    expect(begun({ current: under(shower, 1), queue: [heal, examine] }, { current: under(shower, 1), queue: [] })).toBeUndefined();
  });
  it("is the last instant action that ran once nothing is under way", () => {
    expect(begun({ current: under(shower, 1), queue: [examine, heal] }, { current: null, queue: [] })).toBe(heal);
    expect(begun({ current: under(shower, 1), queue: [examine, heal] }, { current: null, queue: [heal] })).toBe(examine);
  });
  it("is nothing when an action just finishes", () => {
    expect(begun({ current: under(shower, 1), queue: [] }, { current: null, queue: [] })).toBeUndefined();
  });
});

describe("actionTarget", () => {
  it("finds equipment, items, people and examined things, and nothing for untargeted actions", () => {
    expect(actionTarget(shower)).toEqual({ kind: "equipment", id: "e1" });
    expect(actionTarget({ type: "take", item: "i1" })).toEqual({ kind: "item", id: "i1" });
    expect(actionTarget(heal)).toEqual({ kind: "player", id: "p2" });
    expect(actionTarget({ type: "vaccinate", target: "p2" })).toEqual({ kind: "player", id: "p2" });
    expect(actionTarget(examine)).toEqual({ kind: "equipment", id: "e2" });
    expect(actionTarget({ type: "repair", door: "BRIDGE|CORRIDOR_FRONT" })).toEqual({ kind: "door", id: "BRIDGE|CORRIDOR_FRONT" });
    expect(actionTarget({ type: "move", to: "BRIDGE" } as Action)).toBeNull();
    expect(actionTarget({ type: "ready" })).toBeNull();
  });
});

describe("useActingOn", () => {
  it("brings whoever you go about with on a move, leaves them for equipment, and stays with them otherwise", () => {
    const you = { id: "p1", current: null, queue: [] } as unknown as PlayerView["you"];
    const { result } = renderHook(() => useActingOn(you));
    const party = (action: Action) => {
      act(() => result.current.sent(action));
      return result.current.actingOn?.party;
    };
    expect(party({ type: "move", to: "BRIDGE" } as Action)).toBe("bring");
    expect(party({ type: "repair", equipment: "e1" } as Action)).toBe("leave");
    expect(party({ type: "take", item: "i1" })).toBe("stay");
  });

  it("while watching a camera, asks only for what ends the watching (#861)", () => {
    const you = { id: "p1", current: null, queue: [] } as unknown as PlayerView["you"];
    const { result } = renderHook(() => useActingOn(you, [], true));
    act(() => result.current.sent({ type: "drop", item: "i1" }));
    expect(result.current.actingOn).toBeNull();
    act(() => result.current.sent({ type: "repair", equipment: "e1" } as Action));
    expect(result.current.actingOn?.target).toEqual({ kind: "equipment", id: "e1" });
  });

  it("goes to the shelf for a public take or drop, but not for what lies on the floor", () => {
    const you = { id: "p1", current: null, queue: [] } as unknown as PlayerView["you"];
    const held = [{ id: "i1", type: "hacker_kit" }, { id: "body", type: CORPSE_ITEM }];
    const inRoom = [{ id: "drone", type: SUPPORT_DRONE_ITEM }];
    const { result, rerender } = renderHook(({ statuses }) => useActingOn(you, statuses, false, [held, inRoom]), { initialProps: { statuses: [] as string[] } });
    const request = (action: Action) => {
      act(() => result.current.sent(action));
      return result.current.actingOn;
    };
    for (const type of ["take", "drop"] as const) {
      expect(request({ type, item: "i1" })).toMatchObject({ target: { kind: "shelf" }, share: true, party: "stay" });
      expect(request({ type, item: "body" })?.target).toEqual({ kind: "item", id: "body" });
      expect(request({ type, item: "drone" })?.target).toEqual({ kind: "item", id: "drone" });
    }
    expect(request({ type: "hide", item: "i1" })?.target).toEqual({ kind: "item", id: "i1" });
    rerender({ statuses: ["nimble"] });
    expect(request({ type: "take", item: "i1" })).toMatchObject({ target: { kind: "item", id: "i1" }, share: false });
  });

  it("forgets the last request, and numbers the next one after it", () => {
    const you = { id: "p1", current: null, queue: [] } as unknown as PlayerView["you"];
    const { result } = renderHook(() => useActingOn(you));
    act(() => result.current.sent(heal));
    const n = result.current.actingOn!.n;
    act(() => result.current.forget());
    expect(result.current.actingOn).toBeNull();
    act(() => result.current.sent(heal));
    expect(result.current.actingOn!.n).toBeGreaterThan(n);
  });
});
