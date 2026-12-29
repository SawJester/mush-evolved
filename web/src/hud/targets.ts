// Looks up what the player has selected in the data the view already holds.
// No rules here: a target is shown only if the view contains it, and actions
// come from view.actions.

import { actionInTerminal, doorId, doorTo, itemViewKey, ITRACKIE_ITEM, namedTarget, type Action, type ActionOption, type DoorView, type EquipmentView, type HostileView, type ItemView, type OtherPlayerView, type PlayerView, type Target, type YouView, wikiEquipmentPage, wikiItemPage, wikiUrl } from "@mush2/shared";

export type Resolved =
  | { kind: "player"; person: YouView | OtherPlayerView }
  | { kind: "equipment"; equipment: EquipmentView }
  | { kind: "item"; item: ItemView; carried: boolean }
  | { kind: "door"; door: DoorView }
  | { kind: "hostile"; hostile: HostileView };

/** The target's wiki page, or undefined when it has none (doors, hostiles, and a few item and equipment types). */
export function wikiPageOf(target: Resolved, lang: string): string | undefined {
  switch (target.kind) {
    case "player":
      return wikiUrl(lang, "characters", target.person.character);
    case "equipment":
      return wikiEquipmentPage(lang, target.equipment.type);
    case "item":
      return wikiItemPage(lang, target.item);
    case "door":
    case "hostile":
      return undefined;
  }
}

export function sameTarget(a: Target | null, b: Target | null): boolean {
  return !!a && !!b && a.kind === b.kind && a.id === b.id;
}

/** The selection as it appears in this view, or null if it's no longer there (left the room, dropped elsewhere). */
export function resolveTarget(view: PlayerView, target: Target, observer = false): Resolved | null {
  switch (target.kind) {
    case "player": {
      if (observer) {
        const person = view.players.find((p) => p.id === target.id && p.alive && p.room === view.you.room);
        return person ? { kind: "player", person } : null;
      }
      const person = target.id === view.you.id ? view.you : view.players.find((p) => p.id === target.id);
      return person ? { kind: "player", person } : null;
    }
    case "equipment": {
      const equipment = view.roomEquipment.find((e) => e.id === target.id);
      return equipment ? { kind: "equipment", equipment } : null;
    }
    case "item": {
      const carried = observer ? undefined : view.inventory.find((i) => i.id === target.id);
      const item = carried ?? view.roomItems.find((i) => i.id === target.id);
      return item ? { kind: "item", item, carried: !!carried } : null;
    }
    case "door": {
      const door = view.doors.find((d) => d.id === target.id);
      return door ? { kind: "door", door } : null;
    }
    case "hostile": {
      const hostile = view.hostiles.find((h) => h.id === target.id);
      return hostile ? { kind: "hostile", hostile } : null;
    }
  }
}

/**
 * Actions you repeat on the same item even though each use changes how it looks: reinforcing adds shielding up to
 * a cap, and a drone takes upgrades one at a time. Every other action on an item moves the selection on.
 */
const REPEATED_ON_SAME_ITEM: ReadonlySet<Action["type"]> = new Set(["reinforce", "upgrade_drone"]);

/** The items your action under way or your queued actions name, which a further press shouldn't aim at again. */
export function busyItems(view: PlayerView): Set<string> {
  return new Set(
    [...(view.you.current ? [view.you.current.action] : []), ...view.you.queue].flatMap((a) => {
      const t = namedTarget(a);
      return t?.kind === "item" ? [t.id] : [];
    }),
  );
}

/**
 * Where the selection goes when `action` is sent on the selected item (owner, 2026-12-06): to the next item of its
 * stack (the items in the same zone, room or hands, that look the same to you: `itemViewKey`), so pressing the same
 * button again takes, drops, waters or cooks the next one. It skips items your action under way or queued already
 * names, since an action takes time and a second press would otherwise queue onto the same item. Null (the selection
 * stays) for actions you repeat on one item, actions aimed elsewhere, and when no other item of the stack is free.
 */
