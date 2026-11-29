import { describe, expect, it } from "vitest";
import { clipName, isEmoteToken, nameFits, nameLength, nameRawCap, tokenize } from "../src/emoteTokens.ts";

const known = new Set(["ap", "mp", "pa", "chao", "triumph_mush"]);
const split = (text: string) => tokenize(text, (t) => known.has(t));

describe("tokenize", () => {
  it("splits text around known tokens", () => {
    expect(split("I have 3 :ap: left")).toEqual([{ text: "I have 3 " }, { token: "ap" }, { text: " left" }]);
  });

  it("keeps plain text as one piece, and empty text as none", () => {
    expect(split("hello")).toEqual([{ text: "hello" }]);
    expect(split("")).toEqual([]);
  });

  it("leaves unknown tokens as typed", () => {
    expect(split("a :nope: b")).toEqual([{ text: "a :nope: b" }]);
  });

  it("leaves times alone", () => {
    expect(split("at 12:30:45 sharp")).toEqual([{ text: "at 12:30:45 sharp" }]);
  });

  it("lets an unknown token's closing colon open the next one", () => {
    expect(split("12:30:ap:")).toEqual([{ text: "12:30" }, { token: "ap" }]);
  });

  it("renders aliases and ids with underscores", () => {
    expect(split(":pa::triumph_mush:")).toEqual([{ token: "pa" }, { token: "triumph_mush" }]);
  });

  it("splits adjacent tokens", () => {
    expect(split(":ap::mp:")).toEqual([{ token: "ap" }, { token: "mp" }]);
    expect(split(":ap::ap::ap:")).toEqual([{ token: "ap" }, { token: "ap" }, { token: "ap" }]);
  });

  it("leaves uppercase, too-short and too-long tokens alone", () => {
    expect(split(":AP: :Ap: :a: ::")).toEqual([{ text: ":AP: :Ap: :a: ::" }]);
    const long = `:${"a".repeat(33)}:`;
    expect(tokenize(long, () => true)).toEqual([{ text: long }]);
    expect(tokenize(`:${"a".repeat(32)}:`, () => true)).toEqual([{ token: "a".repeat(32) }]);
  });

  it("needs both colons", () => {
    expect(split(":ap ap: :ap")).toEqual([{ text: ":ap ap: :ap" }]);
  });
});

describe("name lengths (#526)", () => {
  it("counts a known emote id or alias as one character, and anything else at its length", () => {
    expect(isEmoteToken("frieda")).toBe(true);
    expect(isEmoteToken("pa")).toBe(true);
    expect(nameLength("Ops :frieda:")).toBe(5);
    expect(nameLength(":pa::ap:")).toBe(2);
    expect(nameLength(":nope:")).toBe(6);
    expect(nameLength(":Frieda:")).toBe(8);
  });

  it("fits a name by its counted length, under a raw cap", () => {
    expect(nameFits(":frieda:".repeat(10), 24)).toBe(true);
    expect(nameFits(`${"x".repeat(20)}:frieda:`, 21)).toBe(true);
    expect(nameFits(`${"x".repeat(21)}:frieda:`, 21)).toBe(false);
    // The raw cap: twelve 17-character tokens count 12 but are 204 long, over 24 * 4.
    expect(nameRawCap(24)).toBe(96);
    expect(nameFits(":sismic_activity:".repeat(12), 24)).toBe(false);
    expect(nameFits(":sismic_activity:".repeat(5), 24)).toBe(true);
  });

  it("clips a name to fit without cutting an emote in half", () => {
    expect(clipName("abc", 5)).toBe("abc");
    expect(clipName("abcdef", 3)).toBe("abc");
    expect(clipName("ab:frieda:cd", 3)).toBe("ab:frieda:");
    expect(clipName("abc:frieda:", 3)).toBe("abc");
    expect(clipName(":sismic_activity:".repeat(6), 24)).toBe(":sismic_activity:".repeat(5));
    expect(nameFits(clipName("x:ap:".repeat(50), 24), 24)).toBe(true);
  });
});
