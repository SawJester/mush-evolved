// End-of-game glory (#546; owner, 2026-11-28 and 2026-12-04; rules-design.md "Glory"): the rows paid once, by
// `endGame` (victory.ts), while the game is still playing, so `grantGlory` reaches the living and the sealed gains are
// revealed after them. The ending's numbers are in `config.glory`; who gets what is decided here.

import { CHARACTERS } from "./characters.ts";
import { type GloryTeam, grantGlory, grantGloryToMind } from "./glory.ts";
import { CAT_ITEM, isAlienFruitType } from "./itemIds.ts";
import { offShip } from "./patrol.ts";
import { RESEARCH_COMPLETE, RESEARCH_GLORY, type ResearchId } from "./research.ts";
import { hasSkill } from "./skills.ts";
import type { Ending, GameState, GloryCause, ItemState, PlayerState, RoomId, Winner } from "./types.ts";

/** The Eden rows paid by skill (owner, 2026-12-04: Medics too, as eMush). */
const EDEN_SKILLS: readonly { cause: GloryCause; skills: readonly string[] }[] = [
  { cause: "EDEN_ENGINEERS", skills: ["engineer"] },
  { cause: "EDEN_BIOLOGISTS", skills: ["biologist", "first_aid", "medic"] },
];

/** Grants the glory for ending the game as `ending`. Mutates a state the caller already cloned. */
export function endingGlory(state: GameState, winner: Winner, ending: Ending): void {
  switch (ending) {
    case "sol":
      solGlory(state);
      researchAgain(state);
      break;
    case "eden":
      edenGlory(state);
      researchAgain(state);
      break;
    case "humans_dead":
    case "ship_destroyed":
      if (winner === "mush") grantGlory(state, "MUSH_VICTORY", "mush");
      break;
  }
}

/** Living players who are played (not unclaimed bodies): the crew the ending counts. */
const crew = (state: Readonly<GameState>): PlayerState[] => state.players.filter((p) => p.alive && p.unclaimed !== true);

/** Grants `cause` to `target` `times` times (a row paid per something counted). */
function grantTimes(state: GameState, cause: GloryCause, target: GloryTeam, times: number): void {
  for (let i = 0; i < times; i++) grantGlory(state, cause, target);
}

function solGlory(state: GameState): void {
  const mush = crew(state).filter((p) => p.role === "mush").length;
  grantGlory(state, "RETURN_TO_SOL", "humans");
  grantTimes(state, "SOL_MUSH_INTRUDER", "humans", mush);
  grantGlory(state, "SOL_MUSH_INVASION", "mush");
}

/** Every completed research pays its glory category again to the living humans, on reaching Sol or Eden. */
function researchAgain(state: GameState): void {
  for (const [research, percent] of Object.entries(state.research) as [ResearchId, number][]) {
    const cause = RESEARCH_GLORY[research];
    if (cause && percent >= RESEARCH_COMPLETE) grantGlory(state, cause, "humans");
  }
}

function edenGlory(state: GameState): void {
  const living = crew(state);
  grantGlory(state, "EDEN_AT_LEAST", "humans");
  grantTimes(state, "EDEN_ONE_MAN", "humans", living.length);
  // Both sexes among the living crew; a neutral character counts as neither.
  const genders = new Set(living.map((p) => CHARACTERS.find((c) => c.id === p.character)?.gender));
  if (genders.has("male") && genders.has("female")) grantGlory(state, "EDEN_SEXY", "humans");
  // Schrödinger: an infected cat aboard outweighs a healthy one; none aboard costs the crew too.
  const cats = state.items.filter((i) => i.type === CAT_ITEM && onShip(itemRoom(state, i)));
  grantGlory(state, cats.length === 0 ? "EDEN_NO_CAT" : cats.some((c) => c.mush === true) ? "EDEN_MUSH_CAT" : "EDEN_CAT", "humans");
  const sick = living.filter((p) => p.diseaseTrackers.some((t) => !t.complete && state.config.diseases.allDiseases.includes(t.name)));
  grantTimes(state, "EDEN_MICROBES", "humans", sick.length);
  // Distinct alien species (base or hybrid) growing in a hydropot aboard.
  const species = new Set(
    state.items.filter((i) => i.plant !== undefined && isAlienFruitType(i.plant.species) && onShip(itemRoom(state, i))).map((i) => i.plant!.species),
  );
  grantTimes(state, "EDEN_ALIEN_PLANT", "humans", species.size);
  for (let i = 0; i < species.size; i++) grantGlory(state, "EDEN_ALIEN_PLANT_PLUS", "all");
  for (const { cause, skills } of EDEN_SKILLS) {
    for (const p of living) if (skills.some((s) => hasSkill(p, s))) grantGlory(state, cause, p.id);
  }
  const pregnant = living.filter((p) => p.statuses.includes("pregnant"));
  grantTimes(state, "PREGNANT_IN_EDEN", "humans", pregnant.length);
  for (const p of pregnant) grantGlory(state, "EDEN_PREGNANT", p.id);
  grantGloryToMind(state, "EDEN_COMPUTED", state.eden.computedBy);
  grantGlory(state, "EDEN_MUSH_INTRUDER", "mush");
}

/** Aboard the Daedalus: not in a craft or lost on a planet. */
const onShip = (room: RoomId | null): boolean => room !== null && !offShip(room);

/** `itemRoom` (npcs.ts) inlined: importing npcs.ts here would pull the actions into an import cycle through victory.ts. */
function itemRoom(state: Readonly<GameState>, item: Readonly<ItemState>): RoomId | null {
  if (item.at.kind === "room") return item.at.id;
  const id = item.at.id;
  return state.players.find((p) => p.id === id)?.room ?? null;
}
