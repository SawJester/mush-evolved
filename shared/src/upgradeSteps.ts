// The upgrade steps a stored snapshot or replay frame still needs (docs/plans/archive/normalize-state.md, "Versions and
// upgrade steps"). `STATE_VERSION`, `MIN_STATE_VERSION` and `upgrade`, which runs these, are in normalizeState.ts. A new
// step goes at the end, is listed in `UPGRADE_STEPS`, and bumps `STATE_VERSION`. Steps read old shapes as loose JSON, so
// they never use the normalizers.

import type { PlayerId } from "./types.ts";

/**
 * One upgrade: brings a snapshot stored at version `to - 1` to version `to`. It works on loose JSON, since it reads a
 * shape no type describes any more, and mutates what it is given.
 */
export interface UpgradeStep {
  to: number;
  /**
   * The stored paths this step removes, renames or changes the value of, so the fixture test (server/tests/
   * storedRooms.test.ts) expects them to differ: `game.players[].foo`, `overrides.bar`, `game.equipment.*[].baz` (an
   * array element is `[]`, a dictionary key `*`; a path covers everything below it).
   */
  paths?: readonly string[];
  /** The registry ids this step renames or removes, as `<registry>.<id>` (`ITEM_TYPES.old_kit`): the registry snapshot test then expects them gone. */
  ids?: readonly string[];
  run(game: Record<string, unknown>, overrides: Record<string, unknown>): void;
}

const upgradeTo115: UpgradeStep = {
  to: 115,
  ids: ["SKILLS.oisif"],
  run(game) {
    const players = game.players as Array<Record<string, unknown>> | undefined;
    if (players) {
      for (const p of players) {
        if (Array.isArray(p.skills)) {
          p.skills = p.skills.filter((s) => s !== "oisif");
        }
        if (p.bookSkill === "oisif") {
          delete p.bookSkill;
        }
      }
    }
  },
};

/**
 * Before 116, `game.relay.projects` stored token pools (`{ tokens }`); projects then stored only a streak
 * (`{ lastBy, streak }`). Convert any non-empty token list into the trailing contributor's streak and drop empty pools.
 */
const upgradeTo116: UpgradeStep = {
  to: 116,
  paths: ["game.relay.projects"],
  run: (game) => {
    const relay = game.relay as { projects?: Record<string, { tokens?: { by: PlayerId }[]; lastBy?: PlayerId | null; streak?: number }> } | undefined;
    if (!relay || !relay.projects) return;
    const next: Record<string, { lastBy: PlayerId | null; streak: number }> = {};
    for (const [id, entry] of Object.entries(relay.projects)) {
      if (!entry) continue;
      if (Array.isArray(entry.tokens)) {
        const last = entry.tokens.at(-1);
        if (!last) continue;
        let streak = 0;
        for (let i = entry.tokens.length - 1; i >= 0 && entry.tokens[i]!.by === last.by; i--) streak++;
        next[id] = { lastBy: last.by, streak };
      } else if (entry.lastBy !== undefined && typeof entry.streak === "number") {
        next[id] = { lastBy: entry.lastBy, streak: entry.streak };
      }
    }
    relay.projects = next;
  },
};

/** Before 117, a player could hold the `selfDisease` cheat; the Superkube (#170) replaced it. */
const upgradeTo117: UpgradeStep = {
  to: 117,
  paths: ["game.players[].cheats"],
  run: (game) => {
    const players = game.players as Array<Record<string, unknown>> | undefined;
    if (!players) return;
    for (const p of players) {
      if (Array.isArray(p.cheats)) p.cheats = p.cheats.filter((c) => c !== "selfDisease");
    }
  },
};

/** Before 118, the removed `crazy_eye` and `daunting` skills could be held by players. */
const upgradeTo118: UpgradeStep = {
  to: 118,
  ids: ["SKILLS.crazy_eye", "SKILLS.daunting"],
  run: (game) => {
    const players = game.players as Array<Record<string, unknown>> | undefined;
    if (!players) return;
    for (const p of players) {
      if (Array.isArray(p.skills)) {
        p.skills = p.skills.filter((s) => s !== "crazy_eye" && s !== "daunting");
      }
      if (p.bookSkill === "crazy_eye" || p.bookSkill === "daunting") {
        delete p.bookSkill;
      }
    }
  },
};

