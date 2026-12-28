// What the room view draws of a `PlayerView`: the `room` and `ship` groups of its props (roomViewProps.ts), as plain data.
// Pure. What isn't in the view (chat bubbles, door moves, gas, damage flashes and log pop-ups, which play once) is `GameView`'s to add.

import { CORPSE_ITEM, SUPPORT_DRONE_ITEM, type CharacterId, type PlayerView, type RoomId, type Spot } from "@mush2/shared";
import { orbitImage } from "../art/assets.ts";
import { seenView, watchedRoom } from "../cameraView.ts";
import type { useNames } from "../i18n/names.ts";
import type { Bar } from "../scene/ActionBar.tsx";
import { allPeople } from "../viewPeople.ts";
import type { RoomScene, ShipScene } from "./roomViewProps.ts";
import { shipPace, type Occupant } from "./scene.ts";

/** The part of the room that comes straight from the view. */
export type ViewedRoom = Omit<RoomScene, "gas" | "doorMoves" | "bubbles" | "flashes" | "logPops">;

/** Someone a view places: you, or another player. */
interface Person {
  id: string;
  isBot: boolean;
  character: CharacterId;
  statuses: string[];
  busy?: Bar;
  lying?: string;
  spot?: Spot;
  pushedBy?: string;
}

/**
 * The room on screen (yours, or the one you watch through its camera, #713) and what the rest of the ship shows.
 * `observer`: the view has no real self (`allPeople`).
 */
export function roomModel(view: PlayerView, observer: boolean, names: Pick<ReturnType<typeof useNames>, "character" | "action">): { room: ViewedRoom; ship: ShipScene } {
  const { you } = view;
  const seen = seenView(view, observer);
  const id = seen.you.room;
  // On camera you aren't in the room, so it is drawn as an observer's.
  const selfless = observer || watchedRoom(view, observer) !== null;
  const everyone = allPeople(view, observer);
  // Someone pushing a wheelchair walks behind the person in it, who can't walk off; the room view knows no more than that.
  const pushing = new Map(everyone.flatMap((p) => (p.pushedBy !== undefined ? [[p.pushedBy, p.id] as const] : [])));

  const occupant = (p: Person): Occupant => {
    const isSelf = !observer && p.id === you.id;
    const busy = isSelf && you.current ? { bar: you.current, label: names.action(you.current.action.type) } : p.busy && { bar: p.busy };
    const lying = isSelf ? you.lyingIn : p.lying;
    const follows = pushing.get(p.id);
    return {
      id: p.id,
      name: names.character(p.character),
      isBot: p.isBot,
      character: p.character,
      you: isSelf,
      ...(lying && { lying }),
      ...(p.spot && { spot: p.spot }),
      ...(follows !== undefined && { follows }),
      ...(p.pushedBy !== undefined && { rooted: true }),
      statuses: isSelf ? view.statuses : p.statuses,
      ...(busy && { busy }),
    };
  };

  // Where the view places other people outside this room (everyone with ACTOPI on, nobody with it off).
  const nearby: Partial<Record<RoomId, Occupant[]>> = {};
  for (const p of view.players) if (p.room !== undefined && p.room !== id) (nearby[p.room] ??= []).push(occupant(p));

  return {
    room: {
      id,
      occupants: allPeople(view, selfless)
        .filter((p) => p.alive && p.room === id)
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(occupant),
      nearby,
      // Whose body each is comes from the view (`ItemView.of`).
      corpses: seen.roomItems
        .filter((i) => i.type === CORPSE_ITEM)
        .map((i) => ({ id: i.id, character: everyone.find((p) => p.id === i.of)?.character, ...(i.of !== undefined && { of: i.of }), ...(i.cell && { cell: i.cell }) })),
      drones: seen.roomItems.filter((i) => i.type === SUPPORT_DRONE_ITEM).map((i) => ({ id: i.id, ...(i.cell && { cell: i.cell }) })),
      hostiles: seen.hostiles.map(({ id, kind, name, statuses, cell }) => ({ id, kind, ...(cell && { cell }), ...(name !== undefined && { name }), ...(statuses && { statuses }) })),
      equipment: seen.roomEquipment,
      onFire: seen.roomOnFire,
      defaced: seen.roomDefaced,
      brokenDoors: new Set(seen.doors.filter((d) => d.broken).map((d) => d.to)),
    },
    ship: {
      reportedBroken: new Set(view.alerts.reports.flatMap((r) => (r.kind === "equipment" ? [r.id] : []))),
      burningRooms: new Set(view.burningRooms),
      pilgredRepaired: view.pilgredRepaired,
      humanTankFull: view.humanTankFull,
      projects: view.projects,
      research: view.research,
      pace: shipPace(view.navigation, view.launched !== null),
      planet: view.launched ? null : orbitImage(view.navigation.orbitPicture),
      turn: view.navigation.lastTurn,
    },
  };
}
