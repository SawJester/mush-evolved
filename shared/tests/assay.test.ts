import { describe, expect, it } from "vitest";
import { assayDue, contaminate, contaminationCandidates, researchProgress, runAssay, verifiedValues } from "../src/assay.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { normalizeResearchPool } from "../src/normalizeState.ts";
import { contributionGain, poolProgress, type RelayProgressConfig, type ResearchPool, type Sample } from "../src/relay.ts";
import { RESEARCH_COMPLETE, RESEARCH_SKILLS, researchProgressConfig } from "../src/research.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { clone, makeSeats, mustApply, offered, setProgress, stockLab, testConfig } from "./support.ts";

const LAB = "LABORATORY:RESEARCH_LAB";
const research = (id = "STEROIDS"): Action => ({ type: "research", equipment: LAB, research: id });
const spoil = (id = "STEROIDS"): Action => ({ type: "spoil_research", equipment: LAB, research: id });
const contam = (id = "STEROIDS"): Action => ({ type: "contaminate", equipment: LAB, research: id });
const R = DEFAULT_CONFIG.research;
const MARKS = R.assayMarks;

/** Four players in the lab; `spoilChance` overrides the noise so a test can rule it in or out. */
function game(spoilChance = R.spoilChance, seed = 7, assayMarks = MARKS): GameState {
  const config = testConfig({ research: { spoilChance, assayMarks } });
  const s = createGame(makeSeats(4, "others"), config, seed);
  for (const p of s.players) {
    p.room = "LABORATORY";
    p.role = "human";
  }
  return s;
}

/** Applies `action` for `id` with AP to spare and no dirt, so a test can chain contributions. */
function act(s: GameState, id: PlayerId, action: Action): GameState {
  const p = s.players.find((pl) => pl.id === id)!;
  p.ap = 12;
  p.statuses = p.statuses.filter((st) => st !== "dirty");
  return mustApply(s, id, action);
}

const pool = (s: GameState, id = "STEROIDS") => s.relay.research[id]!;
const keys = (s: GameState, id: PlayerId) => viewFor(s, id).log.map((e) => e.key);
const sample = (by: PlayerId, contaminatedBy?: PlayerId): Sample => ({ by, base: 6, roll: 0, ...(contaminatedBy && { contaminatedBy }) });

