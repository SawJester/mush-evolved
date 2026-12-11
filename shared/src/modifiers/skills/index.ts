import type { Modifier } from "../../modifiers.ts";
import { antic_perfume } from "./antic_perfume.ts";
import { astrophysician } from "./astrophysician.ts";
import { bodyguard } from "./bodyguard.ts";
import { botanic } from "./botanic.ts";
import { caffeinomaniac } from "./caffeinomaniac.ts";
import { computer } from "./computer.ts";
import { cook } from "./cook.ts";
import { creative } from "./creative.ts";
import { designer } from "./designer.ts";
import { devoted } from "./devoted.ts";
import { engineer } from "./engineer.ts";
import { escape } from "./escape.ts";
import { cold_blood } from "./cold_blood.ts";
import { expert } from "./expert.ts";
import { first_aid } from "./first_aid.ts";
import { frugivore } from "./frugivore.ts";
import { green_thumb } from "./green_thumb.ts";
import { gunman } from "./gunman.ts";
import { gunner } from "./gunner.ts";
import { hauler } from "./hauler.ts";
import { infantryman } from "./infantryman.ts";
import { lethargy } from "./lethargy.ts";
import { logistics } from "./logistics.ts";
import { maintenance_agent } from "./maintenance_agent.ts";
import { medic } from "./medic.ts";
import { mycologist } from "./mycologist.ts";
import { observant } from "./observant.ts";
import { panic } from "./panic.ts";
import { paranoid } from "./paranoid.ts";
import { persistent } from "./persistent.ts";
import { physicist } from "./physicist.ts";
import { pilot } from "./pilot.ts";
import { polymath } from "./polymath.ts";
import { rebel } from "./rebel.ts";
import { robotics } from "./robotics.ts";
import { sapper } from "./sapper.ts";
import { space_tactics } from "./space_tactics.ts";
import { sprint } from "./sprint.ts";
import { sturdy } from "./sturdy.ts";
import { tough } from "./tough.ts";
import { unconcerned } from "./unconcerned.ts";
import { wrestler } from "./wrestler.ts";

/**
 * Skill modifiers: one file per skill in this folder (helpers like `careSkill.ts` too), registered here under the
 * skill's id and spread into `MODIFIERS` (modifiers.ts). A skill's id goes in the player's `skills`, not `modifiers`.
 * When a skill gains rules, update its entry in SKILL_STATUS (skills.ts).
 */
export const SKILL_MODIFIERS: Record<string, Modifier> = {
  antic_perfume,
  astrophysician,
  bodyguard,
  botanic,
  caffeinomaniac,
  computer,
  cook,
  creative,
  designer,
  devoted,
  engineer,
  escape,
  cold_blood,
  expert,
  first_aid,
  frugivore,
  green_thumb,
  gunman,
  gunner,
  hauler,
  infantryman,
  lethargy,
  logistics,
  maintenance_agent,
  medic,
  mycologist,
  observant,
  panic,
  paranoid,
  persistent,
  physicist,
  pilot,
  polymath,
  rebel,
  robotics,
  sapper,
  space_tactics,
  sprint,
  sturdy,
  tough,
  unconcerned,
  wrestler,
};
