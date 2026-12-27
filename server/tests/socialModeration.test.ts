import { describe, expect, it } from "vitest";
import { isCheatMessage, isSocialMessage, type SharedPlantRow } from "@mush2/shared";
import { hasActionText, moderateActionText, moderateSocial } from "../src/socialModeration.ts";

const row = (effects: string): SharedPlantRow => ({ species: "fruit_banana", effects, thirst: 0, sickCycles: null, young: false });

describe("moderateSocial", () => {
  it("passes chat through, keeping the raw text only when moderation changed it", () => {
    expect(moderateSocial({ type: "chat", channel: "global", text: "hello" }, "p1")).toEqual({
      ok: true,
      input: { type: "chat", channel: "global", text: "hello", by: "p1" },
      raw: undefined,
    });
    const changed = moderateSocial({ type: "chat", channel: "global", text: "oh  zorblaxt" }, "p1");
    expect(changed).toEqual({ ok: true, input: { type: "chat", channel: "global", text: "oh ********", by: "p1" }, raw: "oh  zorblaxt" });
  });

  it("keeps allowlisted links in chat and shares, never in names (#592)", () => {
    const link = "https://en.emushpedia.com/wiki/Daedalus";
    const text = (r: ReturnType<typeof moderateSocial>) => (r.ok && "text" in r.input ? r.input.text : null);
    const name = (r: ReturnType<typeof moderateSocial>) => (r.ok && "name" in r.input ? r.input.name : null);
    expect(text(moderateSocial({ type: "chat", channel: "global", text: link }, "p1"))).toBe(link);
    expect(text(moderateSocial({ type: "sharePilgred", percent: 10, text: link }, "p1"))).toBe(link);
    expect(name(moderateSocial({ type: "createChannel", members: ["p2"], name: link }, "p1"))).toBe("[link removed]");
    expect(name(moderateSocial({ type: "renameItem", item: "i1", name: "https://youtu.be/x" }, "p1"))).toBe("[link removed]");
  });

  it("blocks empty chat with moderation's reason, and a share with share_text_invalid", () => {
    expect(moderateSocial({ type: "chat", channel: "global", text: "   " }, "p1")).toEqual({
      ok: false,
      error: "empty_message",
      blocked: { type: "chat", raw: "   ", reason: "empty_message" },
    });
    const share = moderateSocial({ type: "sharePlanet", planet: "x", sectors: [], text: "" }, "p1");
    expect(share).toMatchObject({ ok: false, error: "share_text_invalid", blocked: { type: "sharePlanet", reason: "empty_message" } });
  });

  it("moderates a general announcement (#393) like chat", () => {
    expect(moderateSocial({ type: "announce", text: "oh  zorblaxt", source: "itrackie" }, "p1")).toEqual({
      ok: true,
      input: { type: "announce", text: "oh ********", source: "itrackie", by: "p1" },
      raw: "oh  zorblaxt",
    });
    expect(moderateSocial({ type: "announce", text: "  ", source: "megaphone" }, "p1")).toMatchObject({ ok: false, error: "empty_message", blocked: { type: "announce" } });
  });

  it("moderates minigame scheduling (#742) and rejects censored words", () => {
    expect(moderateSocial({ type: "scheduleMinigame", minigame: "ship_naming" }, "p1")).toEqual({
      ok: true,
      input: { type: "scheduleMinigame", by: "p1", minigame: "ship_naming" },
    });
    expect(moderateSocial({ type: "scheduleMinigame", minigame: "hangman", word: "  space  ship " }, "p1")).toEqual({
      ok: true,
      input: { type: "scheduleMinigame", by: "p1", minigame: "hangman", word: "space ship" },
    });
    expect(moderateSocial({ type: "scheduleMinigame", minigame: "hangman", word: "zorblaxt" }, "p1")).toMatchObject({
      ok: false,
      error: "minigame_word_censored",
      blocked: { type: "scheduleMinigame", raw: "zorblaxt", reason: "word_censored" },
    });
    expect(moderateSocial({ type: "scheduleMinigame", minigame: "hangman", word: "   " }, "p1")).toMatchObject({
      ok: false,
      error: "minigame_word_invalid",
      blocked: { type: "scheduleMinigame", reason: "empty_message" },
    });
    expect(moderateSocial({ type: "cancelMinigame" }, "p1")).toEqual({
      ok: true,
      input: { type: "cancelMinigame", by: "p1" },
    });
  });

  it("moderates Ship naming submissions (#743) and rejects censored names", () => {
    expect(moderateSocial({ type: "submitShipName", name: "  USS   Starlight  " }, "p1")).toEqual({
      ok: true,
      input: { type: "submitShipName", by: "p1", name: "USS Starlight" },
    });
    expect(moderateSocial({ type: "submitShipName", name: "zorblaxt" }, "p1")).toMatchObject({
      ok: false,
      error: "ship_name_censored",
      blocked: { type: "submitShipName", raw: "zorblaxt", reason: "word_censored" },
    });
    expect(moderateSocial({ type: "submitShipName", name: "   " }, "p1")).toMatchObject({
      ok: false,
      error: "ship_name_invalid",
      blocked: { type: "submitShipName", reason: "empty_message" },
    });
    expect(moderateSocial({ type: "submitShipName", name: "a".repeat(41) }, "p1")).toMatchObject({
      ok: false,
      error: "ship_name_invalid",
      blocked: { type: "submitShipName", reason: "message_too_long" },
    });
  });

  it("lets a private channel go unnamed but moderates a thread's name", () => {
    expect(moderateSocial({ type: "createChannel", members: ["p2"] }, "p1")).toEqual({
      ok: true,
      input: { type: "createChannel", members: ["p2"], by: "p1", name: "" },
    });
    expect(moderateSocial({ type: "createThread", name: "" }, "p1")).toMatchObject({ ok: false, blocked: { type: "createThread" } });
  });

  it("moderates a thread's starter message as chat, links allowed, and refuses the thread with it (#589)", () => {
    expect(moderateSocial({ type: "createThread", name: "Plans", text: "oh  zorblaxt" }, "p1")).toEqual({
      ok: true,
      input: { type: "createThread", name: "Plans", text: "oh ********", by: "p1" },
      raw: "Plans\n---\noh  zorblaxt",
    });
    // A blank starter is dropped: the thread starts empty.
    expect(moderateSocial({ type: "createThread", name: "Plans", text: "  " }, "p1")).toEqual({ ok: true, input: { type: "createThread", name: "Plans", by: "p1" } });
    expect(moderateSocial({ type: "createThread", name: "Plans", text: "x".repeat(5000) }, "p1")).toMatchObject({
      ok: false,
      error: "message_too_long",
      blocked: { type: "createThread", raw: "x".repeat(5000) },
    });
  });

  it("moderates every plant row and blocks on the first bad one", () => {
    const ok = moderateSocial({ type: "sharePlants", plants: [row(""), row("heals  zorblaxt")], text: "" }, "p1");
    expect(ok).toEqual({
      ok: true,
      input: { type: "sharePlants", by: "p1", plants: [row(""), row("heals ********")], text: "" },
      raw: "heals  zorblaxt",
    });
    const long = "x".repeat(10_000);
    expect(moderateSocial({ type: "sharePlants", plants: [row(long)], text: "" }, "p1")).toMatchObject({
      ok: false,
      error: "share_text_invalid",
      blocked: { type: "sharePlants", raw: long, reason: "message_too_long" },
    });
  });

  it("clears an empty item name and refuses a bad one", () => {
    expect(moderateSocial({ type: "renameItem", item: 7, name: " " }, "p1")).toEqual({ ok: true, input: { type: "renameItem", by: "p1", item: 7, name: "" } });
    expect(moderateSocial({ type: "renameItem", item: 7, name: "a".repeat(500) }, "p1")).toMatchObject({ ok: false, error: "item_name_invalid" });
  });

  it("moderates private channel renames, allowing blank to clear", () => {
    expect(moderateSocial({ type: "renameChannel", channel: "pc-1", name: "  " }, "p1")).toEqual({
      ok: true,
      input: { type: "renameChannel", by: "p1", channel: "pc-1", name: "" },
    });
    expect(moderateSocial({ type: "renameChannel", channel: "pc-1", name: "ops  zorblaxt" }, "p1")).toEqual({
      ok: true,
      input: { type: "renameChannel", by: "p1", channel: "pc-1", name: "ops ********" },
      raw: "ops  zorblaxt",
    });
    // Emotes count as one character in the rules (#526), so moderation only caps the raw length.
    const emotes = ":frieda:".repeat(5);
    expect(moderateSocial({ type: "renameChannel", channel: "pc-1", name: emotes }, "p1")).toEqual({
      ok: true,
      input: { type: "renameChannel", by: "p1", channel: "pc-1", name: emotes },
    });
    expect(moderateSocial({ type: "renameChannel", channel: "pc-1", name: "a".repeat(500) }, "p1")).toMatchObject({
      ok: false,
      error: "channel_name_invalid",
    });
  });

  it("passes a PILGRED share without text, and messages with no free text, straight through", () => {
    expect(moderateSocial({ type: "sharePilgred", percent: 40, text: "" }, "p1")).toEqual({ ok: true, input: { type: "sharePilgred", by: "p1", percent: 40, text: "" } });
    expect(moderateSocial({ type: "leaveChannel", channel: "private:1" as never }, "p1")).toEqual({ ok: true, input: { type: "leaveChannel", channel: "private:1", by: "p1" } });
  });

  it("moderates hangmanWord and strips invisible characters before comparing minigame text", () => {
    expect(isSocialMessage({ type: "hangmanWord", word: "nebula" })).toBe(true);
    expect(moderateSocial({ type: "hangmanWord", word: "  nebula  " }, "p1")).toEqual({
      ok: true,
      input: { type: "hangmanWord", by: "p1", word: "nebula" },
    });
    expect(moderateSocial({ type: "hangmanWord", word: "zorblaxt" }, "p1")).toMatchObject({
      ok: false,
      error: "minigame_word_censored",
    });
    // Zero-width space is stripped as whitespace, not treated as censorship.
    expect(moderateSocial({ type: "scheduleMinigame", minigame: "hangman", word: "star\u200blight" }, "p1")).toEqual({
      ok: true,
      input: { type: "scheduleMinigame", by: "p1", minigame: "hangman", word: "star light" },
    });
    expect(moderateSocial({ type: "submitShipName", name: "Star\u200bLight" }, "p1")).toEqual({
      ok: true,
      input: { type: "submitShipName", by: "p1", name: "Star Light" },
    });
  });
});

