// Which new room log lines pop up in the room view, and over what (#927). Pure, so it is tested. It reads only what the
// view already holds, and never guesses: a line whose source is hidden, ambiguous or unknown has none (`null`) and is
// shown at the room view's fixed spot (`iso/LogPopLayer.tsx`).

import { DELOGGED_KEY, MYCOSCAN_EQUIPMENT, SOMEONE, SUPPORT_DRONE_ITEM, type GloryCause, type LogEntry, type LogLine, type PlayerView } from "@mush2/shared";
import { entryId } from "../hud/replayHud.tsx";
import { shownInMode } from "../logRead.ts";
import { allPeople } from "../viewPeople.ts";

/**
 * Lines that don't pop up because the room view already shows the same thing. Each is the owner's choice (#927): a line
 * not listed here pops up.
 */
export const SKIPPED_LINES: ReadonlySet<string> = new Set([
  "accessedTerminal", // the Focused icon over their head
  // They are seen walking (or fading) in or out.
  "entered",
  "left",
  "enteredRoom",
  "leftRoom",
  // The inactive icon over their head comes and goes.
  "fellAsleep",
  "wokeUp",
]);

/**
 * Everyone's routine lines at a cycle change (owner, 2026-12-28): the AP, MP and skill-point refills, a Shrink's morale
 * by the bed, and a new day's healing and morale loss. They don't pop up when a cycle change wrote them; the same line
 * from anything else (a coffee, a punch) does.
 */
export const ROUTINE_AT_CYCLE: ReadonlySet<string> = new Set([
  "gainAp",
  "gainMp",
  "gainHp",
  "gainMorale",
  "loseMorale",
  "gainHealPoints",
  "gainCompPoints",
  "gainShootPoints",
  "gainCorePoints",
  "gainEngPoints",
  "gainPilgredPoints",
  "gainGardenPoints",
  "gainCookPoints",
]);

/** Glory for the time survived: each cycle, and Chun's each day. */
const ROUTINE_GLORY: ReadonlySet<unknown> = new Set<GloryCause>(["CYCLE_HUMAN", "CHUN_LIVES"]);

/** Whether `e` never pops up. `cycleChanged`: the cycle changed since the last view, so `e` counts as written by that. */
const skipped = (e: LogLine, cycleChanged: boolean): boolean =>
  SKIPPED_LINES.has(e.key) || (cycleChanged && ROUTINE_AT_CYCLE.has(e.key)) || (e.key === "gloryGained" && ROUTINE_GLORY.has(e.params?.gloryCause));

/** What a line is drawn over. A person is a player's body, drawn as their corpse once dead. */
export interface PopSource {
  kind: "person" | "hostile" | "drone" | "equipment";
  id: string;
}

/** Lines told to one reader about someone else, where `name` is the other person: the reader acted. */
const READER_ACTED: ReadonlySet<string> = new Set([
  "examinePlayer",
  "bonded",
  "flirted",
  "shareDid",
  "historyRevealed",
  "historyNothing",
  "bodyTransferred",
  "statementStartingSpore",
]);

/** Lines about equipment that their params don't name. */
const ABOUT_EQUIPMENT: Readonly<Record<string, string>> = { mycoscanBuilt: MYCOSCAN_EQUIPMENT };

/** What the source is looked up in: the view the room on screen is drawn from (`seenView`). */
export type PopView = Pick<PlayerView, "you" | "players" | "hostiles" | "roomItems" | "roomEquipment">;

/** The one thing `list` holds that `is` it, or none if there are several. */
function only<T extends { id: string }>(kind: PopSource["kind"], list: readonly T[], is: (t: T) => boolean): PopSource | null {
  const found = list.filter(is);
  return found.length === 1 ? { kind, id: found[0]!.id } : null;
}

/**
 * Who or what line `e` came from, by the first rule that fits:
 * - a masked line ("Someone…", or cleared logs): whoever the viewer's own data says it was, if it does;
 * - the character it names as acting (`name`), or for a few private lines the reader;
 * - the hostile or drone acting;
 * - a private line that names no one: its reader ("You…");
 * - someone thrown into the room (whoever threw them is elsewhere);
 * - the equipment it is about, if the room has only one of that type.
 * `observer`: the view has no real self (`allPeople`).
 */
