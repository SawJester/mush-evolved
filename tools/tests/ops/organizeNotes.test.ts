import { describe, expect, it } from "vitest";
import { mergeReport, type OrganizedBullet, organizedBody, organizePrompt, parseOrganized } from "../../src/ops/organizeNotes.ts";
import { patchNotesBodyProblem } from "../../src/ops/releaseInfo.ts";

const entries = ["Doors cost 1 AP.", "Back closes a terminal.", "Back closes a dialog.", "The wiki has a map."];
const bullet = (section: string, text: string, ...from: number[]) => ({ section, text, from });

describe("organizing release notes", () => {
  it("numbers the lines from 1", () => {
    expect(organizePrompt(entries.slice(0, 2))).toBe("1. Doors cost 1 AP.\n2. Back closes a terminal.");
  });

  it("keeps an unmerged line's own text and a merged bullet's new text on one line", () => {
    const answer = {
      bullets: [
        bullet("Gameplay", "Doors are cheaper!", 1),
        bullet("UI/UX", "- Back closes a terminal\n or dialog.", 3, 2),
        bullet("Site", "", 4),
      ],
    };
    expect(parseOrganized(answer, entries)).toEqual([
      { section: "Gameplay", text: "Doors cost 1 AP.", from: [0] },
      { section: "UI/UX", text: "Back closes a terminal or dialog.", from: [1, 2] },
      { section: "Site", text: "The wiki has a map.", from: [3] },
    ]);
  });

  it("refuses an answer that leaves out, repeats or invents a line", () => {
    const parse = (...bullets: unknown[]) => parseOrganized({ bullets }, entries);
    expect(parse(bullet("Gameplay", "x", 1, 2))).toEqual({ problem: "line 3, 4 was left out" });
    expect(parse(bullet("Gameplay", "x", 1, 2), bullet("Site", "x", 2, 3, 4))).toEqual({ problem: "line 2 is used twice" });
    for (const n of [0, 5, 1.5, "1"]) expect(parse({ section: "Site", text: "x", from: [n] })).toHaveProperty("problem");
  });

  it("refuses a malformed answer", () => {
    for (const answer of [undefined, null, "text", {}, { bullets: [null] }]) {
      expect(parseOrganized(answer, entries)).toHaveProperty("problem");
    }
    expect(parseOrganized({ bullets: [bullet("Lore", "x", 1, 2, 3, 4)] }, entries)).toHaveProperty("problem");
    expect(parseOrganized({ bullets: [bullet("Site", "  ", 1, 2, 3, 4)] }, entries)).toHaveProperty("problem");
    expect(parseOrganized({ bullets: [bullet("Site", "x")] }, entries)).toHaveProperty("problem");
  });

  it("writes ### sections in a fixed order, without empty ones", () => {
    const bullets: OrganizedBullet[] = [
      { section: "Site", text: "D.", from: [3] },
      { section: "Gameplay", text: "A.", from: [0] },
      { section: "Site", text: "B.", from: [1] },
      { section: "Gameplay", text: "C.", from: [2] },
    ];
    const body = organizedBody(bullets);
    expect(body).toBe("### Gameplay\n\n- A.\n- C.\n\n### Site\n\n- D.\n- B.");
    expect(patchNotesBodyProblem(body)).toBeUndefined();
    expect(organizedBody(bullets.slice(0, 3))).toBe("- A.\n- D.\n- B.");
  });

  it("reports each merged bullet with the lines it came from", () => {
    const bullets: OrganizedBullet[] = [
      { section: "Gameplay", text: entries[0]!, from: [0] },
      { section: "UI/UX", text: "Back closes both.", from: [1, 2] },
    ];
    expect(mergeReport(bullets, entries)).toBe(
      "* Back closes both.\n    was: Back closes a terminal.\n    was: Back closes a dialog.",
    );
    expect(mergeReport(bullets.slice(0, 1), entries)).toBe("");
  });
});