describe("message groups", () => {
  it("tells social messages and cheats apart", () => {
    expect(isSocialMessage({ type: "chat", channel: "global", text: "hi" })).toBe(true);
    expect(isSocialMessage({ type: "walk", x: 0, y: 0, sitting: false })).toBe(false);
    // Leave ship is a player's choice during pre-selection (#529); the server gates it after.
    expect(isCheatMessage({ type: "leaveShip" })).toBe(false);
    expect(isCheatMessage({ type: "action", action: { type: "warp_to_planet" } as never })).toBe(true);
    expect(isCheatMessage({ type: "clearQueue" })).toBe(false);
  });
});

describe("moderateActionText", () => {
  it("moderates a joke like chat, keeping the raw text only when it changed", () => {
    const joke = { type: "tell_joke" as const, target: "p2", text: "oh  zorblaxt" };
    expect(hasActionText(joke)).toBe(true);
    expect(moderateActionText(joke)).toEqual({ ok: true, action: { ...joke, text: "oh ********" }, raw: "oh  zorblaxt" });
    expect(moderateActionText({ ...joke, text: "hello" })).toEqual({ ok: true, action: { ...joke, text: "hello" }, raw: undefined });
  });

  it("refuses an empty or oversized joke, for the record", () => {
    const joke = { type: "tell_joke" as const, target: "p2", text: "  " };
    expect(moderateActionText(joke)).toMatchObject({ ok: false, error: "joke_empty", blocked: { type: "tell_joke", reason: "empty_message" } });
    expect(moderateActionText({ ...joke, text: "x".repeat(301) })).toMatchObject({ ok: false, error: "joke_invalid" });
  });

  it("moderates a post-it like a joke, lets a blank one through, and refuses an oversized one", () => {
    const note = { type: "write_post_it" as const, item: "i1", text: "oh  zorblaxt" };
    expect(hasActionText(note)).toBe(true);
    expect(moderateActionText(note)).toEqual({ ok: true, action: { ...note, text: "oh ********" }, raw: "oh  zorblaxt" });
    expect(moderateActionText({ ...note, text: "" })).toEqual({ ok: true, action: { ...note, text: "" }, raw: undefined });
    expect(moderateActionText({ ...note, text: "  " })).toEqual({ ok: true, action: { ...note, text: "" }, raw: "  " });
    expect(moderateActionText({ ...note, text: "x".repeat(301) })).toMatchObject({ ok: false, error: "post_it_invalid" });
  });

  it("passes an action without text through untouched", () => {
    const search = { type: "search" as const };
    expect(hasActionText(search)).toBe(false);
    expect(moderateActionText(search)).toEqual({ ok: true, action: search });
  });
});
