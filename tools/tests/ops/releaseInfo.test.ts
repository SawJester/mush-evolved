import { patchNotesAnchor } from "@mush2/shared";
import { slug } from "github-slugger";
import { describe, expect, it } from "vitest";
import {
  approvedVersionChange,
  changelogEntries,
  compareReleases,
  formatPatchNotesSection,
  hasPatchNotesSection,
  isReleaseTag,
  NO_CHANGES,
  nextReleaseTag,
  parseLive,
  patchNotesBody,
  patchNotesBodyProblem,
  patchNotesSection,
  prependPatchNotes,
  previousRelease,
  releaseDay,
  releaseNotes,
  stateVersionChanges,
  stateVersionsIn,
  versionApprovalLine,
  waitingEditor,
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
  // `git log --format=%B%x00`: each full message, then a NUL.
  const log = (...messages: string[]) => messages.map((m) => `${m}\n\0`).join("\n");
  const attribution = "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";

  it("lists one bullet per Changelog line, in order, with the text unchanged", () => {
    const messages = log(
      `Let anyone repair hydropots\n\nBody.\n\nChangelog: Hydropots can be repaired by any crew member.\n${attribution}`,
      "Refactor the pilot code\n\nNo player-visible change.",
      "Tune hunters and fix a crash\n\nChangelog: The pilot loses 1 AP less per hunter.\nChangelog: Fixed a crash.",
    );
    expect(releaseNotes(messages)).toBe(
      "- Hydropots can be repaired by any crew member.\n- The pilot loses 1 AP less per hunter.\n- Fixed a crash.\n",
    );
  });

  it("reads a Changelog line outside the last paragraph, where git's trailer parser skips it", () => {
    const messages = log(`Block the link with Sol\n\nBody.\n\nChangelog: Sol can't be reached yet.\n\n${attribution}`);
    expect(changelogEntries(messages)).toEqual(["Sol can't be reached yet."]);
  });

  it("joins indented continuation lines, and ignores indented or empty Changelog lines", () => {
    const messages = log("Subject\n\n    Changelog: quoted, not a trailer.\n\nChangelog: One long\n  sentence.\nChangelog:");
    expect(changelogEntries(messages)).toEqual(["One long sentence."]);
  });

  it("says there are no gameplay changes when no commit has a Changelog line", () => {
    expect(releaseNotes(log("Subject\n\nBody.", `Other\n\n${attribution}`))).toBe(`${NO_CHANGES}\n`);
    expect(releaseNotes("")).toBe(`${NO_CHANGES}\n`);
  });
});

