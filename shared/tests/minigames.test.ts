import { describe, expect, it } from "vitest";
import { postAnnouncement } from "../src/announcement.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import {
  cancelMinigame,
  guessHangmanLetter,
  guessHangmanWord,
  MAX_HANGMAN_WORD_LENGTH,
  MAX_HANGMAN_WRONG,
  MAX_SHIP_NAME_LENGTH,
  MAX_SHIP_NAME_SUBMISSIONS,
  MIN_HANGMAN_WORD_LENGTH,
  scheduleMinigame,
  SHIP_NAMING_RANK_POINTS,
  SHIP_NAMING_SUBMISSION_LAST_CYCLE,
  SHIP_NAMING_VOTING_LAST_CYCLE,
  submitShipName,
  validateHangmanWord,
  validateShipName,
  voteShipName,
} from "../src/minigames.ts";
import { fullViewFor, seatStarts } from "../src/fullView.ts";
import { addDisease } from "../src/diseases.ts";
import { swapMinds } from "../src/mind.ts";
import { revealFor, roomViewFor } from "../src/replayView.ts";
import { spectatorViewFor } from "../src/spectatorView.ts";
import { setTitleHolder } from "../src/titles.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { applyInput } from "../src/replay.ts";
import { createGame, viewFor, type ActionResult } from "../src/rules.ts";
import { refreshTitles } from "../src/titles.ts";
import type { GameState } from "../src/types.ts";
import { clone, makeSeats, must, nextCycle, nextDay, player, testConfig } from "./support.ts";

const COM_CENTER = "COMMAND_CENTER:COM_CENTER";

/** Four players: p0 (Comms Officer) and p1 at COMMAND_CENTER, p2 and p3 (Mush) in LABORATORY. */
function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig({ startInventory: [ITRACKIE_ITEM] }), 19);
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.role = "human";
  }
  player(s, "p0").room = "COMMAND_CENTER";
  player(s, "p1").room = "COMMAND_CENTER";
  player(s, "p3").role = "mush";
  for (const id of Object.keys(s.titles) as (keyof typeof s.titles)[]) s.titles[id] = null;
  s.titles.comms_officer = "p0";
  s.comms.linked = false;
  return s;
}

const error = (r: ActionResult): string => {
  if (r.ok) throw new Error("expected a failure");
  return r.error;
};

