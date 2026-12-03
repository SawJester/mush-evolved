import { describe, expect, it } from "vitest";
import { POST_IT_BLOCK_ITEM, POST_IT_ITEM } from "../src/itemIds.ts";
import { MAX_POST_IT_LENGTH } from "../src/actions/write_post_it.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, ItemState } from "../src/types.ts";
import { clone, costOf, makeSeats, must, offered, player, testConfig } from "./support.ts";

// The block of post-it notes (owner, 2026-12-02): free and unlimited, held or on the floor; the post-it goes into your
// hands (the floor if full), the room sees that one was written, and the text travels on the item like a document's.
const config = testConfig({ mushCount: 0 });
const SECRET = "The code is 4-8-15";

/** p0, p1 in the refectory with a block of post-it notes on the floor; p2 in the laboratory. */
function ship(): { s: GameState; block: ItemState } {
  const s = createGame(makeSeats(3), config, 5);
  for (const p of s.players) p.room = p.id === "p2" ? "LABORATORY" : "REFECTORY";
  const block: ItemState = { id: "block", type: POST_IT_BLOCK_ITEM, at: { kind: "room", id: "REFECTORY" } };
  s.items.push(block);
  return { s, block };
}

const write = (text = SECRET): Action => ({ type: "write_post_it", item: "block", text });
const postIts = (s: GameState) => s.items.filter((i) => i.type === POST_IT_ITEM);

describe("block of post-it notes", () => {
  it("is offered for free on a block on the floor or in hand, with an empty text for the client to fill", () => {
    const { s, block } = ship();
    expect(offered(s, "p0")).toContainEqual({ type: "write_post_it", item: "block", text: "" });
    expect(costOf(s, "p0", { type: "write_post_it" })).toEqual({ ap: 0, mp: 0 });
    expect(offered(s, "p2").some((a) => a.type === "write_post_it")).toBe(false);
    block.at = { kind: "player", id: "p2" };
    expect(offered(s, "p2").some((a) => a.type === "write_post_it")).toBe(true);
  });

  it("puts a post-it carrying the text into the writer's hands, with a public line that leaves the text out", () => {
    const { s } = ship();
    const ap = player(s, "p0").ap;
    const next = must(applyAction(s, "p0", write()));
    const [note, ...rest] = postIts(next);
    expect(rest).toEqual([]);
    expect(note).toMatchObject({ at: { kind: "player", id: "p0" }, document: { kind: "post_it", text: SECRET } });
    expect(player(next, "p0").ap).toBe(ap);
    expect(next.log.at(-1)).toMatchObject({ key: "wrotePostIt", params: { name: player(s, "p0").character }, room: "REFECTORY", visibleTo: "all" });
    expect(JSON.stringify(next.log.at(-1))).not.toContain(SECRET);
  });

  it("never runs out, and drops the post-it on the floor when hands are full", () => {
    const { s } = ship();
    let next = s;
    for (let n = 0; n < 6; n++) next = must(applyAction(next, "p0", write(`note ${n}`)));
    const notes = postIts(next);
    expect(notes).toHaveLength(6);
    expect(notes.some((i) => i.at.kind === "room" && i.at.id === "REFECTORY")).toBe(true);
    expect(offered(next, "p0").some((a) => a.type === "write_post_it")).toBe(true);
  });

  it("writes a blank post-it", () => {
    const { s } = ship();
    const next = must(applyAction(s, "p0", write("")));
    expect(postIts(next)[0]).toMatchObject({ document: { kind: "post_it", text: "" } });
  });

  it("refuses an unreachable block or a too-long text, leaving the state alone", () => {
    const { s } = ship();
    const before = clone(s);
    expect(applyAction(s, "p2", write()).ok).toBe(false);
    expect(applyAction(s, "p0", write("x".repeat(MAX_POST_IT_LENGTH + 1))).ok).toBe(false);
    expect(applyAction(s, "p0", { type: "write_post_it", item: "nope", text: SECRET }).ok).toBe(false);
    expect(s).toEqual(before);
  });

  it("shows the text to whoever can see the post-it, and to nobody elsewhere", () => {
    const { s } = ship();
    const next = must(applyAction(s, "p0", write()));
    expect(JSON.stringify(viewFor(next, "p0"))).toContain(SECRET);
    // p1 doesn't see what is in p0's hands, nor p2 anything in another room.
    expect(JSON.stringify(viewFor(next, "p1"))).not.toContain(SECRET);
    expect(JSON.stringify(viewFor(next, "p2"))).not.toContain(SECRET);
    postIts(next)[0]!.at = { kind: "room", id: "REFECTORY" };
    expect(JSON.stringify(viewFor(next, "p1"))).toContain(SECRET);
    expect(JSON.stringify(viewFor(next, "p2"))).not.toContain(SECRET);
  });

  it("can be torn up for free", () => {
    const { s } = ship();
    const next = must(applyAction(s, "p0", write()));
    const note = postIts(next)[0]!;
    expect(offered(next, "p0")).toContainEqual({ type: "tear", item: note.id });
    const torn = must(applyAction(next, "p0", { type: "tear", item: note.id }));
    expect(postIts(torn)).toEqual([]);
    expect(torn.log.at(-1)).toMatchObject({ key: "documentTorn" });
  });
});
