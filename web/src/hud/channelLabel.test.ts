import { characterUsername, type PlayerId } from "@mush2/shared";
import { keyFromSelector, type TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { channelLabel, characterLookup } from "./channelLabel.ts";

const stubT = ((key: string | (($: never) => unknown), opts?: Record<string, unknown>) => {
  const resolved = typeof key === "function" ? keyFromSelector(key as never) : key;
  return opts ? `${resolved}:${JSON.stringify(opts)}` : resolved;
}) as unknown as TFunction;
const id = (s: string) => s as PlayerId;
const characterOf = characterLookup({
  you: { id: id("p1"), character: "paola" },
  players: [
    { id: id("p2"), character: "chun" },
    { id: id("p3"), character: "kuanti" },
  ],
});
const unnamed = { name: "", day: 2, cycleOfDay: 5 };

describe("channelLabel", () => {
  it("keeps a channel's own name", () => {
    expect(channelLabel(stubT, { ...unnamed, name: "Plans", members: [id("p1"), id("p2")] }, characterOf)).toBe("Plans");
  });

  it("names an unnamed channel by its members' usernames, comma separated, in member order", () => {
    const label = channelLabel(stubT, { ...unnamed, members: [id("p2"), id("p1"), id("p3")] }, characterOf);
    expect(label).toBe(["chun", "paola", "kuanti"].map(characterUsername).join(", "));
  });

  it("skips members the view doesn't know and falls back to the day and cycle with none", () => {
    expect(channelLabel(stubT, { ...unnamed, members: [id("p9"), id("p2")] }, characterOf)).toBe(characterUsername("chun"));
    expect(channelLabel(stubT, { ...unnamed, members: [id("p9")] }, characterOf)).toBe('channels.defaultName:{"day":2,"cycle":5}');
  });
});