describe("wiki patch notes (#720)", () => {
  const page = `---
title: "Patch notes"
description: "Player-facing changes in each release of Mush: Evolved."
---

## 2026.12.13

- Old change.
`;


  it("formats a release section headed by its tag", () => {
    expect(formatPatchNotesSection("2026.12.15", patchNotesBody(["One.", "Two."]))).toBe(
      "## 2026.12.15\n\n- One.\n- Two.",
    );
    expect(() => formatPatchNotesSection("2026.12.15", patchNotesBody([]))).toThrow();
    expect(() => formatPatchNotesSection("not-a-tag", "- One.")).toThrow();
  });

  it("accepts edited notes with ### subheadings but not # or ## headings, which would end the section", () => {
    expect(patchNotesBodyProblem("### Skills\n\n- One.")).toBeUndefined();
    expect(patchNotesBodyProblem("  \n")).toBe("the notes are empty");
    expect(patchNotesBodyProblem("- One.\n## 2026.12.14")).toMatch(/heading/);
    expect(patchNotesBodyProblem("# Title\n- One.")).toMatch(/heading/);
  });

  it("prepends edited notes as written, trimmed", () => {
    const edited = prependPatchNotes(page, "2026.12.15", "\n### Skills\n\n- Reworded.\n\n");
    expect(edited).toContain("## 2026.12.15\n\n### Skills\n\n- Reworded.\n\n## 2026.12.13");
  });

  it("reads a release's section back without its heading, up to the next release", () => {
    const two = prependPatchNotes(page, "2026.12.15", "### Skills\n\n- One.\n- Two.");
    expect(patchNotesSection(two, "2026.12.15")).toBe("### Skills\n\n- One.\n- Two.");
    expect(patchNotesSection(two, "2026.12.13")).toBe("- Old change.");
    expect(patchNotesSection(two, "2026.12.13.2")).toBeUndefined();
  });

  it("prepends the newest release right after the frontmatter", () => {
    expect(prependPatchNotes(page, "2026.12.15", ["New change.", "Another."])).toBe(`---
title: "Patch notes"
description: "Player-facing changes in each release of Mush: Evolved."
---

## 2026.12.15

- New change.
- Another.

## 2026.12.13

- Old change.
`);
  });

  it("detects whether a release section is present", () => {
    expect(hasPatchNotesSection(page, "2026.12.13")).toBe(true);
    expect(hasPatchNotesSection(page, "2026.12.13.2")).toBe(false);
    expect(hasPatchNotesSection(page, "2026.12.15")).toBe(false);
  });

  it("refuses duplicate sections or pages without frontmatter", () => {
    expect(() => prependPatchNotes(page, "2026.12.13", ["Dup."])).toThrow();
    expect(() => prependPatchNotes("## 2026.12.13\n", "2026.12.15", ["No fm."])).toThrow();
  });

  it("matches the heading anchor Starlight (github-slugger) generates for release tags", () => {
    for (const tag of ["2026.12.15", "2026.12.15.2", "2026.12.15.10"]) {
      expect(patchNotesAnchor(tag)).toBe(slug(tag));
    }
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

describe("game-version changes at release", () => {
  it("reads both versions from normalizeState.ts's source", () => {
    expect(stateVersionsIn("export const STATE_VERSION = 126;\nexport const MIN_STATE_VERSION = 114;")).toEqual({ state: 126, min: 114 });
    expect(stateVersionsIn("export const STATE_VERSION = 126;")).toBeUndefined();
  });

  it("lists nothing when neither version moves, and each move when one does", () => {
    expect(stateVersionChanges({ state: 5, min: 2 }, { state: 5, min: 2 }, "staging")).toEqual([]);
    expect(stateVersionChanges({ state: 5, min: 2 }, { state: 6, min: 2 }, "staging")[0]).toBe("STATE_VERSION goes 5 -> 6.");
    const both = stateVersionChanges({ state: 5, min: 2 }, { state: 6, min: 3 }, "staging");
    expect(both).toHaveLength(4);
    expect(both[1]).toContain("EVERY GAME RUNNING ON STAGING ENDS");
    expect(stateVersionChanges({ state: 6, min: 2 }, { state: 5, min: 2 }, "staging")[0]).toContain("goes DOWN");
  });

  it("round-trips the approval line through a tag message, for its environment only", () => {
    const message = `2026.12.21\n\n${versionApprovalLine("staging", { state: 125, min: 114 })}\n`;
    expect(message).toContain("Allow-Version-Change: staging from 125/114");
    expect(approvedVersionChange(message, "staging")).toEqual({ state: 125, min: 114 });
    expect(approvedVersionChange(message, "production")).toBeUndefined();
    expect(approvedVersionChange("2026.12.21", "staging")).toBeUndefined();
  });
});

describe("waitingEditor", () => {
  it("adds --wait to VS Code, which otherwise returns before the notes are edited", () => {
    expect(waitingEditor("code")).toBe("code --wait");
    expect(waitingEditor("/usr/bin/code -n")).toBe("/usr/bin/code -n --wait");
  });

  it("leaves a command that already waits, and other editors, alone", () => {
    for (const editor of ["code --wait", "code -w", "nano", "vim"]) expect(waitingEditor(editor)).toBe(editor);
  });
});