/**
 * Before 119, merchant ships in orbit were `game.merchants` (`{ list: { id, kind, event, arrivedAt, leavesAt, deals }[],
 * nextId }`); they are now merchant signals in `game.signals` (signals.ts). Each becomes an active signal waiting for
 * Contact, with an empty feed; one already gone was dropped then, so there is no history to carry over.
 */
const upgradeTo119: UpgradeStep = {
  to: 119,
  paths: ["game.merchants"],
  run: (game) => {
    const merchants = game.merchants as { list?: Array<Record<string, unknown>> } | undefined;
    delete game.merchants;
    if (!merchants?.list || game.signals) return;
    const counts: Record<string, number> = {};
    game.signals = {
      list: merchants.list.map((m, i) => {
        const kind = m.kind as string;
        counts[kind] = (kind in counts ? counts[kind]! : 0) + 1;
        return {
          id: `signal-${i + 1}`,
          kind: "merchant",
          arrivedAt: m.arrivedAt,
          endsAt: m.leavesAt,
          status: "active",
          step: "hail",
          number: counts[kind],
          feed: [],
          merchant: { kind, event: m.event, deals: m.deals },
        };
      }),
      nextId: merchants.list.length + 1,
    };
  },
};

/**
 * Before 120, rebel calls were `game.comms.rebels` (`{ base, calledAt, expiresAt, progress }[]`); they are now rebel
 * signals in `game.signals` (signals.ts, docs/plans/archive/signals.md step 3), after the signals already there, oldest first.
 * A call decoded to 100% is `reached`, one past its window `lost` (with the "Signal lost" line at its end), the rest
 * active. The feed of earlier decodes was never kept, so it starts empty.
 */
const upgradeTo120: UpgradeStep = {
  to: 120,
  paths: ["game.comms.rebels", "game.signals"],
  run: (game) => {
    const comms = game.comms as { rebels?: Array<{ base: string; calledAt: number; expiresAt: number; progress: number }> } | undefined;
    const rebels = comms?.rebels;
    if (comms) delete comms.rebels;
    if (!rebels) return;
    const signals = (game.signals !== undefined ? game.signals : { list: [], nextId: 1 }) as { list: unknown[]; nextId: number };
    for (const call of rebels) {
      const reached = call.progress >= 100;
      const lost = !reached && (game.cycle as number) >= call.expiresAt;
      signals.list.push({
        id: `signal-${signals.nextId++}`,
        kind: "rebel",
        arrivedAt: call.calledAt,
        endsAt: call.expiresAt,
        status: reached ? "reached" : lost ? "lost" : "active",
        step: "decoding",
        number: 1,
        feed: lost ? [{ from: "system", at: call.expiresAt, key: "signals.lost", closes: true }] : [],
        rebel: { base: call.base, progress: call.progress },
      });
    }
    game.signals = signals;
  },
};

/**
 * Before 121, an expedition away had `landed` (the landing was a step of its own) and `suitless` (members left in the
 * Icarus for want of a spacesuit). The landing now happens at takeoff and only the suited board (owner, 2026-11-17): an
 * expedition not yet landed skips its landing, and its suitless members explore.
 */
const upgradeTo121: UpgradeStep = {
  to: 121,
  paths: ["game.expedition.landed", "game.expedition.suitless"],
  run: (game) => {
    const away = game.expedition as Record<string, unknown> | null | undefined;
    if (!away) return;
    delete away.landed;
    delete away.suitless;
  },
};

/** Before 122, a player could hold the `fuelPlanet` cheat; the Superkube's Warp (kube.ts) replaced it. */
const upgradeTo122: UpgradeStep = {
  to: 122,
  paths: ["game.players[].cheats"],
  run: (game) => {
    const players = game.players as Array<Record<string, unknown>> | undefined;
    if (!players) return;
    for (const p of players) {
      if (Array.isArray(p.cheats)) p.cheats = p.cheats.filter((c) => c !== "fuelPlanet");
    }
  },
};

