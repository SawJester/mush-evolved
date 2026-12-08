import { describe, expect, it } from "vitest";
import { checkDisplayName } from "../src/accounts.ts";
import { wordFilter } from "../src/moderation.ts";
import { SLURS } from "../src/slurList.ts";
import { MAX_NAME_LENGTH } from "../src/protocol.ts";

describe("checkDisplayName", () => {
  it("folds whitespace and trims", () => {
    expect(checkDisplayName("  Kuan \t Ti ")).toEqual({ ok: true, name: "Kuan Ti" });
  });

  it("keeps accented and non-Latin names", () => {
    expect(checkDisplayName("Élodie")).toEqual({ ok: true, name: "Élodie" });
    expect(checkDisplayName("周")).toEqual({ ok: true, name: "周" });
  });

  it("refuses an empty name", () => {
    expect(checkDisplayName(" \n ")).toEqual({ ok: false, reason: "name_empty" });
  });

  it("refuses a name over MAX_NAME_LENGTH, after folding whitespace", () => {
    expect(checkDisplayName("x".repeat(MAX_NAME_LENGTH)).ok).toBe(true);
    expect(checkDisplayName(`${"x".repeat(MAX_NAME_LENGTH - 1)}    y`)).toEqual({ ok: false, reason: "name_too_long" });
  });

  it("refuses rather than masks a name moderation would change", () => {
    expect(checkDisplayName("blorp happens", wordFilter(["blorp"]))).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("www.spam.test")).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("Chun​")).toEqual({ ok: false, reason: "name_rejected" });
  });

  it("refuses a name with a listed slur, and allows swearing (#325)", () => {
    expect(checkDisplayName(`Captain ${SLURS[0]!.word}`)).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("Shit Happens")).toEqual({ ok: true, name: "Shit Happens" });
  });

  it("refuses a name containing a bare domain, email or phone number (#641)", () => {
    expect(checkDisplayName("discord.gg/abc")).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("see example.com")).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("a@b.co")).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("555-123-4567")).toEqual({ ok: false, reason: "name_rejected" });
    expect(checkDisplayName("Mr.Smith")).toEqual({ ok: true, name: "Mr.Smith" });
  });
});