describe("research assays", () => {
  it("has marks in ascending order that end at complete, or a research could never finish", () => {
    expect(MARKS).toEqual([...MARKS].sort((a, b) => a - b));
    expect(MARKS.at(-1)).toBe(RESEARCH_COMPLETE);
  });

  it("assays at the ship's own marks, evenly spaced or not, and sends them in the view", () => {
    const s = game(0, 7, [10, 70, 100]);
    expect(viewFor(s, "p0").config.researchAssayMarks).toEqual([10, 70, 100]);
    const marks = s.config.research.assayMarks;
    const at = (base: number) => assayDue({ tokens: [], pending: [{ by: "p0", base, roll: 0 }], batches: [] }, R.progress, marks, RESEARCH_COMPLETE);
    expect([at(9), at(10)]).toEqual([false, true]);
  });

  it("uses the configured 12% base spoil chance", () => {
    expect(R.spoilChance).toBe(0.12);
  });

  it("keeps samples pending until the striped total reaches the next mark, then verifies them all", () => {
    let s = game(0);
    const order: PlayerId[] = ["p0", "p1", "p2", "p3"];
    let n = 0;
    while ((s.research.STEROIDS ?? 0) === 0) {
      const before = researchProgress(pool(s) ?? { tokens: [], pending: [], batches: [] }, R.progress, RESEARCH_COMPLETE);
      expect(before.verified + before.pending).toBeLessThan(MARKS[0]!);
      s = act(s, order[n++ % 4]!, research());
    }
    expect(s.research.STEROIDS).toBeGreaterThanOrEqual(MARKS[0]!);
    expect(pool(s).pending).toEqual([]);
    expect(pool(s).tokens).toHaveLength(n);
    const line = viewFor(s, "p0").log.find((e) => e.key === "assayBatch");
    expect(line?.params).toEqual({ research: "STEROIDS", percent: s.research.STEROIDS });
  });

  it("removes a spoiled sample as if never made, separator effect included (the worked example)", () => {
    const config: RelayProgressConfig = { rate: 6, mod: 10, skillBoost: 0, relayPenalty: 2 };
    const p: ResearchPool = { tokens: [], pending: [sample("chun"), sample("chun"), sample("chun"), sample("paola", "x")], batches: [] };
    expect(researchProgress(p, config, 100)).toEqual({ verified: 0, pending: 22 });
    const s = game(0);
    const result = runAssay(s, p, 0);
    expect(result).toEqual({ tested: [["chun", 3], ["paola", 1]], spoiled: [["paola", 1]] });
    expect(researchProgress(p, config, 100)).toEqual({ verified: 12, pending: 0 });
    expect(p.tokens.every((t) => !("contaminatedBy" in t))).toBe(true);
  });

  it("spoils every uncontaminated sample at the noise chance, from the seeded RNG", () => {
    const all = (chance: number, seed: number) => {
      const s = game(chance);
      s.rng = seed;
      const p: ResearchPool = { tokens: [], pending: Array.from({ length: 200 }, (_, i) => sample(`p${i % 4}`)), batches: [] };
      return { spoiled: runAssay(s, p, chance).spoiled.reduce((a, [, c]) => a + c, 0), rng: s.rng };
    };
    expect(all(0, 1).spoiled).toBe(0);
    expect(all(1, 1).spoiled).toBe(200);
    const some = all(R.spoilChance, 1);
    expect(some.spoiled).toBeGreaterThan(0);
    expect(some.spoiled).toBeLessThan(40);
    expect(all(R.spoilChance, 1)).toEqual(some);
  });

  it("assays again at the same mark when spoils leave it short", () => {
    let s = game(0);
    s.players[0]!.role = "mush";
    // p0's own spoil carries it past the first mark: the assay removes it and leaves the research short.
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 2);
    pool(s).pending = pool(s).tokens.splice(0);
    s.research.STEROIDS = 0;
    s = act(s, "p0", spoil());
    expect(keys(s, "p1")).toContain("assayBatchSpoiled");
    expect(pool(s).pending).toEqual([]);
    const verified = s.research.STEROIDS!;
    expect(verified).toBe(MARKS[0]! - 2);
    expect(assayDue(pool(s), R.progress, MARKS, RESEARCH_COMPLETE)).toBe(false);
    s = act(s, "p1", research());
    expect(s.research.STEROIDS).toBeGreaterThanOrEqual(MARKS[0]!);
    expect(keys(s, "p1").filter((k) => k === "assayBatch")).toHaveLength(1);
  });

  it("completes only at the 100% assay that leaves it at 100, and never lets verified progress fall", () => {
    let s = game(0);
    s.players[0]!.role = "mush";
    stockLab(s, "LABORATORY", "MYCO_ALARM");
    setProgress(s, { research: "MYCO_ALARM" }, RESEARCH_COMPLETE - 1);
    // Not past 75 yet, so the seed token counts as verified at 99: the next sample triggers the 100% assay.
    s = act(s, "p0", spoil("MYCO_ALARM"));
    expect(s.research.MYCO_ALARM).toBe(RESEARCH_COMPLETE - 1);
    expect(keys(s, "p1")).not.toContain("researchCompleted");
    expect(s.items.filter((i) => i.type === "myco_alarm")).toHaveLength(0);
    s = act(s, "p1", research("MYCO_ALARM"));
    expect(s.research.MYCO_ALARM).toBe(RESEARCH_COMPLETE);
    expect(keys(s, "p1")).toContain("researchCompleted");
    expect(viewFor(s, "p1").log.find((e) => e.key === "researchCompleted")?.params).toEqual({ research: "MYCO_ALARM" });
  });

  it("never lets verified progress fall over random contributions, spoils and contaminations", () => {
    for (let seed = 1; seed <= 20; seed++) {
      let s = game(0.3, seed);
      s.players[0]!.role = "mush";
      s.players[0]!.mushSkills = ["sapper"];
      let last = 0;
      for (let step = 0; step < 40 && (s.research.STEROIDS ?? 0) < RESEARCH_COMPLETE; step++) {
        const who = `p${step % 4}`;
        const a = who === "p0" ? [spoil(), contam(), research()][step % 3]! : research();
        const r = applyAction(Object.assign(s, { players: s.players.map((p) => ({ ...p, ap: 12, statuses: [] })) }), who, a);
        if (r.ok) s = r.state;
        expect(s.research.STEROIDS ?? 0).toBeGreaterThanOrEqual(last);
        last = s.research.STEROIDS ?? 0;
      }
    }
  });

  it("writes the same assay line for noise and for contamination", () => {
    // The line is built only from what runAssay returns, which is the same whatever spoiled the sample.
    const viaContamination = runAssay(game(0), { tokens: [], pending: [sample("p1", "p0"), sample("p2")], batches: [] }, 0);
    const noisy = game(1);
    const viaNoise = runAssay(noisy, { tokens: [], pending: [sample("p1"), sample("p2")], batches: [] }, 0.5);
    // Find a seed where noise spoils p1's sample only.
    for (let seed = 0; JSON.stringify(viaNoise) !== JSON.stringify(viaContamination); seed++) {
      noisy.rng = seed;
      Object.assign(viaNoise, runAssay(noisy, { tokens: [], pending: [sample("p1"), sample("p2")], batches: [] }, 0.5));
    }
    expect(viaNoise).toEqual(viaContamination);
    // And the line reports the batch (#722): what it added and how many spoiled, naming nobody.
    let s = game(1);
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 1);
    s = act(s, "p1", research());
    const line = viewFor(s, "p2").log.find((e) => e.key.startsWith("assay"));
    expect(line).toMatchObject({ key: "assayBatchSpoiled", params: { research: "STEROIDS", percent: 0, count: 1 } });
  });

  it("shows the assay line only in the lab", () => {
    let s = game(0);
    s.players[3]!.room = "REFECTORY";
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 1);
    s = act(s, "p1", research());
    expect(keys(s, "p2")).toContain("assayBatch");
    expect(keys(s, "p3")).not.toContain("assayBatch");
  });
});

