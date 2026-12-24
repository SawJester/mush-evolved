import { describe, expect, it } from "vitest";
import { companionOf, followerOf, leaderOf, steer } from "../../src/iso/party.ts";

const people = [{ id: "a", you: false, follows: "b" }, { id: "b", you: false }, { id: "c", you: false }];
const as = (id: string) => people.map((p) => ({ ...p, you: p.id === id }));
const row = [0, 1, 2, 3, 4].map((x) => ({ x, y: 0 }));

describe("party", () => {
  it("knows who leads and who follows", () => {
    expect(leaderOf(people, "a")?.id).toBe("b");
    expect(followerOf(people, "b")?.id).toBe("a");
    expect(leaderOf(people, "c")).toBeUndefined();
    expect(followerOf(people, undefined)).toBeUndefined();
    expect(leaderOf([people[0]!], "a")).toBeUndefined();
  });
  it("gives your companion whichever of the two you are", () => {
    expect(companionOf(as("a"))).toBe("b");
    expect(companionOf(as("b"))).toBe("a");
    expect(companionOf(as("c"))).toBeUndefined();
    expect(companionOf(people)).toBeUndefined();
  });
  it("puts the follower a cell behind where the leader is sent", () => {
    expect(steer(row, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 0 }).behind).toEqual({ x: 3, y: 0 });
  });
  it("leaves the follower where they are when the leader has nowhere to go", () => {
    expect(steer(row, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }).behind).toEqual({ x: 0, y: 0 });
    expect(steer(row, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 9, y: 9 })).toEqual({ path: undefined, behind: { x: 0, y: 0 } });
  });
});
