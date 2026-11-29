import type { RateLimitCount, SeatHolder } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { countRateLimited, holderAt, loadRateLimited } from "../src/seatHolders.ts";

describe("holderAt (#531)", () => {
  // p0: Ann from input 1 (t=100); p1: Bob from input 2; Cat takes p0 over at input 10 (t=1000); Ann takes it back at 20 (t=2000).
  const holders: SeatHolder[] = [
    { seat: "p0", accountId: "ann", fromSeq: 1, at: 100 },
    { seat: "p1", accountId: "bob", fromSeq: 2, at: 200 },
    { seat: "p0", accountId: "cat", fromSeq: 10, at: 1000 },
    { seat: "p0", accountId: "ann", fromSeq: 20, at: 2000 },
  ];

  it("names the first holder when the seat never changed hands", () => {
    expect(holderAt(holders, "p1", { seq: 2 })).toBe("bob");
    expect(holderAt(holders, "p1", { seq: 500 })).toBe("bob");
    expect(holderAt(holders, "p1", { at: 9999 })).toBe("bob");
  });

  it("is null before the seat's first holder, and for a seat nobody held", () => {
    expect(holderAt(holders, "p1", { seq: 1 })).toBeNull();
    expect(holderAt(holders, "p0", { at: 99 })).toBeNull();
    expect(holderAt(holders, "p5", { seq: 5 })).toBeNull();
  });

  it("follows a takeover by seq, the takeover's own input being the new holder's", () => {
    expect(holderAt(holders, "p0", { seq: 9 })).toBe("ann");
    expect(holderAt(holders, "p0", { seq: 10 })).toBe("cat");
    expect(holderAt(holders, "p0", { seq: 19 })).toBe("cat");
  });

  it("follows a takeover by time, from the takeover's own time", () => {
    expect(holderAt(holders, "p0", { at: 999 })).toBe("ann");
    expect(holderAt(holders, "p0", { at: 1000 })).toBe("cat");
    expect(holderAt(holders, "p0", { at: 1999 })).toBe("cat");
  });

  it("gives the seat back to an account that takes it again", () => {
    expect(holderAt(holders, "p0", { seq: 20 })).toBe("ann");
    expect(holderAt(holders, "p0", { at: 5000 })).toBe("ann");
  });

  it("doesn't depend on the list's order", () => {
    expect(holderAt([...holders].reverse(), "p0", { seq: 15 })).toBe("cat");
  });
});

describe("rate-limit counts per holder (#531)", () => {
  it("counts each holder of a seat apart", () => {
    const counts: RateLimitCount[] = [];
    countRateLimited(counts, "p0", "ann");
    countRateLimited(counts, "p0", "ann");
    countRateLimited(counts, "p0", "cat");
    countRateLimited(counts, "p1", null);
    expect(counts).toEqual([
      { seat: "p0", accountId: "ann", count: 2 },
      { seat: "p0", accountId: "cat", count: 1 },
      { seat: "p1", accountId: null, count: 1 },
    ]);
  });

  it("loads the older per-seat record under each seat's stored account", () => {
    expect(loadRateLimited({ p0: 2, p1: 1 }, { p0: "ann" })).toEqual([
      { seat: "p0", accountId: "ann", count: 2 },
      { seat: "p1", accountId: null, count: 1 },
    ]);
    const list = [{ seat: "p0", accountId: "ann", count: 3 }];
    expect(loadRateLimited(list, {})).toBe(list);
    expect(loadRateLimited(undefined, {})).toEqual([]);
  });
});
