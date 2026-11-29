import { describe, expect, it } from "vitest";
import { tokenize } from "./tokenize.ts";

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
