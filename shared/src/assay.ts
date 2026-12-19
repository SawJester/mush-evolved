// Research samples and assays (docs/plans/archive/research-sabotage.md; owner, 2026-10-30/31). A research's relay tokens (relay.ts)
// are samples to players. A new sample is pending; an assay tests all of a research's pending samples together when
// verified progress plus the best arrangement of the pending samples reaches the next assay mark above verified
// progress (25, 50, 75, 100). A contaminated sample always spoils and every other one spoils at `spoilChance` (the
// noise), so a spoil never proves who caused it. Spoiled samples are removed as if never made; the rest become a batch
// of verified samples and never spoil. Batches (#721; owner, 2026-12-15): samples pair only within their own assay's
// batch, a batch's value is the best arrangement of its own samples, fixed when its assay ends, and verified progress
// is the sum of the batches. So it never falls, and a run of one player's samples never carries across a batch.
// Samples verified before batches existed are batch 0. Pure; rolls come from the seeded RNG.

import { poolProgress, type AssayBatch, type RelayProgressConfig, type RelayToken, type ResearchPool, type Sample } from "./relay.ts";
import { rollFloat, rollInt } from "./rng.ts";
import type { GameState, PlayerId } from "./types.ts";

/** The verified samples' indices into `pool.tokens`, grouped by batch number (a missing `batch` is batch 0). */
export function batchIndices(pool: Readonly<ResearchPool>): Map<number, number[]> {
  const batches = new Map<number, number[]>();
  pool.tokens.forEach((t, i) => {
    const b = t.batch ?? 0;
    const list = batches.get(b);
    if (list) list.push(i);
    else batches.set(b, [i]);
  });
  return batches;
}

/** One verified batch (#722): its samples' indices into `pool.tokens` with their values and relay penalties in the batch. */
export type ResearchBatch = {
  /** 0 for the samples verified before batches existed (no record), else n for `pool.batches[n - 1]`. */
  number: number;
  /** Its assay's record; missing for batch 0. */
  record?: Readonly<AssayBatch>;
  /** What it adds to the research, capped so the batches never add up past `complete`. */
  percent: number;
  samples: { index: number; value: number; penalty: number }[];
};

/**
 * A research's verified batches in assay order (#721/#722): batch 0 when any sample has no batch, then one per assay
 * record, including those where every sample spoiled (worth 0). Each batch is arranged from its own samples alone.
 */
export function researchBatches(pool: Readonly<ResearchPool>, config: Readonly<RelayProgressConfig>, complete: number): ResearchBatch[] {
  const groups = batchIndices(pool);
  const numbers = [...(groups.has(0) ? [0] : []), ...pool.batches.map((_, i) => i + 1)];
  let total = 0;
  return numbers.map((number) => {
    const indices = groups.get(number) ?? [];
    const tokens: RelayToken[] = indices.map((i) => pool.tokens[i]!);
    const arranged = poolProgress({ tokens }, config, complete);
    const percent = Math.min(arranged.progress, complete - total);
    total += percent;
    const samples = indices.map((index, n) => ({ index, value: arranged.values[n]!, penalty: arranged.penalties[n]! }));
    return { number, ...(number > 0 && { record: pool.batches[number - 1]! }), percent, samples };
  });
}

/** Each verified sample's value within its own batch, by index into `pool.tokens`, and the batches' sum capped at `complete`. */
export function verifiedValues(pool: Readonly<ResearchPool>, config: Readonly<RelayProgressConfig>, complete: number): { verified: number; values: number[] } {
  const values = pool.tokens.map(() => 0);
  let verified = 0;
  for (const batch of researchBatches(pool, config, complete)) {
    for (const { index, value } of batch.samples) values[index] = value;
    verified += batch.percent;
  }
  return { verified, values };
}

/**
 * A research's verified progress (the sum of its batches) and the striped pending segment above it (the best
 * arrangement of the pending samples alone, capped at what is left).
 */
export function researchProgress(pool: Readonly<ResearchPool>, config: Readonly<RelayProgressConfig>, complete: number): { verified: number; pending: number } {
  const { verified } = verifiedValues(pool, config, complete);
  const pending = poolProgress({ tokens: pool.pending }, config, complete - verified).progress;
  return { verified, pending };
}

/** The first assay mark above `verified`, or null past the last one. */
export function nextMark(marks: readonly number[], verified: number): number | null {
  return marks.find((mark) => mark > verified) ?? null;
}

/** Whether the striped total has reached the next mark, so an assay is due. */
export function assayDue(pool: Readonly<ResearchPool>, config: Readonly<RelayProgressConfig>, marks: readonly number[], complete: number): boolean {
  const { verified, pending } = researchProgress(pool, config, complete);
  const mark = nextMark(marks, verified);
  return pool.pending.length > 0 && mark !== null && verified + pending >= mark;
}

/** Counts by contributor, in the order each first appears. */
export type SampleCounts = [by: PlayerId, count: number][];

function countBy(samples: readonly Readonly<Sample>[]): SampleCounts {
  const counts = new Map<PlayerId, number>();
  for (const s of samples) counts.set(s.by, (counts.get(s.by) ?? 0) + 1);
  return [...counts];
}

/**
 * Tests every pending sample (mutates `pool`): one noise roll per pending sample in sample order, drawn whether or not
 * it is contaminated, so the RNG's use never depends on contamination. The survivors become the next batch (#721),
 * recorded even when every sample spoils. Returns who was tested and whose spoiled.
 */
export function runAssay(state: GameState, pool: ResearchPool, spoilChance: number): { tested: SampleCounts; spoiled: SampleCounts } {
  const tested = countBy(pool.pending);
  const spoiled: Sample[] = [];
  const batch = pool.batches.length + 1;
  for (const sample of pool.pending) {
    const noise = rollFloat(state) < spoilChance;
    if (sample.contaminatedBy !== undefined || noise) spoiled.push(sample);
    else pool.tokens.push({ ...withoutContamination(sample), batch });
  }
  pool.batches.push({ cycle: state.cycle, spoiled: spoiled.map((s) => ({ by: s.by })) });
  pool.pending = [];
  return { tested, spoiled: countBy(spoiled) };
}

function withoutContamination(sample: Readonly<Sample>): Sample {
  const { contaminatedBy: _, batch: __, ...token } = sample;
  return token;
}

/**
 * The pending samples Saboteur's Contaminate could hit (owner, 2026-10-31): made by someone else, not already
 * contaminated, and by a contributor with the fewest pending samples in this research among them (verified ones don't
 * count: #721, owner 2026-12-15, so it hits whoever is breaking up someone else's run in the current batch). Never by
 * role. Empty when there is none.
 */
export function contaminationCandidates(pool: Readonly<ResearchPool>, saboteur: PlayerId): Readonly<Sample>[] {
  const eligible = pool.pending.filter((s) => s.by !== saboteur && s.contaminatedBy === undefined);
  if (eligible.length === 0) return [];
  const counts = new Map(countBy(pool.pending));
  const least = Math.min(...eligible.map((s) => counts.get(s.by)!));
  return eligible.filter((s) => counts.get(s.by) === least);
}

/** Contaminates one of `contaminationCandidates`, a tie broken by the seeded RNG. Returns false if there was none. */
export function contaminate(state: GameState, pool: ResearchPool, saboteur: PlayerId): boolean {
  const candidates = contaminationCandidates(pool, saboteur);
  if (candidates.length === 0) return false;
  const target = candidates.length === 1 ? candidates[0]! : candidates[rollInt(state, candidates.length)]!;
  (target as Sample).contaminatedBy = saboteur;
  return true;
}
