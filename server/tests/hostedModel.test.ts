import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SqlDatabase } from "../src/accountStore.ts";
import { HOSTED_MODEL, HostedUsageStore, hostedModelFor, neuronsFor, WorkersAiModel, worstCaseNeurons, type AiRunner } from "../src/hostedModel.ts";
import { HostedModelOff, ModelError, ModelGate, type ChatTurn } from "../src/model.ts";
import { migratedDatabase } from "./sqliteD1.ts";

// Every test here uses a fake model: nothing reaches Workers AI.

const DAY = "2026-12-29";
const NOON = Date.UTC(2026, 11, 29, 12);
const NEXT_DAY = Date.UTC(2026, 11, 30);
const turns: ChatTurn[] = [{ role: "user", content: "secret prompt" }];
const worst = worstCaseNeurons(turns);
const live = () => new AbortController().signal;

const usedOn = async (db: SqlDatabase, day = DAY) =>
  (await db.prepare("SELECT neurons FROM hosted_model_usage WHERE day = ?").bind(day).first<{ neurons: number }>())?.neurons ?? 0;
const answers = (response: unknown = "GOAL: 1") => vi.fn<AiRunner["run"]>(async () => ({ response, usage: { prompt_tokens: 1000, completion_tokens: 10 } }));
const fails = (message: string) => vi.fn<AiRunner["run"]>(async () => Promise.reject(new Error(message)));
const modelOn = (db: SqlDatabase, run: AiRunner["run"], cap = 8000) => new WorkersAiModel({ run }, new HostedUsageStore(db), cap);
const gateOn = (hosted: WorkersAiModel, budget = 100) => new ModelGate(null, { budget, maxInFlight: 2, timeoutMs: 1000, hosted });

beforeEach(() => {
  vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("hostedModelFor", () => {
  const db = migratedDatabase();
  const env = { DEPLOYMENT: "test", AI: { run: answers() }, HOSTED_MODEL_DAILY_NEURONS: "8000", DB: db };

  it("is there only on the test deployment, even with the binding and the setting copied elsewhere", () => {
    expect(hostedModelFor(env)).not.toBeNull();
    for (const DEPLOYMENT of ["staging", "production", "dev", undefined]) expect(hostedModelFor({ ...env, DEPLOYMENT })).toBeNull();
  });

  it("needs the binding, and a cap below the free allocation", () => {
    expect(hostedModelFor({ ...env, AI: undefined })).toBeNull();
    for (const HOSTED_MODEL_DAILY_NEURONS of [undefined, "", "0", "-5", "lots", "10000"]) {
      expect(hostedModelFor({ ...env, HOSTED_MODEL_DAILY_NEURONS }), String(HOSTED_MODEL_DAILY_NEURONS)).toBeNull();
    }
  });

  it("matches wrangler.jsonc: only env.test has an AI binding and a cap", () => {
    const text = readFileSync(resolve(import.meta.dirname, "../wrangler.jsonc"), "utf8");
    interface Settings {
      ai?: { binding: string };
      vars: Record<string, string>;
    }
    // Whole-line comments are the only ones in the file.
    const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, "")) as Settings & { env: Record<string, Settings> };
    const hosted = ({ ai, vars }: Settings) => hostedModelFor({ ...vars, AI: ai && {}, DB: db }) !== null;
    expect(hosted(config.env.test!)).toBe(true);
    for (const other of [config, config.env.staging!, config.env.production!]) {
      expect(hosted(other)).toBe(false);
      expect(other.ai).toBeUndefined();
      expect(other.vars.HOSTED_MODEL_DAILY_NEURONS).toBeUndefined();
    }
  });
});

