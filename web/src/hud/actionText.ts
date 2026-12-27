// An action as a short phrase for the action queue and screen readers: "Take Wrench, 1 AP". The subject is
// found in the view you already hold; the cost is shown only when the view still offers the same action
// (queued actions carry none).

import type { Action, ActionOption, PlayerView } from "@mush2/shared";
import type { TFunction } from "i18next";
import type { useNames } from "../i18n/names.ts";

type Names = ReturnType<typeof useNames>;

export function describeAction(view: PlayerView, names: Names, apUnit: string, action: Action): string {
  const a = action as Record<string, unknown>;
  const subject =
    typeof a.item === "string"
      ? [...view.inventory, ...view.roomItems].find((i) => i.id === a.item)
      : undefined;
  const equipment = typeof a.equipment === "string" ? view.roomEquipment.find((e) => e.id === a.equipment) : undefined;
  const personId = typeof a.target === "string" ? a.target : typeof a.subordinate === "string" ? a.subordinate : typeof a.subject === "string" ? a.subject : undefined;
  const person = personId ? [view.you, ...view.players].find((p) => p.id === personId) : undefined;
  const what = subject
    ? names.itemOf(subject)
    : equipment
      ? names.equipmentOf(equipment)
      : person
        ? names.character(person.character)
        : typeof a.to === "string"
          ? names.room(a.to as never)
          : undefined;
  const cost = view.actions.find((o) => JSON.stringify(o.action) === JSON.stringify(action))?.cost;
  const text = what ? `${names.action(action.type)} ${what}` : names.action(action.type);
  return cost && cost.ap > 0 ? `${text}, ${cost.ap} ${apUnit}` : text;
}

type ActionLack = ActionOption["lacks"][number];
type SpecialLack = "ap" | "mp" | "cooldown" | "preselection" | "reactor" | "capacity" | "debris";
type StaticLack = Exclude<ActionLack, SpecialLack>;

const STATIC_LACK_KEYS = {
  pasiphae: "lacksPasiphae",
  arack: "lacksArack",
  explored: "lacksExplored",
  icarusLost: "lacksIcarusLost",
  vertigo: "lacksVertigo",
  crewLock: "lacksCrewLock",
  traveling: "lacksTraveling",
  spacesuit: "lacksSpacesuit",
  mushNotSelected: "lacksMushNotSelected",
  listPrinted: "lacksListPrinted",
  broken: "lacksBroken",
  antisocial: "lacksAntisocial",
  notBonded: "lacksNotBonded",
  sharedToday: "lacksSharedToday",
  notAlone: "lacksNotAlone",
  germaphobe: "lacksGermaphobe",
  immune: "lacksImmune",
  fullBelly: "lacksFullBelly",
  drugTaken: "lacksDrugTaken",
  notYourSong: "lacksNotYourSong",
  listenedToday: "lacksListenedToday",
  fragments: "lacksFragments",
  travelUnderway: "lacksTravelUnderway",
  notInPlanRoom: "lacksNotInPlanRoom",
  notInNexus: "lacksNotInNexus",
  sporesFull: "lacksSporesFull",
  ringTapped: "lacksRingTapped",
  noOutputTube: "lacksNoOutputTube",
  ceasefire: "lacksCeasefire",
  clean: "lacksClean",
  space: "lacksSpace",
  cameraBroken: "lacksCameraBroken",
  noOtherCamera: "lacksNoOtherCamera",
} as const satisfies Record<StaticLack, string>;

const CAPACITY_KEYS = {
  issue_mission: "missionIssuedToday",
  set_bios: "cpuPriorityChangedToday",
  query_pheromodem: "pheromodemUsedToday",
  tell_joke: "usedToday",
} as const satisfies Partial<Record<Action["type"], string>>;

/** Human-readable reason why an action button is currently disabled. */
export function disabledReason(t: TFunction, view: PlayerView, blocked: ActionOption, offline: boolean): string {
  if (offline) return t(($) => $.actions.offline);
  const { cost, lacks, action } = blocked;
  const primary = lacks[0];
  switch (primary) {
    case undefined:
    case "ap":
    case "mp":
      if (lacks.length > 1) {
        return t(($) => $.actions.lacksBoth, { needAp: cost.ap, needMp: cost.mp, haveAp: view.you.ap, haveMp: view.you.mp });
      }
      return primary === "mp"
        ? t(($) => $.actions.lacksMp, { need: cost.mp, have: view.you.mp })
        : t(($) => $.actions.lacksAp, { need: cost.ap, have: view.you.ap });
    case "cooldown":
      return t(($) => $.actions.onCooldown, { count: blocked.cooldown ?? 1 });
    case "preselection":
      return t(($) => (action.type === "take_oxygen" ? $.actions.lacksPreselectionOxygen : $.actions.lacksPreselection));
    case "reactor":
      return t(($) => (action.type === "travel" ? $.actions.lacksReactorTravel : $.actions.lacksReactorTurn));
    case "capacity": {
      const key = CAPACITY_KEYS[action.type as keyof typeof CAPACITY_KEYS] ?? "atCapacity";
      return t(($) => $.actions[key]);
    }
    case "debris":
      return t(($) => $.patrol.noDebris);
    default:
      return t(($) => $.actions[STATIC_LACK_KEYS[primary]]);
  }
}
