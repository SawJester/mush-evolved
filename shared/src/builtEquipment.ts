// Equipment a completed research or NERON project builds aboard, by the completion that builds it. The one list both the
// rules (which spawn it: `completeResearch` in actions/research.ts, `onProjectCompleted` in projectEffects.ts) and the
// client (which draws it in rooms you aren't in, `presumedEquipment`) read, so a new one is added in one place.

import { DRUG_DISPENSER_EQUIPMENT, DYNARCADE_EQUIPMENT, JUKEBOX_EQUIPMENT, MYCOSCAN_EQUIPMENT, NEROX_EQUIPMENT, SUPER_CALC_EQUIPMENT } from "./equipment.ts";
import { PROJECT_COMPLETE, type ProjectId } from "./projects.ts";
import { RESEARCH_COMPLETE, type ResearchId } from "./research.ts";
import type { EquipmentView } from "./types/view.ts";
import type { GameState, RoomId } from "./types.ts";

type Built = { type: string; room: (state: Readonly<GameState>, lab: RoomId) => RoomId } & ({ research: ResearchId } | { project: ProjectId });

const BUILT_BY_COMPLETION: readonly Built[] = [
  // Owner, 2026-11-01 (eMushpedia): a MycoScan in the lab where the research completed (check_spores.ts).
  { research: "MYCOSCAN", type: MYCOSCAN_EQUIPMENT, room: (_, lab) => lab },
  // Owner, 2026-11-10: the Drug Dispenser in the Medlab.
  { research: "DRUG_DISPENSER", type: DRUG_DISPENSER_EQUIPMENT, room: () => "SICK_BAY" },
  // Owner, 2026-11-02 (eMushpedia "Super Calculateur", Data/research.json): the Super Calculator in the Nexus.
  { research: "SUPER_CALC", type: SUPER_CALC_EQUIPMENT, room: () => "NEXUS_ROOM" },
  // Owner, 2026-11-22: the jukebox in the refectory (no kit to build).
  { project: "BEAT_BOX", type: JUKEBOX_EQUIPMENT, room: (s) => s.config.project.jukebox.room },
  // Owner, 2026-11-14: the Dynarcade in Alpha Bay 2.
  { project: "CALL_OF_DIRTY", type: DYNARCADE_EQUIPMENT, room: (s) => s.config.project.dynarcade.room },
  // Owner, 2026-11-29 (inspired by Mush: Respored): the Nerox machine in Rear Alpha Storage.
  { project: "NEROX", type: NEROX_EQUIPMENT, room: (s) => s.config.project.nerox.room },
];

/** Puts what completing `completion` builds aboard, once (a second completion adds nothing). Mutates `state`. */
function build(state: GameState, b: Built, lab: RoomId): void {
  const room = b.room(state, lab);
  const id = `${room}:${b.type}`;
  const list = (state.equipment[room] ??= []);
  if (!list.some((e) => e.id === id)) list.push({ id, type: b.type });
}

/** Builds the equipment `research` puts aboard, if any; `lab` is the room it completed in. */
export function buildForResearch(state: GameState, research: ResearchId, lab: RoomId): void {
  for (const b of BUILT_BY_COMPLETION) if ("research" in b && b.research === research) build(state, b, lab);
}

/** Builds the equipment `project` puts aboard, if any. */
export function buildForProject(state: GameState, project: ProjectId): void {
  for (const b of BUILT_BY_COMPLETION) if ("project" in b && b.project === project) build(state, b, "");
}

type Progress = Readonly<Record<string, number>> | undefined;

/**
 * The equipment completed researches and projects have built, as a client may presume it to be in rooms it can't see
 * (owner, 2026-12-20). Completion is public, so this leaks nothing; whether a machine has since been dismantled is
 * known only in its room, where the room's own equipment list decides. Ids are `presumed:<type>`; placement on the
 * map goes by type (`placedEquipment`), not room.
 */
export function presumedEquipment(research: Progress, projects: Progress): EquipmentView[] {
  return BUILT_BY_COMPLETION.filter((b) =>
    "research" in b ? (research?.[b.research] ?? 0) >= RESEARCH_COMPLETE : (projects?.[b.project] ?? 0) >= PROJECT_COMPLETE,
  ).map((b) => ({ id: `presumed:${b.type}`, type: b.type }));
}