export function nextInStack(view: PlayerView, selected: Target | null, action: Action): ItemView | null {
  if (selected?.kind !== "item" || REPEATED_ON_SAME_ITEM.has(action.type) || !sameTarget(namedTarget(action), selected)) return null;
  const resolved = resolveTarget(view, selected);
  if (resolved?.kind !== "item") return null;
  const key = itemViewKey(resolved.item);
  const stack = (resolved.carried ? view.inventory : view.roomItems).filter((i) => itemViewKey(i) === key);
  const at = stack.findIndex((i) => i.id === selected.id);
  const busy = busyItems(view);
  // After this item first, then wrapping round, so repeated presses walk the stack in order.
  return [...stack.slice(at + 1), ...stack.slice(0, at)].find((i) => !busy.has(i.id)) ?? null;
}

/** Actions that name something but are done from your own panel, each with a picker of its own. */
const OWN_PANEL_ACTIONS: ReadonlySet<Action["type"]> = new Set<Action["type"]>(["issue_mission", "premonition", "swap_character", "expo_plan", "watch"]);

/** Actions aimed at this target: the ones you can do, then the ones you lack the AP or MP for (shown disabled). */
export function optionsOn(view: PlayerView, target: Target): ActionOption[] {
  const on = view.actions.filter((o) => aimedAt(view, o.action, target));
  // Stop watching comes first (#713): the phone's bar shows only what fits one row, and it is the way back to your room.
  const stop = on.filter((o) => o.action.type === "stop_watching");
  return stop.length > 0 ? [...stop, ...on.filter((o) => o.action.type !== "stop_watching")] : on;
}

/**
 * Whether an action belongs on this target's panel: what its fields name (`namedTarget`), so an attack is on the
 * person or, for an area weapon, the weapon, and stopping a push on the pushed person (Terrence ends it from his own
 * panel, the pusher from his). An action that names nothing (search, a speech, getting up) is on yourself.
 */
function aimedAt(view: PlayerView, a: Action, target: Target): boolean {
  // Terminal actions are in the terminal's window. Take and drop are on the item's panel as well as the inventory's.
  if (actionInTerminal(a.type) || a.type === "ready") return false;
  // An action through a door (Sneaky shower) sits on that door's panel, beside Go, which draws Move itself.
  const to = doorTo(a);
  if (to) return a.type !== "move" && target.kind === "door" && target.id === doorId(view.you.room, to);
  // Issue mission, Premonition and the swap-character cheat name a crewmate anywhere aboard: one button on your own panel opens a picker.
  // Expo Plan names a skill and sectors, and Watch a room: each has a picker on your own panel too.
  if (OWN_PANEL_ACTIONS.has(a.type) || Object.keys(a).length === 1) return target.kind === "player" && target.id === view.you.id;
  return sameTarget(namedTarget(a), target);
}

/** Whether `item` is your own iTrackie, carried or on your room's floor. */
export function isOwnITrackieHere(view: Pick<PlayerView, "inventory" | "roomItems" | "you">, item: ItemView): boolean {
  const isOwn = item.type === ITRACKIE_ITEM && item.owner === view.you.id;
  const itemsHere = [...view.inventory, ...view.roomItems];
  return isOwn && itemsHere.some((i) => i.id === item.id);
}

/** The held fruit a graft uses (#438), for its button text ("Graft (Creepnut)") on the plant's panel. */
export const graftFruit = (view: PlayerView, action: Action): ItemView | undefined =>
  action.type === "graft" ? view.inventory.find((i) => i.id === action.fruit) : undefined;

/** The carried weapon an attack uses, for its button text ("Attack (knife)"); a carried weapon is in the inventory. */
export const attackWeapon = (view: PlayerView, action: Action): ItemView | undefined =>
  action.type === "attack" ? view.inventory.find((i) => i.id === action.weapon) : undefined;

/** The start of the joke a retell passes on, for its button text ("Retell “Why did the…”"); the text is your own view's. */
export const retoldJoke = (view: PlayerView, action: Action): string | undefined => {
  if (action.type !== "retell_joke") return undefined;
  const text = view.jokes.find((j) => j.id === action.joke)?.text.replace(/\s+/g, " ");
  return text === undefined ? undefined : text.length > 24 ? `${text.slice(0, 23)}…` : text;
};
