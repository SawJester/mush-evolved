// Who can see a status or an item mark (#603). The client draws these as pills on the status popovers, so each one
// must say exactly what `viewFor` does: `visibility.test.ts` checks every entry against real views.

import type { SkillId } from "./skills.ts";

/** A group that sees something about other players or items without a skill: so far only the Mush. */
export type ConfidentialGroup = "mush";

export type VisibilityTag =
  /** Anyone who can see the player or item (anyone in the room; the whole ship for the ship-wide ones). */
  | { kind: "public" }
  /** Some other players, named by group. */
  | { kind: "confidential"; group: ConfidentialGroup }
  /** Only players with a skill (`skill` names it; the view may let a related skill in too, as Skilful for Botanist). */
  | { kind: "expertise"; skill: SkillId }
  /** Only you. */
  | { kind: "private" };

/** Usually one tag; more when several groups see it (shielding: Technicians and Mush). */
export type Visibility = readonly VisibilityTag[];

export const PUBLIC: Visibility = [{ kind: "public" }];
export const PRIVATE: Visibility = [{ kind: "private" }];
export const MUSH_ONLY: Visibility = [{ kind: "confidential", group: "mush" }];

/** The marks on an item, equipment or player that aren't statuses, as `ItemAttrIcons`, `PlantStates` and `StatusIcons` draw them. */
export const MARK_VISIBILITY = {
  // A Mush sees a contaminated human's level (`contaminationSeenBy`).
  contamination: MUSH_ONLY,
  // Your own satiety, drawn as the belly status.
  satiety: PRIVATE,
  owner: PUBLIC,
  broken: PUBLIC,
  installed: PUBLIC,
  heavy: PUBLIC,
  critical: PUBLIC,
  customized: PUBLIC,
  rebelBlaster: PUBLIC,
  charges: PUBLIC,
  // The tabulator's THE List size (`shownListSize`), blind to who is Mush.
  listSize: PUBLIC,
  young: PUBLIC,
  thirsty: PUBLIC,
  dried: PUBLIC,
  noOxygen: PUBLIC,
  // `plantView`: the Botanist role (Skilful included, `isBotanistRole`).
  sick: [{ kind: "expertise", skill: "botanic" }],
  // `seesSpoil`: living Chefs.
  spoil: [{ kind: "expertise", skill: "cook" }],
  // Spores on food, an infected Schrödinger, green jelly: living Mush.
  spores: MUSH_ONLY,
  mush: MUSH_ONLY,
  jelly: MUSH_ONLY,
  // `seesShield`: living Technicians and Mush.
  shield: [{ kind: "expertise", skill: "engineer" }, { kind: "confidential", group: "mush" }],
  // A TV you watched, an item you hid.
  seen: PRIVATE,
  hidden: PRIVATE,
} as const satisfies Record<string, Visibility>;

export type MarkId = keyof typeof MARK_VISIBILITY;
