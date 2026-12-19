// How a game ended, as one line: the post-game page's title (EndScreen.tsx), the finished games list (games/GamesPage.tsx)
// and the replay's summary (replay/Transport.tsx). Its own module so those pages don't load the post-game page.

import type { Ending, Winner } from "@mush2/shared";

/** The locale key of the sentence for how a game ended. */
export function verdictKey(ending: Ending, winner: Winner | null) {
  if (ending === "retired") return "gameOver.retired";
  if (ending === "humans_dead") return "gameOver.humansDead";
  if (ending === "ship_destroyed") return "gameOver.shipDestroyed";
  if (ending === "eden") return "gameOver.eden"; // always a human win (owner, 2026-11-22)
  return winner === "mush" ? "gameOver.solMush" : "gameOver.solHumans";
}
