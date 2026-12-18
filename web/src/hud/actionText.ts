// An action as a short phrase for the action queue and screen readers: "Take Wrench, 1 AP". The subject is
// found in the view you already hold; the cost is shown only when the view still offers the same action
// (queued actions carry none).

import type { Action, ActionOption, PlayerView } from "@mush2/shared";
import type { ParseKeys, TFunction } from "i18next";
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
type SpecialLack = "ap" | "mp" | "cooldown" | "preselection" | "reactor" | "capacity";
type StaticLack = Exclude<ActionLack, SpecialLack>;

const STATIC_LACK_KEYS = {
  debris: "patrol.noDebris",
  pasiphae: "actions.lacksPasiphae",
  arack: "actions.lacksArack",
  explored: "actions.lacksExplored",
  icarusLost: "actions.lacksIcarusLost",
  vertigo: "actions.lacksVertigo",
  crewLock: "actions.lacksCrewLock",
  traveling: "actions.lacksTraveling",
  spacesuit: "actions.lacksSpacesuit",
  mushNotSelected: "actions.lacksMushNotSelected",
  listPrinted: "actions.lacksListPrinted",
  broken: "actions.lacksBroken",
  antisocial: "actions.lacksAntisocial",
  notBonded: "actions.lacksNotBonded",
  sharedToday: "actions.lacksSharedToday",
  notAlone: "actions.lacksNotAlone",
  germaphobe: "actions.lacksGermaphobe",
  immune: "actions.lacksImmune",
  fullBelly: "actions.lacksFullBelly",
  drugTaken: "actions.lacksDrugTaken",
  notYourSong: "actions.lacksNotYourSong",
  listenedToday: "actions.lacksListenedToday",
  fragments: "actions.lacksFragments",
  travelUnderway: "actions.lacksTravelUnderway",
  notInPlanRoom: "actions.lacksNotInPlanRoom",
  sporesFull: "actions.lacksSporesFull",
  ringTapped: "actions.lacksRingTapped",
  noOutputTube: "actions.lacksNoOutputTube",
  ceasefire: "actions.lacksCeasefire",
  clean: "actions.lacksClean",
  space: "actions.lacksSpace",
} as const satisfies Record<StaticLack, ParseKeys>;

const CAPACITY_KEYS = {
  issue_mission: "actions.missionIssuedToday",
  set_bios: "actions.cpuPriorityChangedToday",
  query_pheromodem: "actions.pheromodemUsedToday",
  tell_joke: "actions.usedToday",
} as const satisfies Partial<Record<Action["type"], ParseKeys>>;

/** Human-readable reason why an action button is currently disabled. */
export function disabledReason(t: TFunction, view: PlayerView, blocked: ActionOption, offline: boolean): string {
  if (offline) return t("actions.offline");
  const { cost, lacks, action } = blocked;
  const primary = lacks[0];
  switch (primary) {
    case undefined:
    case "ap":
    case "mp":
      if (lacks.length > 1) {
        return t("actions.lacksBoth", { needAp: cost.ap, needMp: cost.mp, haveAp: view.you.ap, haveMp: view.you.mp });
      }
      return primary === "mp"
        ? t("actions.lacksMp", { need: cost.mp, have: view.you.mp })
        : t("actions.lacksAp", { need: cost.ap, have: view.you.ap });
    case "cooldown":
      return t("actions.onCooldown", { count: blocked.cooldown ?? 1 });
    case "preselection":
      return t(action.type === "take_oxygen" ? "actions.lacksPreselectionOxygen" : "actions.lacksPreselection");
    case "reactor":
      return t(action.type === "travel" ? "actions.lacksReactorTravel" : "actions.lacksReactorTurn");
    case "capacity":
      return t(CAPACITY_KEYS[action.type as keyof typeof CAPACITY_KEYS] ?? "actions.atCapacity");
    default:
      return t(STATIC_LACK_KEYS[primary]);
  }
}
