// Vitest setup file for `npm run test:seeds` (#408), loaded only by `vitest.config.ts` next to it. It wraps
// `createGame` so every game a test creates gets its seed mixed with `TEST_SEED_SALT`: a test whose assertion only
// holds for its hard-coded seed fails under some salt. `startGame` and the server's rooms call `createGame` through
// the module, so they are salted too. Nothing in `shared/src` reads the env; the rules stay pure.
//
// Not covered: a test that sets `state.rng` directly, calls `shuffle`/`nextInt` with a bare number, or builds its
// state without `createGame`.
import { vi } from "vitest";

vi.mock("../../../../shared/src/rules.ts", async (importOriginal) => {
  const rules = await importOriginal<typeof import("../../../../shared/src/rules.ts")>();
  const { streamFor } = await import("../../../../shared/src/rng.ts");
  const salt = process.env.TEST_SEED_SALT;
  if (!salt) throw new Error("seedSalt/setup.ts loaded without TEST_SEED_SALT");
  const mix = (seed: number) => streamFor(seed, `salt:${salt}`);
  const createGame: typeof rules.createGame = (seats, config, seed, forcedRoles, startCycle, npcSeed, lineup) =>
    rules.createGame(seats, config, mix(seed), forcedRoles, startCycle, npcSeed === undefined ? undefined : mix(npcSeed), lineup);
  return { ...rules, createGame };
});