/**
 * Before 123, boarding the docked Icarus moved the player into its craft room (`ICARUS_CRAFT`). Now they stay in the
 * Icarus Bay (`ICARUS`) with `boardedIcarus` until takeoff (#469). Anyone in the craft while the Icarus is docked (not
 * lost, no Icarus expedition away) is put back in the bay, boarded, standing anywhere; the craft's floor goes onto the bay's.
 */
const upgradeTo123: UpgradeStep = {
  to: 123,
  paths: ["game.players[].room", "game.players[].boardedIcarus", "game.players[].spot", "game.items[].at"],
  run: (game) => {
    const away = game.expedition as { ship?: unknown } | null | undefined;
    if (game.icarusLost === true || (away && away.ship === null)) return;
    const players = Array.isArray(game.players) ? (game.players as Array<Record<string, unknown>>) : [];
    const items = Array.isArray(game.items) ? (game.items as Array<{ at?: { kind?: string; id?: string } }>) : [];
    for (const p of players) {
      if (p.room !== "ICARUS_CRAFT") continue;
      p.room = "ICARUS";
      delete p.spot;
      if (p.alive === true) p.boardedIcarus = true;
    }
    for (const item of items) {
      if (item.at?.kind === "room" && item.at.id === "ICARUS_CRAFT") item.at.id = "ICARUS";
    }
  },
};

/** Before 124, `coupPending` was `true` (Commander only); now it names the targeted `TitleId`. */
const upgradeTo124: UpgradeStep = {
  to: 124,
  paths: ["game.players[].coupPending"],
  run: (game) => {
    const players = Array.isArray(game.players) ? (game.players as Array<Record<string, unknown>>) : [];
    for (const p of players) {
      if (p.coupPending === true) p.coupPending = "commander";
    }
  },
};

/**
 * Before 125, members could share an expedition's report as free text in an Expeditions feature (`game.sharedReports`,
 * `nextSharedReportId`), each entry a thread (`sr-N`). Now every report is published under its planet's entry (owner,
 * 2026-12-09, #676): the feature, its entries and their messages are gone, and each ended report is listed under the
 * entry whose planet has its name (the report keeps only the name), oldest first.
 */
const upgradeTo125: UpgradeStep = {
  to: 125,
  paths: ["game.sharedReports", "game.nextSharedReportId", "game.chat", "game.chatSeq", "game.chatMarks", "game.chatOutbox", "game.players[].unheard", "game.players[].chatMentions", "game.players[].radioHack", "game.sharedPlanets[].reports"],
  run: (game) => {
    delete game.sharedReports;
    delete game.nextSharedReportId;
    const gone = (channel: unknown) => channel === "expeditions" || (typeof channel === "string" && channel.startsWith("sr-"));
    const dropKeys = (dict: unknown) => {
      if (dict && typeof dict === "object") for (const key of Object.keys(dict)) if (gone(key)) delete (dict as Record<string, unknown>)[key];
    };
    if (Array.isArray(game.chat)) game.chat = game.chat.filter((m: { channel?: unknown }) => !gone(m.channel));
    dropKeys(game.chatSeq);
    if (game.chatMarks && typeof game.chatMarks === "object") {
      for (const key of Object.keys(game.chatMarks)) if (gone(key.slice(0, key.lastIndexOf(":")))) delete (game.chatMarks as Record<string, unknown>)[key];
    }
    const outbox = game.chatOutbox as { sealed?: Array<{ channel?: unknown }>; dropped?: Array<{ channel?: unknown }> } | undefined;
    if (outbox) {
      if (Array.isArray(outbox.sealed)) outbox.sealed = outbox.sealed.filter((page) => !gone(page.channel));
      if (Array.isArray(outbox.dropped)) outbox.dropped = outbox.dropped.filter((page) => !gone(page.channel));
    }
    const players = Array.isArray(game.players) ? (game.players as Array<Record<string, unknown>>) : [];
    for (const p of players) {
      dropKeys(p.unheard);
      dropKeys(p.chatMentions);
      dropKeys((p.radioHack as { chatSeq?: unknown } | undefined)?.chatSeq);
    }
    const away = game.expedition as { report?: unknown } | null | undefined;
    const reports = Array.isArray(game.expeditions) ? (game.expeditions as Array<{ id: string; planet: string }>) : [];
    const entries = Array.isArray(game.sharedPlanets) ? (game.sharedPlanets as Array<Record<string, unknown>>) : [];
    for (const entry of entries) entry.reports = reports.filter((r) => r.planet === entry.name && r.id !== away?.report).map((r) => r.id);
  },
};

