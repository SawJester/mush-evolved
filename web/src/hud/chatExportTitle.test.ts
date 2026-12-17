import { describe, expect, it } from "vitest";
import { plainTitle } from "./chatExportTitle.ts";

describe("plainTitle", () => {
  it("drops markdown emphasis and characters file names can't hold", () => {
    expect(plainTitle("**Plan**: hull / _oxygen_?")).toBe("Plan hull oxygen");
    expect(plainTitle("Mush channel")).toBe("Mush channel");
  });
});
