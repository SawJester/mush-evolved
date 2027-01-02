// The room view's contract: what `RoomView` is given to draw, and what it calls back with. The groups may be new objects
// on every render; what counts is whether the values in them changed.

import type { EquipmentView, RoomId, ShipLayout, SpotFacing, Target } from "@mush2/shared";
import type { LogPop } from "../scene/logPops.ts";
import type { Bubble } from "../scene/useSpeechBubbles.ts";
import type { DoorMove } from "./doorMoves.ts";
import type { Corpse, Drone, Hostile, Occupant, ScenePoint, ShipPace, ShipTurn } from "./scene.ts";
import type { ActingOn } from "./useActingOn.ts";

/** The room you see and what is in it, and the doors out of it. Walking out of it, most of this stays as it was (`RoomView`). */
export interface RoomScene {
  id: RoomId;
  occupants: Occupant[];
  /** People the view places in other rooms, by room. Only the rooms behind this room's doors are drawn. */
  nearby: Partial<Record<RoomId, Occupant[]>>;
  /** Corpses on this room's floor (items, drawn lying down). A carried corpse isn't on the floor, so isn't here. */
  corpses: Corpse[];
  /** Support drones on this room's floor (items, #411). A carried one isn't on the floor, so isn't here. */
  drones: Drone[];
  /** Hostile NPCs in this room (shared/src/hostiles.ts), drawn standing; clicking one selects it (`Target` kind `hostile`). */
  hostiles?: Hostile[];
  /** Equipment in this room, from the view. Only these sprites are clickable. */
  equipment: EquipmentView[];
  /** Whether the room is currently on fire (PlayerView.roomOnFire). */
  onFire?: boolean;
  /** When a Mass Mushification's gas started, by `performance.now()` (`useGas`), while it lasts. */
  gas?: number | null;
  /** Whether the room is defaced this cycle (PlayerView.roomDefaced): its floor, walls, doors and equipment glitch. */
  defaced?: boolean;
  /** Rooms whose door from this room is broken (drawn shut and marked). */
  brokenDoors?: ReadonlySet<RoomId>;
  /** Where people last came in from or went out to, if just now (by player id): they walk through that door, or fade in or out where they stand. */
  doorMoves: ReadonlyMap<string, DoorMove>;
  /** Recent global chat per sender, oldest first, shown as speech bubbles over their heads. */
  bubbles: ReadonlyMap<string, Bubble[]>;
  /** Damage flash counts by actor id (`SceneInput.flashes`, #708). */
  flashes?: ReadonlyMap<string, number>;
  /** New log lines popping up over what they came from, oldest first (#927). */
  logPops?: readonly LogPop[];
}

/** What the rest of the ship shows. */
export interface ShipScene {
  /** Ids of broken equipment on the alert bar (reported, or found by the Anomaly detector): smoking in the rooms next door too. */
  reportedBroken?: ReadonlySet<string>;
  /** Rooms with a reported fire (PlayerView.burningRooms): the ones next door burn in view too. */
  burningRooms?: ReadonlySet<RoomId>;
  /** PILGRED works (public): its core in the engine room is drawn as the animated globe. */
  pilgredRepaired: boolean;
  /** A Mush has died on the ship (public): the sick bay's human_tank shows a person in it. */
  humanTankFull?: boolean;
  /** Visible NERON projects (percent done); completed ones swap bay doors, plasma shield coils and auxiliary terminals. */
  projects?: Readonly<Record<string, number>>;
  /** Visible researches (percent done); completed ones swap equipment looks such as the coffee machine. */
  research?: Readonly<Record<string, number>>;
  /** How fast the ship is going: the stars behind it stream at that rate. */
  pace: ShipPace;
  /** The planet the ship orbits, as an image URL (public), or null. */
  planet: string | null;
  /** The ship's latest turn (public): the stars turn the other way. */
  turn: ShipTurn | null;
}

/** What you can reach and are doing. */
export interface YouInRoom {
  reachable: Set<RoomId>;
  /** What your latest action is on: you walk up to it when this changes (useActingOn). */
  actingOn: ActingOn | null;
  /** Changes whenever you send an action: you get up from your chair. */
  sentCount: number;
  /** A terminal's window is open: you stay at it (the server's `occupancy` spot, #192); once it closes, you get up. */
  atTerminal?: boolean;
  /** The instant actions cheat is on: you jump wherever you'd walk (others still walk), except going about with someone (party.ts): then you both walk. */
  teleport: boolean;
  /** The last walk the server refused because a roommate holds the cell (#799), `n` new each time: you walk to another. */
  refusedWalk?: { x: number; y: number; n: number } | null;
}

/** How the room is looked at (viewer settings and the pan). */
export interface RoomCamera {
  /** The zoom step (`ZOOM_STEPS`, a viewer setting): 1 is one device pixel per art pixel at 100%, `cssZoom` at other ratios. */
  zoom: number;
  /** Where a middle-button drag pinned the camera (the scene point at the panel's centre), or null to follow you. */
  pan?: ScenePoint | null;
  /** How many rooms out from this one are drawn (fogged): 1 is just those behind its doors, "all" is the whole ship. */
  fogDepth: 1 | 2 | "all";
}

/** What is selected or open, highlighted in the room. */
export interface RoomSelection {
  target: Target | null;
  /** The door whose target is shown in the peek bar, if any. */
  door: RoomId | null;
  /** Whether the inventory overlay is currently open (highlights the room's shelf/locker). */
  inventoryOpen?: boolean;
}

/** What the player does in the room. */
export interface RoomHandlers {
  move: (to: RoomId) => void;
  /**
   * You walked to a cell (sitting if it's a chair), ending turned `facing`: the server tells your roommates (spot.ts in
   * shared) and keeps both, so a reload draws you there turned the same way. Following someone, the cell is where they
   * go and `behind` where you end up. `crowded`: no cell was free, so you share this one (#799). Absent in a read-only view (a replay): clicking the floor then walks nowhere.
   */
  walk?: ((cell: { x: number; y: number }, sitting: boolean, behind?: { x: number; y: number }, facing?: SpotFacing, crowded?: boolean) => void) | undefined;
  /** A terminal's chair was clicked: accesses that terminal, as its Access button does. False if you can't: you then just sit. */
  sitAtTerminal?: (equipment: string) => boolean;
  select: (target: Target) => void;
  /** Bare floor was tapped: drop the selection (and any peeked door). */
  clear: () => void;
  /** A single click or tap on any door, reachable or not. */
  doorTap: (to: RoomId) => void;
  /** The room's shelf/locker was clicked: open the inventory overlay. */
  openInventory?: () => void;
  /** One zoom step in (1) or out (-1), from the + and - keys while the room view has focus. */
  zoomStep: (dir: 1 | -1) => void;
  /** A middle-button drag ended here. Without it, the room can't be panned. */
  pan?: (pan: ScenePoint) => void;
}

export interface RoomViewProps {
  layout: ShipLayout;
  /** The id of the room's name, on the location plate over the room view (GameView): it labels the scene. */
  titleId: string;
  /** Everyone jumps to where they should be this render, nobody walks (a replay's jump back or across cycles). */
  snap?: boolean;
  room: RoomScene;
  ship: ShipScene;
  you: YouInRoom;
  camera: RoomCamera;
  selection: RoomSelection;
  on: RoomHandlers;
}
