import type { GameConfig } from "../types.ts";

/** Stats, cycles, movement, the ship's resources, hunger and other base rules. Part of `DEFAULT_CONFIG` (config.ts). */
export const CORE_CONFIG = {
  mushCount: 2,
  preselection: null,
  // Confirmed 2026-10-11: start with 8 AP, gain 1 per cycle (2 while lying in a bed, via the
  // "lying_down" modifier), never above 12.
  failureMultiplier: 1.25,
  startAp: 8,
  // Owner, 2026-12-16: when the Mush are chosen, every living player's AP is set to this, whatever they had.
  selectionAp: 7,
  // Owner, 2026-10-24: each player starts with 12 MP (was 0). Same cap as `movement.mpCap`.
  startMp: 12,
  apPerCycle: 1,
  mpPerCycle: 1,
  // Owner, 2026-11-27: every AP and MP gain or loss logs a private line, like morale (adjustStats.ts).
  statLogs: true,
  // Confirmed 2026-10-13: 8 cycles per day. Confirmed 2026-10-14: each living player loses 1 morale at day end.
  // Owner, 2026-10-18: that 1 is 2 cut by 1 while Chun (Mankind's Only Hope) lives, so it is 2 once she dies or with no Chun.
  // Owner, 2026-10-25 (#230): a day is always 24 hours from 00:00 GMT, so `resolveConfig` sets this to 24 / `cycleHours`.
  cyclesPerDay: 8,
  cycleHours: 3,
  // Owner, 2026-10-19 (#24): cycles follow the UTC clock; End cycle stays for testing, on only where the server allows cheats.
  manualCycles: false,
  cheatRoom: false,
  instantExpeditions: false,
  // Owner, 2026-10-20 (#17, #21): on by default; a setup can turn it off (#231).
  sharedSpots: true,
  setupId: null,
  moralePerDay: 2,
  // Owner, 2026-12-01: picking a skill that grants points each day grants double its daily amount at once (`skillPicked`).
  pickPointsDays: 2,
  maxAp: 12,
  // Confirmed 2026-10-11: a move costs 1 MP; with no MP, 1 AP becomes 3 MP. Cap 12.
  movement: {
    mpPerMove: 1,
    apPerConversion: 1,
    mpPerConversion: 3,
    mpCap: 12,
  },
  // Confirmed 2026-10-11: caps of 14 as in the original (Const.hx MAX_HP / MAX_MORAL); start at 14 HP, 7 morale.
  maxHp: 14,
  startHp: 14,
  // Requested 2026-10-28: every living player heals this much HP at the start of each day.
  dailyHeal: 1,
  maxMorale: 14,
  startMorale: 7,
  startRoom: "LABORATORY",
  // Confirmed 2026-10-11: three private slots per player; rooms hold any number of items.
  inventorySlots: 3,
  // Confirmed 2026-10-13: three private channels per player by default (skills and research will raise it).
  channelLimit: 3,
  // Owner, 2026-11-05 (#365; eMushpedia Traqueur): 8 cycles of room log, 16 with Tracker.
  logWindow: { cycles: 8, tracker: 16 },
  plans: { expiryDays: 1, slotsPerPlan: 12, finishedKept: 1 },
  // Alert bar thresholds (owner, 2026-12-08): low oxygen at 8 or less, low hull at 33 or less, famine with 4 or more hungry.
  alerts: { lowOxygen: 8, lowHull: 33, famineHungry: 4 },
  // Panic (owner, 2026-12-08): +1 AP and +1 MP at a cycle change's refill while the ship has 16 or more alerts.
  panic: { minAlerts: 16, bonusAp: 1, bonusMp: 1 },
  // Confirmed 2026-10-14: humans lose 1 satiety per cycle (some things will make it more); at 3 they are full and can't
  // eat; hungry starts 24 cycles after satiety reaches 0 and costs 1 HP per cycle.
  // Decided 2026-11-17 (matching eMush): oxygen 20 of 32, -1 per cycle, nobody survives it at 0; fuel 20 of 32; hull 100. Owner, 2026-10-24 & 2026-11-23: the plasma
  // Owner, 2026-11-27 (matching eMush): during pre-selection oxygen never drops below `preselectionFloor` (20).
  // shield starts at 0 of 100 (equipment starts broken, BIOS off), +5 a cycle while working & on, absorbing 33% of each hit, 67% with the Plasma Shield project.
  ship: { oxygen: { start: 20, max: 32, perCycle: 1, preselectionFloor: 20 }, fuel: { start: 20, max: 32 }, combustion: { start: 0, max: 9 }, hull: { start: 100, max: 100 }, plasmaShield: { start: 0, max: 100, absorbPercent: 33, projectAbsorbPercent: 67, regen: 5 } },
  hunger: { satietyPerCycle: 1, fullBellyAt: 3, hungryAfterCycles: 24, hpPerCycle: 1, tapewormHungryAfterCycles: 8 },
  // Owner, 2026-11-22 (#241): eMush's activity overload threshold, 7 AP a seat a day.
  difficulty: { apPerSeat: 7 },
  // Owner, 2026-11-24: every non-traded crewmate death (human or Mush) costs every living player 1 morale, or 2 when
  // Chun dies. Replaces the old Hopeless-only loss and stacks with pregnant death loss.
  death: { moraleLoss: 1, chunMoraleLoss: 2 },
  // Owner, 2026-10-31 (#145): real time, not cycles.
  inactivity: { inactiveAfterHours: 24, superAfterHours: 48 },
  // Confirmed 2026-10-16: carrying a heavy item adds this much to every move's MP cost, once.
  heavy: { mpPenalty: 2 },
  // Decided 2026-10-17 (owner): every action but ready and access takes a fixed time (2 s, cut to 1.5 s on 2026-10-24, back to 2 s on 2026-12-03) and happens when its bar runs out;
  // up to 3 more can wait behind it.
  action: { durationMs: 2000, queueCap: 3, resolveAt: "end" },
} satisfies Partial<GameConfig>;