describe("the daily cap", () => {
  it("counts what a call really cost, and asks Llama 3.3", async () => {
    const db = migratedDatabase();
    const run = answers();
    expect(await modelOn(db, run).complete(turns, live())).toBe("GOAL: 1");
    expect(run.mock.calls[0]![0]).toBe(HOSTED_MODEL);
    expect(await usedOn(db)).toBe(neuronsFor(1000, 10));
  });

  it("isn't passed by simultaneous calls from different games", async () => {
    const db = migratedDatabase();
    const cap = worst * 3 + 1;
    let answer!: () => void;
    const held = new Promise<void>((done) => (answer = done));
    const run = vi.fn<AiRunner["run"]>(async () => {
      await held;
      return { response: "ok" };
    });
    const calls = Array.from({ length: 10 }, () => modelOn(db, run, cap).complete(turns, live()));
    const settled = Promise.allSettled(calls);
    answer();
    const results = await settled;
    expect(run).toHaveBeenCalledTimes(3);
    expect(results.filter((r) => r.status === "rejected" && r.reason instanceof HostedModelOff)).toHaveLength(7);
    expect(await usedOn(db)).toBeLessThanOrEqual(cap);
  });

  it("isn't refilled by a restart, and is by the next UTC day", async () => {
    const db = migratedDatabase();
    const run = vi.fn<AiRunner["run"]>(async () => ({ response: "ok" }));
    await modelOn(db, run, worst).complete(turns, live());
    // A new adapter on the same database, as after a restart or a deploy.
    const restarted = modelOn(db, run, worst);
    await expect(restarted.complete(turns, live())).rejects.toMatchObject({ until: NOON + 60_000 });
    vi.setSystemTime(NOON + 60_000);
    await expect(restarted.complete(turns, live())).rejects.toMatchObject({ until: NEXT_DAY });
    vi.setSystemTime(NEXT_DAY);
    expect(await restarted.complete(turns, live())).toBe("ok");
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("turns off for a minute, not the day, while calls under way hold the space", async () => {
    const db = migratedDatabase();
    let answer!: () => void;
    const held = new Promise<void>((done) => (answer = done));
    const slow = vi.fn<AiRunner["run"]>(async () => {
      await held;
      return { response: "ok", usage: { prompt_tokens: 1, completion_tokens: 1 } };
    });
    const underWay = modelOn(db, slow, worst + 1).complete(turns, live());
    const other = modelOn(db, answers(), worst + 1);
    // Two refused at once are one refusal, not a second one after waiting.
    const refused = await Promise.allSettled([other.complete(turns, live()), other.complete(turns, live())]);
    for (const r of refused) expect(r).toMatchObject({ status: "rejected", reason: { until: NOON + 60_000 } });
    answer();
    await underWay;
    vi.setSystemTime(NOON + 60_000);
    expect(await other.complete(turns, live())).toBe("GOAL: 1");
  });

  it("gives back a call Workers AI refused", async () => {
    const db = migratedDatabase();
    await expect(modelOn(db, fails("5007: No such model")).complete(turns, live())).rejects.toMatchObject({ until: NEXT_DAY });
    expect(await usedOn(db)).toBe(0);
  });

  it("makes no call when the usage can't be recorded, and tries again a minute later", async () => {
    const broken: SqlDatabase = {
      prepare: () => {
        throw new Error("D1 is down");
      },
      batch: async () => [],
    };
    const run = answers();
    await expect(modelOn(broken, run).complete(turns, live())).rejects.toMatchObject({ until: NOON + 60_000 });
    expect(run).not.toHaveBeenCalled();
  });

  it("keeps a timed-out call counted, and gives back one turned away for capacity", async () => {
    const timedOut = migratedDatabase();
    await expect(modelOn(timedOut, fails("network lost")).complete(turns, live())).rejects.toBeInstanceOf(ModelError);
    expect(await usedOn(timedOut)).toBe(worst);
    const busy = migratedDatabase();
    await expect(modelOn(busy, fails("3040: Capacity temporarily exceeded")).complete(turns, live())).rejects.toBeInstanceOf(ModelError);
    expect(await usedOn(busy)).toBe(0);
  });

  it("stops every game for the day once Workers AI says its allocation is spent", async () => {
    const db = migratedDatabase();
    await expect(modelOn(db, fails("3036: You have used up your daily free allocation")).complete(turns, live())).rejects.toMatchObject({ until: NEXT_DAY });
    const run = answers();
    await expect(modelOn(db, run).complete(turns, live())).rejects.toBeInstanceOf(HostedModelOff);
    expect(run).not.toHaveBeenCalled();
    vi.setSystemTime(NEXT_DAY);
    expect(await modelOn(db, run).complete(turns, live())).toBe("GOAL: 1");
  });

  it("reads a reply Workers AI parsed as a number, and an unusable one as empty", async () => {
    expect(await modelOn(migratedDatabase(), answers(3)).complete(turns, live())).toBe("3");
    expect(await modelOn(migratedDatabase(), answers({ goal: 1 })).complete(turns, live())).toBe("");
  });
});

describe("ModelGate with a hosted model", () => {
  it("turns the bots scripted, without a pause, until the daily reset", async () => {
    const db = migratedDatabase();
    const run = answers();
    const gate = gateOn(modelOn(db, run, worst - 1));
    expect(gate.active).toBe(true);
    expect(await gate.ask(turns)).toBeNull();
    expect([gate.active, gate.pause]).toEqual([false, null]);
    expect(await gate.ask(turns)).toBeNull();
    expect(run).not.toHaveBeenCalled();
    vi.setSystemTime(NEXT_DAY);
    expect(gate.active).toBe(true);
  });

  it("pauses on a passing failure, as with a key", async () => {
    const gate = gateOn(modelOn(migratedDatabase(), fails("3040: Capacity temporarily exceeded")));
    await gate.ask(turns);
    expect([gate.active, gate.pause]).toEqual([true, "unavailable"]);
  });

  it("tries a failing model again with one call at a time, and lets the others through once it works", async () => {
    const db = migratedDatabase();
    let down = true;
    const run = vi.fn<AiRunner["run"]>(async () => {
      if (down) throw new Error("network lost");
      return { response: "GOAL: 1", usage: { prompt_tokens: 1, completion_tokens: 1 } };
    });
    const gate = gateOn(modelOn(db, run));
    const askAll = () => Promise.all(Array.from({ length: 8 }, () => gate.ask(turns)));
    // The two in flight fail; the six waiting for a slot aren't sent.
    expect(await askAll()).toEqual(Array(8).fill(null));
    expect(run).toHaveBeenCalledTimes(2);
    expect(await askAll()).toEqual(Array(8).fill(null));
    expect(run).toHaveBeenCalledTimes(3);
    expect(gate.pause).toBe("unavailable");
    down = false;
    expect(await askAll()).toEqual(Array(8).fill("GOAL: 1"));
    expect(gate.pause).toBeNull();
  });

  it("isn't turned off for the new day by a call that ran past midnight", async () => {
    vi.setSystemTime(NEXT_DAY - 100);
    const run = vi.fn<AiRunner["run"]>(async () => {
      vi.setSystemTime(NEXT_DAY + 100);
      throw new Error("3036: You have used up your daily free allocation");
    });
    const gate = gateOn(modelOn(migratedDatabase(), run));
    expect(await gate.ask(turns)).toBeNull();
    // Paused, so the driver asks again shortly.
    expect([gate.active, gate.pause]).toEqual([true, "unavailable"]);
    run.mockImplementation(async () => ({ response: "GOAL: 1" }));
    expect(await gate.ask(turns)).toBe("GOAL: 1");
  });

  it("goes scripted when Workers AI refuses the request for good, or the game's call budget is spent", async () => {
    const refused = gateOn(modelOn(migratedDatabase(), fails("5028: the model was deprecated")));
    await refused.ask(turns);
    expect([refused.active, refused.pause]).toEqual([false, null]);
    const spent = gateOn(modelOn(migratedDatabase(), answers()), 1);
    expect(await spent.ask(turns)).toBe("GOAL: 1");
    expect([spent.active, spent.pause]).toEqual([false, null]);
  });

  it("asks a player's key first, uncounted, and goes back to the hosted model when it is cleared", async () => {
    const db = migratedDatabase();
    const run = answers("hosted");
    const complete = vi.fn(async () => "own key");
    const gate = new ModelGate(null, { budget: 100, maxInFlight: 2, timeoutMs: 1000, complete, hosted: modelOn(db, run) });
    gate.setCredentials({ baseUrl: "https://example.test/v1", model: "m", apiKey: "k" });
    expect(await gate.ask(turns)).toBe("own key");
    expect(run).not.toHaveBeenCalled();
    expect(await usedOn(db)).toBe(0);
    gate.setCredentials(null);
    expect(await gate.ask(turns)).toBe("hosted");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("never logs the prompt, the reply or a provider's error text", async () => {
    for (const run of [answers("secret reply"), fails("5007: secret prompt"), fails("secret prompt")]) {
      await gateOn(modelOn(migratedDatabase(), run)).ask(turns);
    }
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain("hosted_model_off");
    expect(logged).not.toContain("secret");
  });
});