/**
 * Before 126, timed buffs and coma used absolute-cycle `*Until` fields while diseases, timed injuries, and curses used
 * `diseaseTrackers` (with calmed disorders stored in `disabledFor`) (#732). Now every timed status lives in
 * `statusCycles` (remaining cycles) and calmed disorders live in `calmedDisorders`.
 */
const upgradeTo126: UpgradeStep = {
  to: 126,
  paths: [
    "game.players[].diseaseTrackers",
    "game.players[].immuneUntil",
    "game.players[].comaUntil",
    "game.players[].treatDiseaseUntil",
    "game.players[].energizeUntil",
    "game.players[].perceptionUntil",
    "game.players[].statusCycles",
    "game.players[].calmedDisorders",
  ],
  run: (game) => {
    const cycle = typeof game.cycle === "number" ? game.cycle : 1;
    const players = Array.isArray(game.players) ? (game.players as Array<Record<string, unknown>>) : [];
    for (const p of players) {
      const statusCycles: Record<string, number> = {};
      const calmedDisorders: Record<string, number> = {};
      const setMax = (map: Record<string, number>, key: string, value: number) => {
        const prev = map[key];
        map[key] = prev !== undefined ? Math.max(prev, value) : value;
      };
      const untils: readonly [string, string][] = [
        ["immune", "immuneUntil"],
        ["coma", "comaUntil"],
        ["treat_disease", "treatDiseaseUntil"],
        ["energize", "energizeUntil"],
        ["perception", "perceptionUntil"],
      ];
      for (const [statusId, field] of untils) {
        const until = p[field];
        if (typeof until === "number" && until > cycle) setMax(statusCycles, statusId, until - cycle);
        delete p[field];
      }
      if (Array.isArray(p.diseaseTrackers)) {
        for (const rawTracker of p.diseaseTrackers as Array<Record<string, unknown>>) {
          const name = rawTracker.name;
          if (typeof name !== "string") continue;
          if (rawTracker.forever !== true && rawTracker.complete !== true && typeof rawTracker.duration === "number" && rawTracker.duration > 0) {
            setMax(statusCycles, name, rawTracker.duration);
          }
          if (typeof rawTracker.disabledFor === "number" && rawTracker.disabledFor > 0) {
            setMax(calmedDisorders, name, rawTracker.disabledFor);
          }
        }
      }
      delete p.diseaseTrackers;
      p.statusCycles = statusCycles;
      if (Object.keys(calmedDisorders).length > 0) p.calmedDisorders = calmedDisorders;
      else delete p.calmedDisorders;
    }
  },
};

/**
 * Before 127, `game.relay.projects` stored each project's streak (`{ lastBy, streak }`); it now stores relay sessions
 * (#830). Progress is in `game.projects`, untouched. The streaks are dropped: each player gets one free reset (owner, 2026-12-23).
 */
const upgradeTo127: UpgradeStep = {
  to: 127,
  paths: ["game.relay.projects"],
  run: (game) => {
    const relay = game.relay as { projects?: unknown } | undefined;
    if (relay) relay.projects = {};
  },
};

/**
 * Before 128, the log's first line was `crewWakes`, written at launch. It is gone: `startCycle` now says where the
 * game's history starts, and the client draws a divider there (owner, 2026-12-24).
 */
const upgradeTo128: UpgradeStep = {
  to: 128,
  paths: ["game.log", "game.startCycle"],
  ids: ["LOG_EVENTS.crewWakes"],
  run: (game) => {
    const log = Array.isArray(game.log) ? (game.log as Array<{ key?: unknown; cycle?: unknown }>) : [];
    const first = log.find((e) => e.key === "crewWakes");
    game.startCycle = typeof first?.cycle === "number" ? first.cycle : 1;
    if (first) game.log = log.filter((e) => e !== first);
  },
};