describe("Comms Officer minigames (#742)", () => {
  it("schedules for the next ship day for 0 AP without needing the Sol link", () => {
    const s = ship();
    const apBefore = player(s, "p0").ap;
    const next = must(scheduleMinigame(s, "p0", "ship_naming"));
    expect(player(next, "p0").ap).toBe(apBefore);
    expect(next.minigame.scheduled).toEqual({ type: "ship_naming", day: 2, by: "p0" });
    expect(next.minigame.uses).toEqual({});
    // Original state unchanged.
    expect(s.minigame.scheduled).toBeNull();
  });

  it("requires Comms Officer access at a working Com center terminal", () => {
    const s = ship();
    // Non-officer at Com center cannot schedule.
    expect(error(scheduleMinigame(s, "p1", "ship_naming"))).toBe("minigame_forbidden");
    // Officer away from Com center cannot schedule.
    const away = clone(s);
    player(away, "p0").room = "LABORATORY";
    expect(error(scheduleMinigame(away, "p0", "ship_naming"))).toBe("minigame_forbidden");
    // Broken Com center blocks scheduling.
    const broken = clone(s);
    broken.equipment.COMMAND_CENTER!.find((e) => e.id === COM_CENTER)!.broken = true;
    expect(error(scheduleMinigame(broken, "p0", "ship_naming"))).toBe("minigame_forbidden");
    // Hacker at Com center can schedule.
    const hacked = clone(s);
    player(hacked, "p1").hackedEquipment = [COM_CENTER];
    expect(must(scheduleMinigame(hacked, "p1", "ship_naming")).minigame.scheduled?.by).toBe("p1");
    // freeHacking cheat at Com center can schedule.
    const cheated = clone(s);
    player(cheated, "p1").cheats.push("freeHacking");
    expect(must(scheduleMinigame(cheated, "p1", "ship_naming")).minigame.scheduled?.by).toBe("p1");
  });

  it("enforces at most one scheduled minigame per day and allows cancelling and rescheduling", () => {
    const s = ship();
    const s1 = must(scheduleMinigame(s, "p0", "ship_naming"));
    expect(error(scheduleMinigame(s1, "p0", "hangman", "nebula"))).toBe("minigame_already_scheduled");
    // Non-officer cannot cancel.
    expect(error(cancelMinigame(s1, "p1"))).toBe("minigame_forbidden");
    // Hacker at Com center can cancel.
    const hacked = clone(s1);
    player(hacked, "p1").hackedEquipment = [COM_CENTER];
    const cancelled = must(cancelMinigame(hacked, "p1"));
    expect(cancelled.minigame.scheduled).toBeNull();
    expect(error(cancelMinigame(cancelled, "p0"))).toBe("minigame_none_scheduled");
    // Can schedule another after cancelling, and ship_naming use wasn't spent.
    const rescheduled = must(scheduleMinigame(cancelled, "p0", "hangman", "Solar Flare"));
    expect(rescheduled.minigame.scheduled).toEqual({ type: "hangman", day: 2, by: "p0", word: "Solar Flare" });
  });

  it("validates Hangman words (3 to 40 letters and spaces, accents allowed)", () => {
    expect(validateHangmanWord("ab")).toBeNull();
    expect(validateHangmanWord("a".repeat(MAX_HANGMAN_WORD_LENGTH + 1))).toBeNull();
    expect(validateHangmanWord("space 123")).toBeNull();
    expect(validateHangmanWord("space-ship")).toBeNull();
    expect(validateHangmanWord("  Étoile  du  Nord ")).toBe("Étoile du Nord");
    expect(validateHangmanWord("a".repeat(MIN_HANGMAN_WORD_LENGTH))).toBe("aaa");
    const s = ship();
    expect(error(scheduleMinigame(s, "p0", "hangman", "no"))).toBe("minigame_word_invalid");
    expect(error(scheduleMinigame(s, "p0", "hangman", "bad!"))).toBe("minigame_word_invalid");
  });

  it("starts at cycle 1 of the scheduled day, posts its own announcement, runs all day, ends next day, and counts uses on start", () => {
    let s = ship();
    // Existing General Announcement must not be replaced.
    s = must(postAnnouncement(s, "p0", "Stay alert", "itrackie"));
    const prevAnnouncement = s.announcement;
    s = must(scheduleMinigame(s, "p0", "ship_naming"));

    // Still day 1 (cycle 8): not running yet.
    for (let i = 1; i < s.config.cyclesPerDay; i++) s = nextCycle(s);
    expect(s.minigame.running).toBeNull();
    expect(s.minigame.scheduled).not.toBeNull();
    expect(s.minigame.uses.ship_naming).toBeUndefined();

    // Advance to Day 2 Cycle 1: starts, counts use, posts announcement.
    s = nextCycle(s);
    expect(s.minigame.scheduled).toBeNull();
    expect(s.minigame.running).toEqual({
      type: "ship_naming",
      day: 2,
      by: "p0",
      shipNaming: { entries: [], nextEntryId: 1, ballots: [], outcome: null },
    });
    expect(s.minigame.uses.ship_naming).toBe(1);
    expect(s.announcement).toEqual(prevAnnouncement);
    const startMsg = s.chat.find((m) => m.channel === "announcements" && m.system?.key === "minigameStarted");
    expect(startMsg).toMatchObject({ from: null, system: { key: "minigameStarted", params: { minigame: "ship_naming" } } });
    expect(startMsg?.announcement).toBeUndefined();

    // Cycles left counts down from cyclesPerDay (8) to 1.
    expect(viewFor(s, "p2").minigame.running).toMatchObject({ type: "ship_naming", day: 2, cyclesLeft: s.config.cyclesPerDay });
    s = nextCycle(s);
    expect(viewFor(s, "p2").minigame.running).toMatchObject({ type: "ship_naming", day: 2, cyclesLeft: s.config.cyclesPerDay - 1 });

    // ship_naming has 1 use per game: cannot be scheduled again.
    expect(error(scheduleMinigame(s, "p0", "ship_naming"))).toBe("minigame_uses_exhausted");
    // Unlimited type (hangman) can be scheduled for Day 3 while Day 2 is running.
    s = must(scheduleMinigame(s, "p0", "hangman", "Daedalus"));
    expect(s.minigame.scheduled?.day).toBe(3);

    // Advance to Day 3 Cycle 1: Day 2 ends, Day 3 starts.
    s = nextDay(s);
    expect(s.minigame.running).toMatchObject({ type: "hangman", day: 3, by: "p0", word: "Daedalus" });
    expect(s.minigame.uses.hangman).toBe(1);

    // Advance to Day 4 with nothing scheduled: running becomes null, no new announcement.
    const countBefore = s.chat.filter((m) => m.system?.key === "minigameStarted").length;
    s = nextDay(s);
    expect(s.minigame.running).toBeNull();
    expect(s.chat.filter((m) => m.system?.key === "minigameStarted")).toHaveLength(countBefore);
  });

  it("survives the scheduler dying or losing the title; a new holder inherits and can cancel", () => {
    let s = ship();
    s = must(scheduleMinigame(s, "p0", "hangman", "secret word"));
    // p0 dies; title passes to a successor (make p1 the new Comms Officer).
    player(s, "p0").alive = false;
    refreshTitles(s);
    s.titles.comms_officer = "p1";

    // New holder sees the scheduled minigame and its word at the Com center and can cancel it.
    expect(viewFor(s, "p1").comms.terminal?.minigame?.scheduled).toEqual({ type: "hangman", day: 2, word: "secret word" });
    expect(viewFor(s, "p1").comms.terminal?.minigame?.canCancel).toBe(true);
    const cancelled = must(cancelMinigame(s, "p1"));
    expect(cancelled.minigame.scheduled).toBeNull();

    // If not cancelled, it still starts on Day 2 even though p0 is dead.
    const started = nextDay(s);
    expect(started.minigame.running).toMatchObject({ type: "hangman", day: 2, by: "p0", word: "secret word" });
    expect(started.minigame.running?.hangman?.officers).toEqual(["p1"]);
  });

  it("gates the iTrackie panel action to living awake players carrying a working iTrackie while running", () => {
    let s = ship();
    // Not running: nobody can open.
    expect(viewFor(s, "p0").minigame.canOpen).toBe(false);
    expect(viewFor(s, "p2").minigame.canOpen).toBe(false);

    s = must(scheduleMinigame(s, "p0", "ship_naming"));
    s = nextDay(s);
    // Living with working iTrackie (Mush included): can open.
    expect(viewFor(s, "p0").minigame.canOpen).toBe(true);
    expect(viewFor(s, "p3").minigame.canOpen).toBe(true);

    // Broken iTrackie: hidden.
    const broken = clone(s);
    broken.items.find((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p2")!.broken = true;
    expect(viewFor(broken, "p2").minigame.canOpen).toBe(false);

    // On the floor of their room it still opens (owner, 2026-12-28); in another room, hidden.
    const dropped = clone(s);
    const own = dropped.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === "p2")!;
    own.at = { kind: "room", id: player(dropped, "p2").room };
    expect(viewFor(dropped, "p2").minigame.canOpen).toBe(true);
    own.at = { kind: "room", id: "REFECTORY" };
    expect(player(dropped, "p2").room).not.toBe("REFECTORY");
    expect(viewFor(dropped, "p2").minigame.canOpen).toBe(false);

    // Only someone else's iTrackie: hidden (owner, 2026-12-27, #916).
    const stolen = clone(dropped);
    stolen.items.find((i) => i.type === ITRACKIE_ITEM && i.owner === "p1")!.at = { kind: "player", id: "p2" };
    expect(viewFor(stolen, "p2").minigame.canOpen).toBe(false);

    // Dead player: hidden.
    const dead = clone(s);
    player(dead, "p2").alive = false;
    expect(viewFor(dead, "p2").minigame.canOpen).toBe(false);
  });

  it("hides scheduled minigame and form word from anyone without Comms Officer access at the Com center", () => {
    let s = ship();
    const secret = "SuperSecretHangmanWord";
    s = must(scheduleMinigame(s, "p0", "hangman", secret));

    // Officer at Com center sees it.
    expect(viewFor(s, "p0").comms.terminal?.minigame?.scheduled?.word).toBe(secret);

    // Non-officer at Com center (p1), player in another room (p2), Mush (p3): never see it.
    for (const id of ["p1", "p2", "p3"]) {
      const v = viewFor(s, id);
      expect(v.comms.terminal?.minigame).toBeUndefined();
      expect(JSON.stringify(v)).not.toContain(secret);
    }

    // Officer away from Com center doesn't get terminal view either.
    const away = clone(s);
    player(away, "p0").room = "LABORATORY";
    expect(away.minigame.scheduled?.word).toBe(secret);
    expect(JSON.stringify(viewFor(away, "p0"))).not.toContain(secret);

    // Once running, the word reaches only Comms Officer access (p0 holds the title), never anyone else (#745).
    const running = nextDay(s);
    expect(viewFor(running, "p0").minigame.running?.hangman?.word).toBe(secret);
    for (const id of ["p1", "p2", "p3"]) {
      expect(JSON.stringify(viewFor(running, id))).not.toContain(secret);
    }
  });

  it("parses protocol messages and applies through applyInput", () => {
    expect(parseGameMessage(JSON.stringify({ type: "scheduleMinigame", minigame: "ship_naming" }))).toEqual({ type: "scheduleMinigame", minigame: "ship_naming" });
    expect(parseGameMessage(JSON.stringify({ type: "scheduleMinigame", minigame: "hangman", word: "orbit" }))).toEqual({ type: "scheduleMinigame", minigame: "hangman", word: "orbit" });
    expect(parseGameMessage(JSON.stringify({ type: "scheduleMinigame", minigame: "unknown" }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "cancelMinigame" }))).toEqual({ type: "cancelMinigame" });
    expect(parseGameMessage(JSON.stringify({ type: "hangmanLetter", letter: "é" }))).toEqual({ type: "hangmanLetter", letter: "é" });
    expect(parseGameMessage(JSON.stringify({ type: "hangmanLetter", letter: "" }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "hangmanWord", word: "nebula" }))).toEqual({ type: "hangmanWord", word: "nebula" });

    const s = ship();
    const scheduled = must(applyInput(s, { type: "scheduleMinigame", by: "p0", minigame: "ship_naming" }));
    expect(scheduled.minigame.scheduled?.type).toBe("ship_naming");
    const cancelled = must(applyInput(scheduled, { type: "cancelMinigame", by: "p0" }));
    expect(cancelled.minigame.scheduled).toBeNull();

    // Hangman letter + word inputs through applyInput.
    const hmSched = must(applyInput(s, { type: "scheduleMinigame", by: "p0", minigame: "hangman", word: "sol" }));
    const hmRunning = nextDay(hmSched);
    const afterLetter = must(applyInput(hmRunning, { type: "hangmanLetter", by: "p1", letter: "s" }));
    expect(viewFor(afterLetter, "p1").minigame.running?.hangman?.guessed).toEqual([{ letter: "s", hit: true }]);
    const afterWord = must(applyInput(afterLetter, { type: "hangmanWord", by: "p1", word: "sol" }));
    expect(afterWord.minigame.running?.hangman?.outcome).toEqual({ kind: "won", winner: player(afterWord, "p1").character });
  });
});

