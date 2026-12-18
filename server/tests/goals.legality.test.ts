// GoalBot's long legality run, in a file of its own so it runs beside goals.test.ts instead of after it.
import type { CharacterId } from "@mush2/shared";
import { describe, it } from "vitest";
import { GoalBot } from "../src/bots.ts";
import { edit, play, setup } from "./goalsHarness.ts";

describe("GoalBot", () => {
  it("only ever returns legal actions, for every character, over many cycles", async () => {
    for (let seed = 1; seed <= 2; seed++) {
      let { game, id } = setup(seed);
      for (const character of ["jinsu", "frieda", "ian", "raluca"] as CharacterId[]) {
        game = edit(game, id, (p) => (p.character = character));
        await play(game, id, new GoalBot(seed), 150);
      }
    }
    // Two seeds: four took about 6s alone and 13s under the full suite. Still past the 5s default under load.
  }, 60_000);
});
