// What a report of a joke or a post-it may name (#978), and what the rules keep about who wrote them.
import { describe, expect, it } from "vitest";
import { takeChatOutbox } from "../src/chat.ts";
import { CAMERA_EQUIPMENT, cameraEquipmentId } from "../src/equipment.ts";
import { fullViewFor } from "../src/fullView.ts";
import { POST_IT_BLOCK_ITEM, POST_IT_ITEM } from "../src/itemIds.ts";
import { endGame } from "../src/victory.ts";
import { readableText } from "../src/readableText.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, pickSkill, player, testConfig } from "./support.ts";

const config = noCharacterModifiers(testConfig({ mushCount: 0 }));
const JOKE = "Why did the Mush cross the airlock?";
const NOTE = "The code is 4-8-15";

/** p0, an Optimist, and p1, p2 in the refectory with a block of post-its; p3 in the laboratory. */
function ship(): GameState {
  const s = pickSkill(createGame(makeSeats(4), config, 5), "p0", "optimistic");
  for (const p of s.players) {
    p.room = p.id === "p3" ? "LABORATORY" : "REFECTORY";
    p.ap = 8;
  }
  s.items.push({ id: "block", type: POST_IT_BLOCK_ITEM, at: { kind: "room", id: "REFECTORY" } });
  takeChatOutbox(s);
  return s;
}

const heardSeq = (s: GameState, id: PlayerId) => viewFor(s, id).log.find((l) => l.key === "heardJoke")!.seq;
const readJoke = (s: GameState, by: PlayerId, body: PlayerId, seq: number) => readableText(s, player(s, by), { targetKind: "joke", body, seq });
const readNote = (s: GameState, by: PlayerId) => {
  const item = s.items.find((i) => i.type === POST_IT_ITEM)!.id;
  return readableText(s, player(s, by), { targetKind: "post_it", item });
};

describe("a joke", () => {
  const told = mustApply(ship(), "p0", { type: "tell_joke", target: "p1", text: JOKE });
  const retold = mustApply(told, "p1", { type: "retell_joke", target: "p2", joke: told.jokes[0]!.id });

  it("keeps its first teller, and the same joke for each line that told it", () => {
    const lines = retold.log.filter((l) => l.key === "heardJoke").map((l) => l.id);
    const joke = told.jokes[0]!.id;
    expect(lines).toHaveLength(2);
    expect(retold.chatOutbox.texts).toEqual([
      { kind: "joke", id: joke, writer: "p0", cycle: told.cycle },
      { kind: "heard", line: lines[0], joke },
      { kind: "heard", line: lines[1], joke },
    ]);
  });

  it("is read only by whoever was told it, through their own body", () => {
    const seq = heardSeq(retold, "p2");
    expect(readJoke(retold, "p2", "p2", seq)).toMatchObject({ kind: "joke", text: JOKE });
    expect(readJoke(retold, "p3", "p3", seq)).toBeNull();
    expect(readJoke(retold, "p3", "p2", seq)).toBeNull();
    expect(readJoke(retold, "p2", "p2", seq + 1)).toBeNull();
  });
});

describe("a post-it", () => {
  const write = (text: string) => mustApply(ship(), "p0", { type: "write_post_it", item: "block", text });

  it("keeps its writer", () => {
    const s = write(NOTE);
    const id = s.items.find((i) => i.type === POST_IT_ITEM)!.id;
    expect(s.chatOutbox.texts).toEqual([{ kind: "post_it", id, writer: "p0", cycle: s.cycle }]);
  });

  it("is read only by whoever can see it now", () => {
    const s = write(NOTE);
    expect(readNote(s, "p0")).toMatchObject({ kind: "post_it", text: NOTE });
    expect(readNote(s, "p1")).toBeNull(); // in p0's hands
    s.items.find((i) => i.type === POST_IT_ITEM)!.at = { kind: "room", id: "REFECTORY" };
    expect(readNote(s, "p1")).toMatchObject({ text: NOTE });
    expect(readNote(s, "p3")).toBeNull();
    // A Watchman watching the room through a camera can read and report it too.
    for (const room of ["LABORATORY", "REFECTORY"] as const) (s.equipment[room] ??= []).push({ id: cameraEquipmentId(room), type: CAMERA_EQUIPMENT });
    const p3 = player(s, "p3");
    p3.skills = ["watchman"];
    p3.watching = { from: "LABORATORY", room: "REFECTORY", seen: 0 };
    expect(readNote(s, "p3")).toMatchObject({ kind: "post_it", text: NOTE });
  });

  it("can't be reported blank, as another item, or once the game has ended", () => {
    expect(readNote(write(""), "p0")).toBeNull();
    const s = write(NOTE);
    expect(readableText(s, player(s, "p0"), { targetKind: "post_it", item: "block" })).toBeNull();
    endGame(s, "humans", "sol");
    expect(readNote(s, "p0")).toBeNull();
  });
});

it("never puts who wrote them in the replay's full view", () => {
  const s = mustApply(ship(), "p0", { type: "write_post_it", item: "block", text: NOTE });
  expect("chatOutbox" in fullViewFor(s, null)).toBe(false);
});
