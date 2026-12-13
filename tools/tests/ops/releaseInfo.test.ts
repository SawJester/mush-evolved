import { describe, expect, it } from "vitest";
import {
  compareReleases,
  isReleaseTag,
  NO_CHANGES,
  nextReleaseTag,
  parseLive,
  previousRelease,
  releaseDay,
  releaseNotes,
} from "../../src/ops/releaseInfo.ts";

describe("release tags (#702)", () => {
  it("accepts YYYY.MM.DD and YYYY.MM.DD.N from 2 up", () => {
    for (const tag of ["2026.12.12", "2026.12.12.2", "2026.01.31.9", "2027.02.01.10"]) expect(isReleaseTag(tag)).toBe(true);
  });

  it("rejects every other format", () => {
    for (const tag of [
      "v2026.12.12",
      "2026.12.12.1",
      "2026.12.12.0",
      "2026.12.12.02",
      "2026.13.01",
      "2026.00.10",
      "2026.12.32",
      "2026.1.12",
      "2026-12-12",
      "2026.12.12-rc",
      "2026.12.12.2.3",
      "1999.12.12",
    ]) {
      expect(isReleaseTag(tag), tag).toBe(false);
    }
  });

  it("orders by date, then by the day's number", () => {
    const sorted = ["2026.12.12.10", "2026.12.13", "2026.12.12", "2026.12.12.2", "2026.11.30"].sort(compareReleases);
    expect(sorted).toEqual(["2026.11.30", "2026.12.12", "2026.12.12.2", "2026.12.12.10", "2026.12.13"]);
  });

  it("finds the latest earlier release, ignoring tags that aren't releases", () => {
    const tags = ["2026.12.01", "2026.12.12", "2026.12.12.2", "v1.0", "2026.12.12-test"];
    expect(previousRelease(tags, "2026.12.12.3")).toBe("2026.12.12.2");
    expect(previousRelease(tags, "2026.12.12")).toBe("2026.12.01");
    expect(previousRelease(["v1.0"], "2026.12.12")).toBeUndefined();
    expect(previousRelease([], "2026.12.12")).toBeUndefined();
  });
});

describe("npm run release's next tag (#702)", () => {
  it("is the plain date for the day's first release, then .2, .3 after the highest taken", () => {
    expect(nextReleaseTag([], "2026.12.12")).toBe("2026.12.12");
    expect(nextReleaseTag(["2026.12.11", "2026.12.11.2"], "2026.12.12")).toBe("2026.12.12");
    expect(nextReleaseTag(["2026.12.12"], "2026.12.12")).toBe("2026.12.12.2");
    expect(nextReleaseTag(["2026.12.12", "2026.12.12.2", "2026.12.12.9"], "2026.12.12")).toBe("2026.12.12.10");
  });

  it("ignores tags that aren't releases", () => {
    expect(nextReleaseTag(["2026.12.12-test", "2026.12.12.1", "2026.12.123"], "2026.12.12")).toBe("2026.12.12");
  });

  it("names the day from the local date", () => {
    expect(releaseDay(new Date(2026, 0, 5, 23, 59))).toBe("2026.01.05");
    expect(isReleaseTag(releaseDay(new Date()))).toBe(true);
  });
});

describe("release notes (#702)", () => {
  it("lists one bullet per Changelog trailer, in order, with the text unchanged", () => {
    const log = "Hydropots can be repaired by any crew member.\n\n\nThe pilot loses 1 AP less per hunter.\nFixed a crash.\n\n";
    expect(releaseNotes(log)).toBe(
      "- Hydropots can be repaired by any crew member.\n- The pilot loses 1 AP less per hunter.\n- Fixed a crash.\n",
    );
  });

  it("says there are no gameplay changes when no commit has a trailer", () => {
    expect(releaseNotes("\n\n\n")).toBe(`${NO_CHANGES}\n`);
    expect(releaseNotes("")).toBe(`${NO_CHANGES}\n`);
  });
});

describe("a deployment's live version (#702)", () => {
  const status = { versions: [{ version_id: "v1", percentage: 100 }] };
  const view = {
    annotations: { "workers/tag": "2026.12.12", "workers/triggered_by": "upload" },
    resources: { bindings: [{ name: "DEPLOYMENT", text: "staging" }, { name: "RULES_VERSION", text: "abc123" }] },
  };

  it("reads the version, its commit and its release tag", () => {
    expect(parseLive(status, view)).toEqual({ versionId: "v1", rulesVersion: "abc123", tag: "2026.12.12" });
  });

  it("has no tag for an untagged deploy", () => {
    expect(parseLive(status, { ...view, annotations: { "workers/triggered_by": "upload" } })).toEqual({
      versionId: "v1",
      rulesVersion: "abc123",
    });
  });

  it("refuses a deployment split across versions", () => {
    const split = { versions: [{ version_id: "v1" }, { version_id: "v2" }] };
    expect(parseLive(split, view)).toEqual({ problem: "the live deployment is split across 2 versions" });
  });
});