export function popSource(e: LogLine, view: PopView, observer: boolean): PopSource | null {
  const params = e.params ?? {};
  const person = (character: unknown) => only("person", allPeople(view, observer), (p) => p.character === character);
  if (params.name === SOMEONE || e.key === DELOGGED_KEY) {
    if (e.maskedActor !== undefined) return person(e.maskedActor);
    return e.own && !observer ? { kind: "person", id: view.you.id } : null;
  }
  // All-seeing keeps everyone who saw a private line; a line only one saw is that reader's.
  const reader = (): PopSource | null => (e.visibleTo !== "all" && e.visibleTo.length === 1 ? { kind: "person", id: e.visibleTo[0]! } : null);
  if (READER_ACTED.has(e.key)) return reader();
  if (params.name !== undefined) return person(params.name);
  if (params.hostile !== undefined) {
    // Recorded before hostile lines named their hostile: only an unmistakable one.
    return only("hostile", view.hostiles, (h) => (params.hostileId !== undefined ? h.id === params.hostileId : h.kind === params.hostile));
  }
  if (params.drone !== undefined) {
    return only("drone", view.roomItems, (i) => {
      if (i.type !== SUPPORT_DRONE_ITEM) return false;
      return params.serial === undefined ? i.customName === params.drone : i.customName === undefined && i.drone?.name === params.drone && i.drone?.serial === params.serial;
    });
  }
  if (e.visibleTo !== "all") return e.kind === "private" || e.kind === undefined ? reader() : null;
  if (e.key === "thrownIn") return params.target === SOMEONE ? null : person(params.target);
  const equipment = ABOUT_EQUIPMENT[e.key] ?? params.equipment;
  return equipment === undefined ? null : only("equipment", view.roomEquipment, (q) => q.type === equipment);
}

/** How far the pop-ups have read: whose view, of which room, its cycle, and the newest line of each kind. */
export interface PopSeen {
  body: string;
  room: string;
  cycle: number;
  /** Newest of your own private lines, which are counted apart from the room's (`LogEntry.privateSeq`). */
  mine: number;
  /** Newest of the room's other lines. */
  others: number;
}

/** Where a line stands among its kind: a replay's id (its raw private lines all have `seq` 0), else its `seq`. */
const position = (e: LogLine): number => entryId(e) ?? e.seq;

export interface PopStep {
  /** New lines to pop up, oldest first. */
  fresh: LogLine[];
  /** The lines on screen go: a jump, or another room or body. */
  clear: boolean;
  seen: PopSeen;
}

/**
 * What pops up for `view`, given how far was read before. `view` is the one the room on screen is drawn from. Nothing on
 * the first view, for a new body, or when `snap` (a replay's jump), unless `landedAt` says the replay only went on to its
 * next stop: then what that step wrote does (lines stamped then), and none of those passed over. Entering a room, only private lines can be told from
 * its history, so only those pop up. `seen` is always where this view stands, not the furthest read, so a replay played
 * again from an earlier step shows its lines again.
 */
export function popStep(prev: PopSeen | null, view: Pick<PlayerView, "you" | "log" | "cycle">, snap: boolean, landedAt?: number): PopStep {
  const { id: body, room } = view.you;
  const isMine = (e: LogLine) => e.visibleTo !== "all" && e.visibleTo.includes(body);
  const newest = (lines: readonly LogLine[]) => lines.reduce((n, e) => Math.max(n, position(e)), -1);
  // The Room tab's lines in Both mode; ship-wide ones aren't this room's.
  const here = view.log.filter((e) => e.room !== undefined && shownInMode(e, room, "both"));
  const seen: PopSeen = { body, room, cycle: view.cycle, mine: newest(view.log.filter(isMine)), others: newest(here.filter((e) => !isMine(e))) };
  const moved = prev !== null && (prev.body !== body || prev.room !== room);
  const jumped = snap && landedAt === undefined;
  if (!prev || jumped || prev.body !== body) return { fresh: [], clear: jumped || moved, seen };
  const fresh = here.filter((e) => {
    // A Tracker learned from a book brings back older lines: those are from earlier cycles.
    if (skipped(e, view.cycle > prev.cycle) || e.cycle < prev.cycle || !landed(e, snap, landedAt)) return false;
    return isMine(e) ? position(e) > prev.mine : !moved && position(e) > prev.others;
  });
  return { fresh, clear: moved, seen };
}

/** Whether `e` may pop up: always on a single step; on a replay's next stop, only if that step wrote it. */
export const landed = (e: { at?: number }, snap: boolean, landedAt: number | undefined): boolean => !snap || (landedAt !== undefined && e.at !== undefined && e.at >= landedAt);

/** One line on screen. */
export interface LogPop {
  /** New each time it pops up, so a stretch played again starts its lines afresh. */
  id: number;
  entry: Pick<LogEntry, "key" | "params" | "maskedActor" | "level">;
  source: PopSource | null;
  /** When it popped up, by `performance.now()`. */
  at: number;
}

/** Most lines stacked at one place; the oldest go first. */
export const MAX_POPS = 3;

export const sourceKey = (source: PopSource | null): string => (source ? `${source.kind}:${source.id}` : "");

/** `pops` with only the newest `MAX_POPS` from each source. */
export function capPops(pops: readonly LogPop[]): LogPop[] {
  const left = new Map<string, number>();
  return [...pops]
    .reverse()
    .filter((p) => {
      const n = left.get(sourceKey(p.source)) ?? 0;
      left.set(sourceKey(p.source), n + 1);
      return n < MAX_POPS;
    })
    .reverse();
}