describe("own spoil", () => {
  it("is offered only to Mush, beside Participate", () => {
    const s = game();
    s.players[0]!.role = "mush";
    expect(offered(s, "p0")).toContainEqual(spoil());
    expect(offered(s, "p1")).not.toContainEqual(spoil());
    expect(offered(s, "p1")).toContainEqual(research());
    s.players[1]!.ap = 12;
    expect(applyAction(s, "p1", spoil()).ok).toBe(false);
  });

  it("looks exactly like an honest contribution to everyone else until the assay, except in its own history", () => {
    const base = game();
    base.players[0]!.role = "mush";
    base.players[0]!.ap = 12;
    const honest = mustApply(clone(base), "p0", research());
    const spoiled = mustApply(clone(base), "p0", spoil());
    for (const id of ["p1", "p2", "p3"]) expect(viewFor(spoiled, id)).toEqual(viewFor(honest, id));
    expect(honest.players[0]!.history.at(-1)).toBe("research");
    expect(spoiled.players[0]!.history.at(-1)).toBe("spoil_research");
    expect(spoiled.players[0]!.ap).toBe(honest.players[0]!.ap);
    expect(pool(spoiled).pending[0]!.contaminatedBy).toBe("p0");
  });
});

describe("Saboteur's Contaminate", () => {
  /** A Saboteur in p0's seat; only a 100% mark unless `marks` says otherwise, so samples stay pending. */
  function sapper(marks = [RESEARCH_COMPLETE]) {
    const s = game(0, 7, marks);
    s.players[0]!.role = "mush";
    s.players[0]!.mushSkills = ["sapper"];
    return s;
  }

  it("is offered to a Saboteur only, when someone else has a pending sample", () => {
    let s = sapper();
    expect(offered(s, "p0")).not.toContainEqual(contam());
    s = act(s, "p0", research());
    expect(offered(s, "p0")).not.toContainEqual(contam());
    s = act(s, "p1", research());
    expect(offered(s, "p0")).toContainEqual(contam());
    expect(offered(s, "p1")).not.toContainEqual(contam());
    s.players[0]!.ap = 12;
    const before = s.players[0]!.ap;
    s = mustApply(s, "p0", contam());
    expect(s.players[0]!.ap).toBe(before - R.contaminate.cost.ap);
  });

  it("hits a sample of the contributor with the fewest samples, never its own, another Mush's included", () => {
    let s = sapper();
    s.players[2]!.role = "mush";
    s = act(s, "p1", research());
    s = act(s, "p1", research());
    s = act(s, "p2", research());
    s = act(s, "p0", research());
    s = act(s, "p0", contam());
    expect(pool(s).pending.map((x) => x.contaminatedBy)).toEqual([undefined, undefined, "p0", undefined]);
    // The next least is p1, then nothing is left but its own.
    s = act(s, "p0", contam());
    expect(pool(s).pending.filter((x) => x.contaminatedBy === "p0").map((x) => x.by)).toEqual(["p1", "p2"]);
    s = act(s, "p0", contam());
    expect(pool(s).pending.filter((x) => x.contaminatedBy === "p0").map((x) => x.by)).toEqual(["p1", "p1", "p2"]);
  });

  it("counts only pending samples, and breaks a tie with the seeded RNG", () => {
    // p2 and p3 have more verified samples than p1, but only the pending ones count (#721).
    const p: ResearchPool = { tokens: [sample("p2"), sample("p2"), sample("p3"), sample("p3")], pending: [sample("p1"), sample("p1"), sample("p2"), sample("p3")], batches: [] };
    expect(contaminationCandidates(p, "p0").map((x) => x.by)).toEqual(["p2", "p3"]);
    const hit = (seed: number) => {
      const s = game(0);
      s.rng = seed;
      const q = structuredClone(p);
      contaminate(s, q, "p0");
      return q.pending.findIndex((x) => x.contaminatedBy === "p0");
    };
    const picks = new Set(Array.from({ length: 30 }, (_, i) => hit(i)));
    expect(picks).toEqual(new Set([2, 3]));
    expect(hit(5)).toBe(hit(5));
  });

  it("changes nothing anyone else sees before the assay", () => {
    let s = sapper();
    s = act(s, "p1", research());
    s.players[0]!.ap = 12;
    const after = mustApply(clone(s), "p0", contam());
    for (const id of ["p1", "p2", "p3"]) expect(viewFor(after, id)).toEqual(viewFor(s, id));
    expect(pool(after).pending[0]!.contaminatedBy).toBe("p0");
  });

  it("stays offered and does nothing when every other pending sample is already contaminated, so it never reveals an own spoil", () => {
    let s = sapper();
    s.players[1]!.role = "mush";
    s = act(s, "p1", spoil());
    expect(offered(s, "p0")).toContainEqual(contam());
    const after = act(clone(s), "p0", contam());
    expect(pool(after).pending).toEqual(pool(s).pending);
    expect(viewFor(after, "p0").log.at(-1)?.key).toBe("contaminated");
  });

  it("makes the contaminated sample spoil at the assay", () => {
    let s = sapper(MARKS);
    // Low enough that p1's sample can't reach the mark even with the best roll (relay.ts gives rolls to slots).
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 20);
    s = act(s, "p1", research());
    s = act(s, "p0", contam());
    s = act(s, "p2", research());
    s = act(s, "p2", research());
    const line = viewFor(s, "p3").log.find((e) => e.key.startsWith("assay"));
    expect(line?.key).toBe("assayBatchSpoiled");
    expect(line?.params?.count).toBe(1);
    // The batch's popover names whose sample spoiled, never why.
    const batch = viewFor(s, "p3").relay.research.STEROIDS!.batches!.find((b) => b.number === 1)!;
    expect(batch.spoiled).toEqual([{ by: "p1" }]);
  });
});