/**
 * Before 129, each stacking status had its own field, and `cold_blooded` was also stored in `statuses` (with no count
 * if it was older than its stacks: 1). Now `statusStacks` holds them all, and the statuses are derived from it.
 */
const upgradeTo129: UpgradeStep = {
  to: 129,
  paths: [
    "game.players[].coldBloodStacks",
    "game.players[].independentStacks",
    "game.players[].terribleVisions",
    "game.players[].statuses",
    "game.players[].statusStacks",
  ],
  run: (game) => {
    const players = Array.isArray(game.players) ? (game.players as Array<Record<string, unknown>>) : [];
    for (const p of players) {
      const statusStacks: Record<string, number> = {};
      const move = (id: string, count: unknown) => {
        if (typeof count === "number" && count > 0) statusStacks[id] = count;
      };
      if (Array.isArray(p.statuses) && p.statuses.includes("cold_blooded")) {
        move("cold_blooded", p.coldBloodStacks === undefined ? 1 : p.coldBloodStacks);
        p.statuses = p.statuses.filter((id) => id !== "cold_blooded");
      }
      move("independent", p.independentStacks);
      move("terrible_visions", p.terribleVisions);
      delete p.coldBloodStacks;
      delete p.independentStacks;
      delete p.terribleVisions;
      p.statusStacks = statusStacks;
    }
  },
};

/** Before 130, a setup could turn off sharing where players stand (`sharedSpots`, #231). It is always shared now (owner, 2026-12-26). */
const upgradeTo130: UpgradeStep = {
  to: 130,
  paths: ["overrides.sharedSpots"],
  run: (_game, overrides) => {
    delete overrides.sharedSpots;
  },
};

/**
 * Before 131, an iTrackie was a private item (`privateTo`) and a Radio Piracy hack sat on a player (`target`). Now every
 * iTrackie has a public `owner`, and a hack sits on an iTrackie (owner, 2026-12-27, #916): the target's own, or none if
 * it is gone. One without `privateTo` (stored before 2026-11-25) belongs to whoever carries it.
 */
const upgradeTo131: UpgradeStep = {
  to: 131,
  paths: ["game.items[].privateTo", "game.items[].owner", "game.players[].radioHack"],
  run: (game) => {
    const items = Array.isArray(game.items) ? (game.items as Array<Record<string, unknown>>) : [];
    for (const item of items) {
      const at = item.at as { kind?: unknown; id?: unknown } | undefined;
      const owner = item.privateTo !== undefined ? item.privateTo : at?.kind === "player" ? at.id : undefined;
      if (item.type === "super_talky" && owner !== undefined) item.owner = owner;
      delete item.privateTo;
    }
    const players = Array.isArray(game.players) ? (game.players as Array<Record<string, unknown>>) : [];
    for (const p of players) {
      const hack = p.radioHack as { target?: unknown; chatSeq?: unknown } | undefined;
      if (!hack) continue;
      const item = items.find((i) => i.type === "super_talky" && i.owner === hack.target);
      if (item) p.radioHack = { item: item.id, chatSeq: hack.chatSeq };
      else delete p.radioHack;
    }
  },
};

/**
 * Before 132, `startingSpores` kept who started contaminated, for a Fungal Vision statement. Nobody does any more (owner,
 * 2026-12-27, #917). A game under way keeps its contamination and gets no Clean extraction stacks. `starting_spore` may
 * stay in a player's `statementsUsed`: no type of statement has that id now, so it does nothing.
 */
const upgradeTo132: UpgradeStep = {
  to: 132,
  paths: ["game.startingSpores"],
  run: (game) => {
    delete game.startingSpores;
  },
};

/** Every step, in order of `to`: `upgradeTo115`, `upgradeTo116`, ... */
export const UPGRADE_STEPS: readonly UpgradeStep[] = [upgradeTo115, upgradeTo116, upgradeTo117, upgradeTo118, upgradeTo119, upgradeTo120, upgradeTo121, upgradeTo122, upgradeTo123, upgradeTo124, upgradeTo125, upgradeTo126, upgradeTo127, upgradeTo128, upgradeTo129, upgradeTo130, upgradeTo131, upgradeTo132];