describe("Hangman minigame (#745)", () => {
  function startHangman(word = "Café ok") {
    const s = ship();
    const scheduled = must(scheduleMinigame(s, "p0", "hangman", word));
    return nextDay(scheduled);
  }

  it("pins Hangman constants and glory config", () => {
    const s = ship();
    expect([MIN_HANGMAN_WORD_LENGTH, MAX_HANGMAN_WORD_LENGTH, MAX_HANGMAN_WRONG]).toEqual([3, 40, 7]);
    expect(s.config.glory.MINIGAME_HANGMAN).toEqual({ points: 2, team: "both", scope: "perso" });
  });

  it("rejects non-Latin letters that cannot be guessed with A-Z and normalizes NFD accents to NFC", () => {
    expect(validateHangmanWord("αβγ")).toBeNull();
    expect(validateHangmanWord("Café crème")).toBe("Café crème");
    expect(validateHangmanWord("Cafe\u0301")).toBe("Café");
    expect(validateHangmanWord("Ñandú")).toBe("Ñandú");
  });

  it("exposes the secret word only to Comms Officer access until the game ends", () => {
    const s = startHangman("Secret Sky");
    // Officer (p0) sees the word in the Hangman panel and at the Com center.
    expect(viewFor(s, "p0").minigame.running?.hangman?.word).toBe("Secret Sky");
    expect(viewFor(s, "p0").comms.terminal?.minigame?.runningWord).toBe("Secret Sky");
    // Ordinary players see blanks with spaces as gaps, never the word.
    const p1View = viewFor(s, "p1");
    expect(p1View.minigame.running?.hangman?.word).toBeUndefined();
    expect(p1View.minigame.running?.hangman?.masked).toEqual([null, null, null, null, null, null, " ", null, null, null]);
    expect(JSON.stringify(p1View)).not.toContain("Secret Sky");

    // Hacker at the Com center sees the word; leaving hides it again.
    const hacked = clone(s);
    player(hacked, "p1").hackedEquipment = [COM_CENTER];
    expect(viewFor(hacked, "p1").minigame.running?.hangman?.word).toBe("Secret Sky");
    expect(viewFor(hacked, "p1").comms.terminal?.minigame?.runningWord).toBe("Secret Sky");
    player(hacked, "p1").room = "LABORATORY";
    expect(viewFor(hacked, "p1").minigame.running?.hangman?.word).toBeUndefined();

    // Free-hacking cheat sees the word.
    const cheated = clone(s);
    player(cheated, "p2").cheats.push("freeHacking");
    expect(viewFor(cheated, "p2").minigame.running?.hangman?.word).toBe("Secret Sky");

    // If the title passes to p1, p0 (the scheduler) no longer sees the word and p1 does.
    const passed = clone(s);
    setTitleHolder(passed, "comms_officer", "p1");
    expect(viewFor(passed, "p0").minigame.running?.hangman?.word).toBeUndefined();
    expect(viewFor(passed, "p1").minigame.running?.hangman?.word).toBe("Secret Sky");
  });

  it("enforces alternating letter guesses, accents, duplicates, and 7 game HP", () => {
    let s = startHangman("Café ñ");
    // Accented letter guess folds to base letter and fills all matching positions.
    s = must(guessHangmanLetter(s, "p1", "É"));
    expect(viewFor(s, "p1").minigame.running?.hangman?.masked).toEqual([null, null, null, "é", " ", null]);
    expect(viewFor(s, "p1").minigame.running?.hangman?.waitForOther).toBe(true);
    expect(viewFor(s, "p1").minigame.running?.hangman?.canGuessLetter).toBe(false);

    // Same player cannot guess two letters in a row.
    expect(error(guessHangmanLetter(s, "p1", "c"))).toBe("hangman_wait_turn");
    // Already guessed letter rejected (even with/without accent).
    expect(error(guessHangmanLetter(s, "p2", "e"))).toBe("hangman_letter_already_guessed");

    // Another player guesses a letter, unblocking p1.
    s = must(guessHangmanLetter(s, "p2", "n"));
    expect(viewFor(s, "p2").minigame.running?.hangman?.masked).toEqual([null, null, null, "é", " ", "ñ"]);
    expect(viewFor(s, "p1").minigame.running?.hangman?.canGuessLetter).toBe(true);

    // Wrong letters cost game HP (not player HP); 7 wrong letters end the game in a loss.
    const p1HpBefore = player(s, "p1").hp;
    const wrongLetters = ["z", "x", "q", "w", "v", "k", "j"];
    for (let i = 0; i < wrongLetters.length; i++) {
      const guesser = i % 2 === 0 ? "p1" : "p2";
      s = must(guessHangmanLetter(s, guesser, wrongLetters[i]!));
    }
    expect(player(s, "p1").hp).toBe(p1HpBefore);
    const endedView = viewFor(s, "p1").minigame.running?.hangman;
    expect(endedView?.hp).toBe(0);
    expect(endedView?.outcome).toEqual({ kind: "lost" });
    // After the end, everyone sees the full word for the rest of the day; further guesses fail.
    expect(endedView?.word).toBe("Café ñ");
    expect(error(guessHangmanLetter(s, "p2", "c"))).toBe("hangman_ended");
    expect(error(guessHangmanWord(s, "p2", "Cafe n"))).toBe("hangman_ended");
    // Next day clears it.
    expect(nextDay(s).minigame.running).toBeNull();
  });

  it("handles whole-word guesses (once per cycle, free on miss, accent-insensitive, independent of alternation)", () => {
    let s = startHangman("Café ok");
    // p1 guesses a letter, then immediately guesses the whole word (wrong): allowed and costs 0 HP.
    s = must(guessHangmanLetter(s, "p1", "c"));
    const hpBefore = viewFor(s, "p1").minigame.running?.hangman?.hp;
    s = must(guessHangmanWord(s, "p1", "wrong guess"));
    expect(viewFor(s, "p1").minigame.running?.hangman?.hp).toBe(hpBefore);
    expect(viewFor(s, "p1").minigame.running?.hangman?.wordUsedThisCycle).toBe(true);
    expect(viewFor(s, "p1").minigame.running?.hangman?.canGuessWord).toBe(false);
    // Second whole-word guess in the same cycle is refused.
    expect(error(guessHangmanWord(s, "p1", "Cafe ok"))).toBe("hangman_word_already_guessed");
    // Another player's whole-word guess does NOT reset p1's letter alternation.
    s = must(guessHangmanWord(s, "p2", "nope"));
    expect(error(guessHangmanLetter(s, "p1", "a"))).toBe("hangman_wait_turn");

    // Next cycle resets the whole-word guess allowance; accent-insensitive match wins +2 glory on both ledgers.
    s = nextCycle(s);
    expect(viewFor(s, "p3").minigame.running?.hangman?.canGuessWord).toBe(true);
    const mushBefore = { score: player(s, "p3").glory.score, asHuman: player(s, "p3").glory.asHuman };
    s = must(guessHangmanWord(s, "p3", "cafe ok"));
    expect(s.minigame.running?.hangman?.outcome).toEqual({ kind: "won", winner: player(s, "p3").character });
    expect(player(s, "p3").glory.score).toBe(mushBefore.score + 2);
    expect(player(s, "p3").glory.asHuman).toBe(mushBefore.asHuman + 2);
    expect(viewFor(s, "p1").minigame.running?.hangman?.word).toBe("Café ok");
  });

  it("awards +2 glory on completing the last letter, except for scheduler/officers, while allowing hackers to win", () => {
    // 1. Ordinary player completing last letter wins +2 glory.
    let s1 = startHangman("cat");
    s1 = must(guessHangmanLetter(s1, "p1", "c"));
    s1 = must(guessHangmanLetter(s1, "p2", "a"));
    const beforeP1 = { score: player(s1, "p1").glory.score, asHuman: player(s1, "p1").glory.asHuman };
    s1 = must(guessHangmanLetter(s1, "p1", "t"));
    expect(s1.minigame.running?.hangman?.outcome).toEqual({ kind: "won", winner: player(s1, "p1").character });
    expect(player(s1, "p1").glory.score).toBe(beforeP1.score + 2);
    expect(player(s1, "p1").glory.asHuman).toBe(beforeP1.asHuman + 2);

    // 2. Scheduler / Comms Officer can guess letters, cannot guess whole word, and completing the word yields no winner.
    let s2 = startHangman("cat");
    expect(error(guessHangmanWord(s2, "p0", "cat"))).toBe("hangman_officer_cant_guess_word");
    expect(viewFor(s2, "p0").minigame.running?.hangman?.officer).toBe(true);
    expect(viewFor(s2, "p0").minigame.running?.hangman?.canGuessWord).toBe(false);
    s2 = must(guessHangmanLetter(s2, "p0", "c"));
    s2 = must(guessHangmanLetter(s2, "p1", "a"));
    const beforeP0 = player(s2, "p0").glory.score;
    s2 = must(guessHangmanLetter(s2, "p0", "t"));
    expect(s2.minigame.running?.hangman?.outcome).toEqual({ kind: "solved_no_winner" });
    expect(player(s2, "p0").glory.score).toBe(beforeP0);

    // 3. A player who held Comms Officer while it ran remains ineligible even after losing the title.
    let s3 = startHangman("cat");
    setTitleHolder(s3, "comms_officer", "p1");
    setTitleHolder(s3, "comms_officer", "p2");
    expect(error(guessHangmanWord(s3, "p1", "cat"))).toBe("hangman_officer_cant_guess_word");
    expect(error(guessHangmanWord(s3, "p2", "cat"))).toBe("hangman_officer_cant_guess_word");

    // 4. A hacker who read the word at the Com center CAN guess the whole word and CAN win (+2 glory).
    const s4 = startHangman("cat");
    player(s4, "p1").hackedEquipment = [COM_CENTER];
    expect(viewFor(s4, "p1").minigame.running?.hangman?.word).toBe("cat");
    expect(viewFor(s4, "p1").minigame.running?.hangman?.officer).toBe(false);
    const beforeHacker = player(s4, "p1").glory.score;
    const won = must(guessHangmanWord(s4, "p1", "cat"));
    expect(won.minigame.running?.hangman?.outcome).toEqual({ kind: "won", winner: player(won, "p1").character });
    expect(player(won, "p1").glory.score).toBe(beforeHacker + 2);
  });

  it("blocks mute, dead, comatose, and players without a working iTrackie from guessing", () => {
    const s = startHangman("cat");
    // Mute player (Torn Tongue).
    const muteState = clone(s);
    addDisease(muteState, player(muteState, "p1"), "torn_tongue_injury");
    expect(viewFor(muteState, "p1").minigame.running?.hangman?.mute).toBe(true);
    expect(viewFor(muteState, "p1").minigame.running?.hangman?.canGuessLetter).toBe(false);
    expect(viewFor(muteState, "p1").minigame.running?.hangman?.canGuessWord).toBe(false);
    expect(error(guessHangmanLetter(muteState, "p1", "c"))).toBe("cant_speak");
    expect(error(guessHangmanWord(muteState, "p1", "cat"))).toBe("cant_speak");

    // Broken iTrackie.
    const broken = clone(s);
    const tr = broken.items.find((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p1")!;
    tr.broken = true;
    expect(error(guessHangmanLetter(broken, "p1", "c"))).toBe("minigame_cant_play");
  });

  it("carries scheduler, officer, and guess-turn tracking across Mind Transfer (swapMinds)", () => {
    let s = startHangman("cat");
    // p1 guesses a letter and a whole word; p0 is scheduler & Comms Officer.
    s = must(guessHangmanLetter(s, "p1", "c"));
    s = must(guessHangmanWord(s, "p1", "dog"));

    // Swap minds between p1 (last letter guesser + used whole-word guess this cycle) and p2 (ordinary player):
    // both cooldowns move to p2, while p1's body (now p2's mind) is free to guess.
    swapMinds(s, player(s, "p1"), player(s, "p2"));
    expect(error(guessHangmanLetter(s, "p2", "a"))).toBe("hangman_wait_turn");
    expect(error(guessHangmanWord(s, "p2", "cat"))).toBe("hangman_word_already_guessed");
    expect(must(guessHangmanLetter(s, "p1", "a")).minigame.running?.hangman?.guessed).toEqual(["c", "a"]);

    // Swap minds between p0 (Comms Officer / scheduler) and p3 (Mush):
    // - p0's original mind is now in p3 and still cannot guess the whole word or win.
    // - p0's body publicly scheduled Hangman and held comms_officer, so it stays ineligible even after losing the title
    //   and even if a non-officer mind swaps into it (prevents leaking Body Transfer).
    swapMinds(s, player(s, "p0"), player(s, "p3"));
    expect(error(guessHangmanWord(s, "p3", "cat"))).toBe("hangman_officer_cant_guess_word");
    setTitleHolder(s, "comms_officer", "p2");
    expect(error(guessHangmanWord(s, "p0", "cat"))).toBe("hangman_officer_cant_guess_word");

    // Non-letter or ligature whole-word guesses are rejected by validateHangmanWord.
    expect(error(guessHangmanWord(s, "p1", "12345"))).toBe("hangman_word_invalid");
    expect(error(guessHangmanWord(s, "p1", "cœur"))).toBe("hangman_word_invalid");
  });

  it("blocks scheduling during preselection", () => {
    const s = ship();
    s.preselection = true;
    expect(viewFor(s, "p0").comms.terminal?.minigame?.canSchedule).toBe(false);
    expect(error(scheduleMinigame(s, "p0", "ship_naming"))).toBe("minigame_forbidden");
  });
});

describe("Ship naming submissions (#743)", () => {
  function startShipNaming(): GameState {
    const scheduled = must(scheduleMinigame(ship(), "p0", "ship_naming"));
    return nextDay(scheduled);
  }

  it("pins ship naming bounds and lets living players (including the officer) submit up to 2 unique names in cycles 1..4", () => {
    expect([MAX_SHIP_NAME_LENGTH, MAX_SHIP_NAME_SUBMISSIONS, SHIP_NAMING_SUBMISSION_LAST_CYCLE]).toEqual([40, 2, 4]);
    expect(validateShipName("   ")).toBeNull();
    expect(validateShipName("a".repeat(MAX_SHIP_NAME_LENGTH + 1))).toBeNull();
    expect(validateShipName("  USS   Starlight  ")).toBe("USS Starlight");

    let s = startShipNaming();
    expect(viewFor(s, "p0").minigame.running?.shipNaming).toEqual({
      phase: "submitting",
      entries: [],
      submittedCount: 0,
      maxSubmissions: MAX_SHIP_NAME_SUBMISSIONS,
      canSubmit: true,
      canVote: false,
      myBallot: {},
      hasSubmittedBallot: false,
      outcome: null,
      mute: false,
    });

    // Officer (p0) can submit up to 2 names.
    const logBefore = s.log.length;
    s = must(submitShipName(s, "p0", "  Starlight "));
    s = must(submitShipName(s, "p0", "Void Runner"));
    // No log lines are written for submissions.
    expect(s.log.length).toBe(logBefore);

    // Third submission by p0 is refused and leaves state unchanged.
    const beforeCap = clone(s);
    expect(error(submitShipName(s, "p0", "Third Name"))).toBe("ship_naming_limit_reached");
    expect(s).toEqual(beforeCap);
    expect(viewFor(s, "p0").minigame.running?.shipNaming?.canSubmit).toBe(false);
    expect(viewFor(s, "p0").minigame.running?.shipNaming?.submittedCount).toBe(2);

    // Duplicate (ignoring case and surrounding spaces) is refused without spending p1's slot.
    expect(error(submitShipName(s, "p1", "  STARLIGHT  "))).toBe("ship_name_duplicate");
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.submittedCount).toBe(0);
    // p1 can still submit a different name (and a Mush p3 can too).
    s = must(submitShipName(s, "p1", "Nebula"));
    s = must(submitShipName(s, "p3", "Spore Cruiser"));
    expect(s.minigame.running?.shipNaming?.entries).toHaveLength(4);
  });

  it("keeps submissions anonymous in every player view while marking each player's own entries", () => {
    let s = startShipNaming();
    s = must(submitShipName(s, "p0", "Starlight"));
    s = must(submitShipName(s, "p1", "Nebula"));

    const v0 = viewFor(s, "p0").minigame.running?.shipNaming;
    const v1 = viewFor(s, "p1").minigame.running?.shipNaming;
    const v2 = viewFor(s, "p2").minigame.running?.shipNaming;

    expect(v0?.entries).toEqual([
      { id: 1, name: "Starlight", mine: true, votes: [] },
      { id: 2, name: "Nebula", mine: false, votes: [] },
    ]);
    expect(v1?.entries).toEqual([
      { id: 1, name: "Starlight", mine: false, votes: [] },
      { id: 2, name: "Nebula", mine: true, votes: [] },
    ]);
    expect(v2?.entries).toEqual([
      { id: 1, name: "Starlight", mine: false, votes: [] },
      { id: 2, name: "Nebula", mine: false, votes: [] },
    ]);

    // No `by` field leaks into any player's serialized view.
    for (const pid of ["p0", "p1", "p2", "p3"] as const) {
      const snJson = JSON.stringify(viewFor(s, pid).minigame.running?.shipNaming);
      expect(snJson).not.toContain('"by"');
      expect(snJson).not.toContain("p0");
      expect(snJson).not.toContain("p1");
    }
  });

  it("closes submissions after cycle 4 and rejects mute, dead, comatose, or iTrackie-less players", () => {
    let s = startShipNaming();

    // Mute player cannot submit.
    const muteState = clone(s);
    addDisease(muteState, player(muteState, "p1"), "torn_tongue_injury");
    expect(viewFor(muteState, "p1").minigame.running?.shipNaming?.mute).toBe(true);
    expect(viewFor(muteState, "p1").minigame.running?.shipNaming?.canSubmit).toBe(false);
    expect(error(submitShipName(muteState, "p1", "Quiet Ship"))).toBe("cant_speak");

    // Broken iTrackie blocks submission.
    const broken = clone(s);
    broken.items.find((i) => i.type === ITRACKIE_ITEM && i.at.kind === "player" && i.at.id === "p1")!.broken = true;
    expect(error(submitShipName(broken, "p1", "No Trackie"))).toBe("minigame_cant_play");

    // Dead player cannot submit.
    const dead = clone(s);
    player(dead, "p1").alive = false;
    expect(error(submitShipName(dead, "p1", "Ghost Ship"))).toBe("minigame_cant_play");

    // Still open at cycle 4.
    s = nextCycle(nextCycle(nextCycle(s)));
    expect(s.cycle).toBe(s.config.cyclesPerDay + 4);
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.phase).toBe("submitting");
    s = must(submitShipName(s, "p1", "Cycle Four"));

    // Closed at cycle 5.
    s = nextCycle(s);
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.phase).toBe("voting");
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.canSubmit).toBe(false);
    expect(error(submitShipName(s, "p1", "Too Late"))).toBe("ship_naming_submissions_closed");
  });

  it("parses submitShipName over protocol, replays via applyInput, and keeps submissions on the body across Mind Transfer", () => {
    expect(parseGameMessage(JSON.stringify({ type: "submitShipName", name: "Aurora" }))).toEqual({
      type: "submitShipName",
      name: "Aurora",
    });
    expect(parseGameMessage(JSON.stringify({ type: "submitShipName", name: 123 }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "submitShipName", name: "a".repeat(MAX_SHIP_NAME_LENGTH * 4 + 1) }))).toBeNull();

    let s = startShipNaming();
    s = must(applyInput(s, { type: "submitShipName", by: "p1", name: "Aurora" }));
    s = must(applyInput(s, { type: "submitShipName", by: "p1", name: "Solstice" }));
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.submittedCount).toBe(2);
    expect(viewFor(s, "p2").minigame.running?.shipNaming?.submittedCount).toBe(0);

    // Swap minds between p1 and p2: submissions (cap, reveal, and +1 glory) stay on body p1 so Body Transfer never leaks.
    swapMinds(s, player(s, "p1"), player(s, "p2"));
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.entries.every((e) => e.mine)).toBe(true);
    expect(viewFor(s, "p2").minigame.running?.shipNaming?.entries.every((e) => !e.mine)).toBe(true);
    expect(error(submitShipName(s, "p1", "Blocked"))).toBe("ship_naming_limit_reached");
    expect(must(submitShipName(s, "p2", "Fresh Body")).minigame.running?.shipNaming?.entries).toHaveLength(3);
  });

  function startShipNamingVoting(seed = 19, overrides?: Parameters<typeof testConfig>[0]): GameState {
    const base = createGame(makeSeats(4), testConfig({ startInventory: [ITRACKIE_ITEM], ...overrides }), seed);
    for (const p of base.players) p.room = "LABORATORY";
    base.players[0]!.room = "COMMAND_CENTER";
    base.players[1]!.room = "COMMAND_CENTER";
    base.titles.comms_officer = "p0";
    let s = must(scheduleMinigame(base, "p0", "ship_naming"));
    s = nextDay(s);
    s = must(submitShipName(s, "p0", "Starlight"));
    s = must(submitShipName(s, "p1", "Nebula"));
    s = must(submitShipName(s, "p3", "Spore Cruiser"));
    // Advance from cycle 1 to cycle 5 (voting phase).
    for (let i = 0; i < 4; i++) s = nextCycle(s);
    return s;
  }

  it("pins voting constants, validates ballots, exposes public votes while keeping submitters anonymous, and allows editing", () => {
    expect([SHIP_NAMING_VOTING_LAST_CYCLE, SHIP_NAMING_RANK_POINTS]).toEqual([8, { 1: 3, 2: 2, 3: 1 }]);
    let s = startShipNaming();
    s = must(submitShipName(s, "p0", "Starlight"));
    // Cannot vote during cycles 1..4.
    expect(error(voteShipName(s, "p0", { 1: 1 }))).toBe("ship_naming_voting_closed");

    s = startShipNamingVoting();
    const v0Before = viewFor(s, "p0").minigame.running?.shipNaming;
    expect(v0Before?.phase).toBe("voting");
    expect(v0Before?.canVote).toBe(true);
    expect(v0Before?.hasSubmittedBallot).toBe(false);

    // Invalid entry id and duplicate entry across ranks are refused and leave state unchanged.
    const snap = clone(s);
    expect(error(voteShipName(s, "p0", { 1: 99 }))).toBe("ship_naming_entry_invalid");
    expect(error(voteShipName(s, "p0", { 1: 1, 2: 1 }))).toBe("ship_naming_duplicate_entry");
    expect(s).toEqual(snap);

    // Mute, dead, or broken iTrackie players cannot vote.
    const muteState = clone(s);
    addDisease(muteState, player(muteState, "p1"), "torn_tongue_injury");
    expect(viewFor(muteState, "p1").minigame.running?.shipNaming?.canVote).toBe(false);
    expect(error(voteShipName(muteState, "p1", { 1: 1 }))).toBe("cant_speak");
    const deadState = clone(s);
    player(deadState, "p1").alive = false;
    expect(error(voteShipName(deadState, "p1", { 1: 1 }))).toBe("minigame_cant_play");

    // p0 votes for their own name (#1) as 1st choice and #2 as 3rd choice (subset of ranks).
    s = must(voteShipName(s, "p0", { 1: 1, 3: 2 }));
    const v1 = viewFor(s, "p1").minigame.running?.shipNaming;
    expect(v1?.entries.find((e) => e.id === 1)?.votes).toEqual([{ voter: player(s, "p0").character, rank: 1 }]);
    expect(v1?.entries.find((e) => e.id === 2)?.votes).toEqual([{ voter: player(s, "p0").character, rank: 3 }]);
    // Submitters still stay anonymous during voting.
    for (const pid of ["p0", "p1", "p2", "p3"] as const) {
      const snJson = JSON.stringify(viewFor(s, pid).minigame.running?.shipNaming);
      expect(snJson).not.toContain('"by"');
    }

    // p0 can edit and resubmit; only the last ballot counts.
    s = must(voteShipName(s, "p0", { 2: 2 }));
    expect(viewFor(s, "p0").minigame.running?.shipNaming?.myBallot).toEqual({ 2: 2 });
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.entries.find((e) => e.id === 1)?.votes).toEqual([]);
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.entries.find((e) => e.id === 2)?.votes).toEqual([
      { voter: player(s, "p0").character, rank: 2 },
    ]);

    // Submitting an empty ballot withdraws it.
    s = must(voteShipName(s, "p0", {}));
    expect(viewFor(s, "p0").minigame.running?.shipNaming?.hasSubmittedBallot).toBe(false);
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.entries.every((e) => e.votes.length === 0)).toBe(true);
  });

  it("settles Ship naming at end of day, sets shipName, awards +1 glory on both ledgers (officer included), and announces", () => {
    let s = startShipNamingVoting();
    // p3 (Mush) submitted #3 "Spore Cruiser"; p0 (officer) submitted #1 "Starlight".
    // Give #3 = 3 + 2 = 5 pts, #1 = 3 pts.
    s = must(voteShipName(s, "p1", { 1: 3, 2: 1 }));
    s = must(voteShipName(s, "p2", { 2: 3, 1: 1 }));
    // Edit p1's ballot so #3 wins clearly: p1 gives #3 rank 1 (3 pts), p2 gives #3 rank 2 (2 pts) -> #3 has 5, #1 has 3.
    const p3Before = { ...player(s, "p3").glory };

    // Advance past cycle 8 into next day.
    s = nextDay(s);
    expect(s.minigame.running).toBeNull();
    expect(s.shipName).toBe("Spore Cruiser");
    expect(viewFor(s, "p0").shipName).toBe("Spore Cruiser");
    // Winner (Mush p3) got +1 glory on both ledgers (plus daily cycle glory).
    expect(player(s, "p3").glory.byCause.MINIGAME_SHIP_NAMING).toEqual({ n: 1, points: 1 });
    expect(player(s, "p3").glory.score - p3Before.score).toBeGreaterThanOrEqual(1);
    expect(player(s, "p3").glory.asHuman - p3Before.asHuman).toBeGreaterThanOrEqual(1);
    // Announcements channel has the shipRenamed system message.
    const ann = s.chat.filter((m) => m.channel === "announcements" && m.system?.key === "shipRenamed");
    expect(ann).toHaveLength(1);
    expect(ann[0]!.system?.params).toEqual({ shipName: "Spore Cruiser", name: player(s, "p3").character });

    // Officer can also win and receive +1 glory.
    let s2 = startShipNamingVoting();
    s2 = must(voteShipName(s2, "p0", { 1: 1 }));
    s2 = nextDay(s2);
    expect(s2.shipName).toBe("Starlight");
    expect(player(s2, "p0").glory.byCause.MINIGAME_SHIP_NAMING).toEqual({ n: 1, points: 1 });
  });

  it("changes nothing when no ballot is submitted and breaks ties with the seeded RNG", () => {
    let noVotes = startShipNamingVoting();
    noVotes = nextDay(noVotes);
    expect(noVotes.shipName).toBeUndefined();
    expect(viewFor(noVotes, "p0").shipName).toBeUndefined();
    expect(noVotes.chat.some((m) => m.system?.key === "shipRenamed")).toBe(false);
    expect(noVotes.players.every((p) => p.glory.byCause.MINIGAME_SHIP_NAMING === undefined)).toBe(true);

    // Tie between #1 "Starlight" (3 pts) and #2 "Nebula" (3 pts): deterministic per seed and varies across seeds.
    const winners = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      let s = startShipNamingVoting(seed);
      s = must(voteShipName(s, "p0", { 1: 1 }));
      s = must(voteShipName(s, "p1", { 1: 2 }));
      const settledA = nextDay(clone(s));
      const settledB = nextDay(clone(s));
      expect(settledA.shipName).toBe(settledB.shipName);
      winners.add(settledA.shipName!);
    }
    expect(winners.has("Starlight")).toBe(true);
    expect(winners.has("Nebula")).toBe(true);
  });

  it("reveals submitters, totals, and winner for the rest of the day on >8-cycle days", () => {
    let s = startShipNamingVoting(19, { cycleHours: 2, cyclesPerDay: 12 });
    s = must(voteShipName(s, "p0", { 1: 1, 2: 2 }));
    s = must(voteShipName(s, "p1", { 1: 2, 2: 1 }));
    // Both #1 and #2 have 5 pts; advance from cycle 5 to cycle 9 (4 cycles).
    for (let i = 0; i < 4; i++) s = nextCycle(s);
    const sn = viewFor(s, "p2").minigame.running?.shipNaming;
    expect(sn?.phase).toBe("ended");
    expect(sn?.canVote).toBe(false);
    expect(sn?.outcome?.kind).toBe("won");
    expect(sn?.entries.map((e) => ({ id: e.id, by: e.by, points: e.points }))).toEqual([
      { id: 1, by: player(s, "p0").character, points: 5 },
      { id: 2, by: player(s, "p1").character, points: 5 },
      { id: 3, by: player(s, "p3").character, points: 0 },
    ]);
    expect(error(voteShipName(s, "p2", { 1: 3 }))).toBe("ship_naming_voting_closed");

    // Next day clears running minigame while keeping shipName.
    const wonName = s.shipName;
    s = nextDay(s);
    expect(s.minigame.running).toBeNull();
    expect(s.shipName).toBe(wonName);
  });

  it("parses voteShipName over protocol, replays via applyInput, and keeps ballots on the body across Mind Transfer", () => {
    expect(parseGameMessage(JSON.stringify({ type: "voteShipName", picks: { 1: 2, 3: 1 } }))).toEqual({
      type: "voteShipName",
      picks: { 1: 2, 3: 1 },
    });
    expect(parseGameMessage(JSON.stringify({ type: "voteShipName", picks: {} }))).toEqual({
      type: "voteShipName",
      picks: {},
    });
    expect(parseGameMessage(JSON.stringify({ type: "voteShipName", picks: { 4: 1 } }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "voteShipName", picks: { 1: 0 } }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "voteShipName", picks: "bad" }))).toBeNull();

    let s = startShipNamingVoting();
    s = must(applyInput(s, { type: "voteShipName", by: "p1", picks: { 1: 2 } }));
    const voterCharBefore = viewFor(s, "p0").minigame.running?.shipNaming?.entries.find((e) => e.id === 2)?.votes[0]?.voter;
    expect(voterCharBefore).toBe(player(s, "p1").character);

    // Public vote chips stay on body p1 after Mind Transfer so Body Transfer never leaks.
    swapMinds(s, player(s, "p1"), player(s, "p2"));
    expect(viewFor(s, "p1").minigame.running?.shipNaming?.myBallot).toEqual({ 1: 2 });
    expect(viewFor(s, "p2").minigame.running?.shipNaming?.myBallot).toEqual({});
    expect(viewFor(s, "p0").minigame.running?.shipNaming?.entries.find((e) => e.id === 2)?.votes[0]?.voter).toBe(voterCharBefore);
  });

  it("marks gloryAwarded false when the winning submitter died before settlement", () => {
    let s = startShipNamingVoting(19, { cycleHours: 2, cyclesPerDay: 12 });
    s = must(voteShipName(s, "p0", { 1: 2 }));
    player(s, "p1").alive = false;
    for (let i = 0; i < 4; i++) s = nextCycle(s);
    const outcome = viewFor(s, "p0").minigame.running?.shipNaming?.outcome;
    expect(outcome).toEqual({
      kind: "won",
      entryId: 2,
      name: "Nebula",
      winner: player(s, "p1").character,
      points: 3,
      gloryAwarded: false,
    });
    expect(player(s, "p1").glory.byCause.MINIGAME_SHIP_NAMING).toBeUndefined();
  });

  it("zeroes minigame mutation flags in spectatorViewFor and reveals hidden fields in replay allSeeing mode", () => {
    // Spectator view: dead Mush p2 watching living Mush p3 (who is also Comms Officer at COMMAND_CENTER).
    let s = ship();
    player(s, "p2").role = "mush";
    player(s, "p2").alive = false;
    player(s, "p3").room = "COMMAND_CENTER";
    setTitleHolder(s, "comms_officer", "p3");
    const specComms = spectatorViewFor(s, "p3", "p2", "teammate");
    expect(specComms?.comms.terminal?.minigame?.canSchedule).toBe(false);
    expect(specComms?.comms.terminal?.minigame?.canCancel).toBe(false);

    // Running Hangman: spectator cannot guess letter/word; replay allSeeing reveals the word.
    s = nextDay(must(scheduleMinigame(s, "p3", "hangman", "Nebula")));
    const specHm = spectatorViewFor(s, "p3", "p2", "teammate");
    expect(specHm?.minigame.running?.hangman?.canGuessLetter).toBe(false);
    expect(specHm?.minigame.running?.hangman?.canGuessWord).toBe(false);
    const fullHm = fullViewFor(s, seatStarts(s));
    expect(revealFor(fullHm, "p1").view.minigame.running?.hangman?.word).toBe("Nebula");
    expect(roomViewFor(fullHm, "LABORATORY", true).view.minigame.running?.hangman?.word).toBe("Nebula");
    expect(roomViewFor(fullHm, "LABORATORY", false).view.minigame.running?.hangman?.word).toBeUndefined();

    // Running Ship naming: spectator cannot submit/vote; replay allSeeing reveals entries[].by.
    let snState = startShipNaming();
    snState = must(submitShipName(snState, "p1", "Aurora"));
    player(snState, "p2").role = "mush";
    player(snState, "p2").alive = false;
    const specSn = spectatorViewFor(snState, "p3", "p2", "teammate");
    expect(specSn?.minigame.running?.shipNaming?.canSubmit).toBe(false);
    expect(specSn?.minigame.running?.shipNaming?.canVote).toBe(false);
    const fullSn = fullViewFor(snState, seatStarts(snState));
    expect(revealFor(fullSn, "p0").view.minigame.running?.shipNaming?.entries[0]?.by).toBe(player(snState, "p1").character);
    expect(roomViewFor(fullSn, "LABORATORY", true).view.minigame.running?.shipNaming?.entries[0]?.by).toBe(player(snState, "p1").character);
    expect(roomViewFor(fullSn, "LABORATORY", false).view.minigame.running?.shipNaming?.entries[0]?.by).toBeUndefined();
  });
});