describe("assay batches (#721)", () => {
  const cfg: RelayProgressConfig = { rate: 6, mod: 10, skillBoost: 0, relayPenalty: 2 };
  const inBatch = (batch: number, ...by: PlayerId[]): Sample[] => by.map((b) => ({ ...sample(b), batch }));
  const batchRecord = { cycle: 1, spoiled: [] };

  it("scores a lone player's samples 6, 4, 2, 0, short of the first mark until someone else adds one", () => {
    const p: ResearchPool = { tokens: [], pending: [sample("p1"), sample("p1"), sample("p1"), sample("p1"), sample("p1")], batches: [] };
    expect(researchProgress(p, cfg, 100)).toEqual({ verified: 0, pending: 12 });
    expect(assayDue(p, cfg, MARKS, 100)).toBe(false);
  });

  it("keeps verified samples from breaking up a lone player's pending run", () => {
    const p: ResearchPool = { tokens: inBatch(1, "p2", "p3", "p2", "p3"), pending: [sample("p1"), sample("p1"), sample("p1")], batches: [batchRecord] };
    expect(researchProgress(p, cfg, 100)).toEqual({ verified: 24, pending: 6 + 4 + 2 });
  });

  it("starts each batch fresh: a run doesn't carry across the boundary", () => {
    // p1 made the last sample of batch 1; their first sample in the new batch takes no penalty.
    const p: ResearchPool = { tokens: inBatch(1, "p2", "p1", "p1"), pending: [sample("p1")], batches: [batchRecord] };
    expect(researchProgress(p, cfg, 100).pending).toBe(6);
  });

  it("fixes a batch's value when its assay ends", () => {
    const s = game(0);
    const p: ResearchPool = { tokens: [], pending: [sample("p1"), sample("p2"), sample("p1")], batches: [] };
    runAssay(s, p, 0);
    const before = verifiedValues(p, cfg, 100);
    expect(before.verified).toBe(18);
    for (const by of ["p2", "p3", "p1", "p2"]) {
      p.pending.push(sample(by));
      expect(verifiedValues(p, cfg, 100)).toEqual(before);
    }
    runAssay(s, p, 0);
    expect(verifiedValues(p, cfg, 100).values.slice(0, 3)).toEqual(before.values);
    expect(p.tokens.map((t) => t.batch)).toEqual([1, 1, 1, 2, 2, 2, 2]);
  });

  it("records a batch worth 0 when every sample spoils, and numbers the next one after it", () => {
    const s = game(1);
    s.cycle = 5;
    const p: ResearchPool = { tokens: [], pending: [sample("p1"), sample("p2", "p0")], batches: [] };
    runAssay(s, p, 1);
    expect(p.batches).toEqual([{ cycle: 5, spoiled: [{ by: "p1" }, { by: "p2" }] }]);
    expect(researchProgress(p, cfg, 100)).toEqual({ verified: 0, pending: 0 });
    p.pending.push(sample("p3"));
    runAssay(s, p, 0);
    expect(p.tokens).toEqual([{ ...sample("p3"), batch: 2 }]);
  });

  it("never lowers verified progress, nor pending progress when a sample is added, across random assays and spoils", () => {
    const s = game(R.spoilChance, 11);
    const p: ResearchPool = { tokens: [], pending: [], batches: [] };
    let verified = 0;
    for (let i = 0; i < 300; i++) {
      const pick = (s.rng >>> 0) % 4;
      const before = researchProgress(p, cfg, 100);
      p.pending.push({ by: `p${pick}`, base: 2 + ((i * 7) % 9), roll: ((i * 37) % 100) / 100, ...(i % 11 === 0 && { contaminatedBy: "p0" }) });
      const after = researchProgress(p, cfg, 100);
      expect(after.verified).toBe(before.verified);
      expect(after.verified + after.pending).toBeGreaterThanOrEqual(before.verified + before.pending);
      if (i % 5 === 4) {
        runAssay(s, p, R.spoilChance);
        const now = researchProgress(p, cfg, 100).verified;
        expect(now).toBeGreaterThanOrEqual(verified);
        verified = now;
      }
    }
  });

  it("reads an older game's verified samples as one batch, with its progress unchanged", () => {
    const tokens = [sample("p1"), sample("p1"), sample("p2"), sample("p1"), sample("p1")];
    const old = { tokens, pending: [sample("p3")] } as Partial<ResearchPool>;
    const p = normalizeResearchPool(structuredClone(old));
    expect(p.batches).toEqual([]);
    expect(researchProgress(p, cfg, 100).verified).toBe(poolProgress({ tokens }, cfg, 100).progress);
    // The next assay is batch 1, its own batch.
    runAssay(game(0), p, 0);
    expect(p.tokens.at(-1)?.batch).toBe(1);
  });

  it("shows each verified sample's value in its own batch, and the gain and waiting from the pending samples alone", () => {
    const s = game(0);
    const config = researchProgressConfig(R.progress, "STEROIDS");
    s.relay.research.STEROIDS = { tokens: inBatch(1, "p1", "p2", "p1"), pending: [sample("p0"), sample("p0")], batches: [batchRecord] };
    const p = s.relay.research.STEROIDS;
    const view = viewFor(s, "p0").relay.research.STEROIDS!;
    const verified = verifiedValues(p, config, RESEARCH_COMPLETE);
    const pending = poolProgress({ tokens: p.pending }, config, RESEARCH_COMPLETE - verified.verified);
    // Two samples in a row by the same player: the second one takes the penalty.
    expect(pending.tokens.map((t) => t.penalty > 0)).toEqual([false, true]);
    expect(view.tokens).toEqual([
      { by: "p0", value: pending.tokens[0]!.value, pending: true },
      { by: "p0", value: pending.tokens[1]!.value, pending: true, penalty: pending.tokens[1]!.penalty },
    ]);
    expect(view.batches!.flatMap((b) => b.tokens.map((t) => t.value))).toEqual(verified.values);
    expect(view.waiting).toBe(pending.waiting);
    expect(view.pending).toBe(pending.progress);
    expect(view.gain).toEqual(contributionGain({ tokens: p.pending }, config, s.players[0]!, RESEARCH_SKILLS, RESEARCH_COMPLETE - verified.verified));
  });
});

describe("research batches in the lab view (#722)", () => {
  const cfg = researchProgressConfig(R.progress, "STEROIDS");
  const batchView = (s: GameState, id: PlayerId = "p2") => viewFor(s, id).relay.research.STEROIDS!.batches!;

  it("adds the batches' percentages up to verified progress and agrees with each assay line, over random play", () => {
    let checked = 0;
    for (let seed = 1; seed <= 10; seed++) {
      let s = game(0.3, seed);
      s.players[0]!.role = "mush";
      s.players[0]!.mushSkills = ["sapper"];
      // Stops past the last mark below 100, since a completed research leaves the lab's view.
      for (let step = 0; step < 60 && (s.research.STEROIDS ?? 0) < MARKS.at(-2)!; step++) {
        const who = `p${(step + (step >> 3)) % 4}`;
        const a = who === "p0" ? [spoil(), contam(), research()][step % 3]! : research();
        const r = applyAction(Object.assign(s, { players: s.players.map((p) => ({ ...p, ap: 12, statuses: [] })) }), who, a);
        if (r.ok) s = r.state;
      }
      const batches = batchView(s);
      expect(batches.reduce((n, b) => n + b.percent, 0)).toBe(s.research.STEROIDS ?? 0);
      const lines = viewFor(s, "p2").log.filter((e) => e.key === "assayBatch" || e.key === "assayBatchSpoiled");
      expect(lines.map((e) => e.params?.percent)).toEqual(batches.map((b) => b.percent));
      expect(lines.map((e) => e.params?.count ?? 0)).toEqual(batches.map((b) => b.spoiled.length));
      if (batches.length > 1) checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it("caps the last batch so the batches never add up past 100", () => {
    const s = game(0);
    const big = (by: PlayerId, batch: number): Sample => ({ by, base: 40, roll: 0, batch });
    s.relay.research.STEROIDS = { tokens: [big("p1", 1), big("p2", 1), big("p1", 2), big("p2", 2)], pending: [], batches: [{ cycle: 1, spoiled: [] }, { cycle: 2, spoiled: [] }] };
    expect(batchView(s).map((b) => b.percent)).toEqual([80, 20]);
  });

  it("keeps an assay where every sample spoiled as a 0% batch with its date and its spoiled samples, naming no reason", () => {
    let s = game(1);
    s.cycle = s.config.cyclesPerDay + 3;
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 1);
    s = act(s, "p1", research());
    const batch = batchView(s).at(-1)!;
    expect(batch).toEqual({ number: 1, at: { day: 2, cycle: 3 }, percent: 0, tokens: [], spoiled: [{ by: "p1" }] });
  });

  it("shows an older game's verified samples as batch 0, with no date and no spoil record", () => {
    const s = game(0);
    s.relay.research.STEROIDS = normalizeResearchPool({ tokens: [sample("p1"), sample("p2")], pending: [] } as Partial<ResearchPool>);
    expect(batchView(s)).toEqual([{ number: 0, percent: poolProgress({ tokens: [sample("p1"), sample("p2")] }, cfg, 100).progress, tokens: [{ by: "p1", value: 6 }, { by: "p2", value: 6 }], spoiled: [] }]);
  });

  it("gives each sample its relay penalty in its own arrangement, and none when it has none", () => {
    const s = game(0);
    const run = (by: PlayerId, batch?: number): Sample => ({ ...sample(by), ...(batch && { batch }) });
    s.relay.research.STEROIDS = { tokens: [run("p1", 1), run("p1", 1), run("p1", 1)], pending: [sample("p2"), sample("p2"), sample("p3")], batches: [{ cycle: 1, spoiled: [] }] };
    const view = viewFor(s, "p2").relay.research.STEROIDS!;
    expect(view.batches![0]!.tokens.map((t) => t.penalty)).toEqual([undefined, cfg.relayPenalty, 2 * cfg.relayPenalty]);
    expect(view.tokens.map((t) => t.penalty)).toEqual([undefined, undefined, undefined]);
  });

  it("sends no roll, base or contamination with any sample", () => {
    let s = game(0, 7, MARKS);
    s.players[0]!.role = "mush";
    s.players[0]!.mushSkills = ["sapper"];
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 20);
    s = act(s, "p1", research());
    s = act(s, "p0", contam());
    s = act(s, "p2", research());
    s = act(s, "p2", research());
    s = act(s, "p3", research());
    const view = viewFor(s, "p3").relay.research.STEROIDS!;
    for (const b of view.batches!) {
      for (const t of b.tokens) expect(Object.keys(t).sort()).toEqual(Object.keys(t).filter((k) => ["by", "value", "penalty"].includes(k)).sort());
      for (const sp of b.spoiled) expect(Object.keys(sp)).toEqual(["by"]);
    }
    for (const t of view.tokens) expect(Object.keys(t).every((k) => ["by", "value", "penalty", "pending", "day"].includes(k))).toBe(true);
  });

  it("goes only to the living in the lab", () => {
    let s = game(0);
    s.players[3]!.room = "REFECTORY";
    setProgress(s, { research: "STEROIDS" }, MARKS[0]! - 1);
    s = act(s, "p1", research());
    expect(batchView(s, "p2").length).toBeGreaterThan(0);
    expect(viewFor(s, "p3").relay.research).toEqual({});
  });
});
