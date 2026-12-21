# Backfilling D1 from replays

How to fill a new `games` or `game_players` column for games recorded before the column existed. The example is migration `0018_finished_glory.sql` (each seat's final glory and the ship's cycles per day).

## Why the replay, and why a local script

- A finished room's own storage is deleted 48 hours after the game is listed and its replay is copied (`docs/ops/r2.md`), so for most old games the R2 replay is the only copy left.
- Every replay chunk starts with a full copy of the view (`FullView`, `shared/src/fullView.ts`): the whole game state except its RNG fields, including every body's `mind`, `glory`, `stats`, `role` and the resolved `config`. The final view of the last chunk is the ended state that `finishedEntry` (`server/src/gameStore.ts`) saw when it wrote the game's row.
- A migration can't read R2 and stays schema-only. A staff route would need a deploy, auth and tests for code that runs once. A local script runs through `wrangler` with your own login, reads only, and writes a `.sql` file you check before applying.

## Steps

1. Deploy the code that writes the new column, and apply its migration, so new games fill it themselves.
2. Copy the script below into a scratch file, and change the query, the value read from `view` and the `UPDATE`s for your column.
3. Run it from inside the repo checkout against `dev` first (`npm run dev`'s local D1 and bucket; apply the migration locally with `npx wrangler d1 migrations apply DB --local` in `server/`), then `staging`. It takes about 2.5 seconds a game, since it runs `wrangler` once per D1 query and R2 object.
4. Read the generated SQL and the skip counts.
5. Before applying it to production, note a Time Travel bookmark (`npx wrangler d1 time-travel info mush2-production --env production`, `docs/ops/d1-runbook.md`) so you can roll back.
6. Apply it with `npx wrangler d1 execute DB --env <env> --remote --file <file.sql>` in `server/`.

## Rules the script keeps

- **Never overwrite.** Every `UPDATE` is guarded with `... IS NULL`, so a rerun is safe and rows the live code wrote are untouched.
- **Read the raw recorded view, not `readFrame`.** Normalizing an older state shape can fill a missing field with a default (glory 0), which would write a made-up value. A game whose state predates the field is skipped and keeps NULL.
- **Seats are minds.** A game's rows are keyed by seat, which is each body's `mind` (as in `finishedEntry`). This keeps a Transfer's values with the player.
- **Match the live code's NULLs.** Staff-retired ships keep NULL glory, as `finishedEntry` writes them.
- **Plain node.** It imports only `shared/src/viewDiff.ts`, which has no imports. `viewHistory.ts` pulls in JSON that only Vite resolves, so the script repeats `rebuildHistory`'s small loop and the `replayKeys` key format itself. Check both against `shared/src/viewHistory.ts` and `shared/src/replayChunks.ts` when you reuse it (`HISTORY_VERSION` especially).
- **No accounts or names in the output.** It prints counts and the file path. The SQL holds room ids, seats and values.

## The 0018 script (glory and cycles per day)

On the local dev database (2026-12-21), it filled 36 of 61 games and 289 seats. The other 25 had no replay index.

```ts
// One-off backfill (migration 0018): fills `games.cycles_per_day` and `game_players.glory` for games recorded before
// those columns existed, from each game's R2 replay. Reads only; writes a reviewed .sql file you apply yourself.
//
//   node backfill-glory.ts --env <dev|staging|production|test> --out <file.sql>
//   then: npx wrangler d1 execute DB --env <env> --remote --file <file.sql>   (dev: --local, no --env)
//
// Run from inside the repo checkout (the script itself can live anywhere, e.g. a scratch folder); wrangler runs in server/ with your own login. `dev` reads `npm run dev`'s local D1 and bucket.

import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

// The checkout the script is run from (any directory inside it).
const REPO = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout.trim();
const SERVER_DIR = resolve(REPO, "server");
// viewDiff.ts has no imports, so plain node can load it (viewHistory.ts pulls in JSON that only Vite resolves).
const { applyDiff } = await import(resolve(REPO, "shared/src/viewDiff.ts"));
// As shared/src/replayChunks.ts `replayKeys`.
const indexKey = (roomId: string) => `replays/${roomId}/index.json`;
const chunkKey = (roomId: string, n: number) => `replays/${roomId}/chunk-${String(n).padStart(6, "0")}.json.gz`;
const HISTORY_VERSION = 1;

/** The final view of a chunk, as shared/src/viewHistory.ts `rebuildHistory` reads it (the raw recorded view). */
function lastView(steps: any[]): any {
  let view: any = null;
  for (const [i, step] of steps.entries()) {
    if ("v" in step && step.v !== HISTORY_VERSION) throw new Error(`step ${i} is history format ${step.v}`);
    if ("full" in step) {
      view = step.full;
      continue;
    }
    const base = "base" in step ? step.base : view;
    if (base === null) throw new Error(`step ${i} is a change with nothing before it`);
    view = applyDiff(base, step.diff);
  }
  return view;
}

const ENVS = ["dev", "staging", "production", "test"] as const;
const { values } = parseArgs({ options: { env: { type: "string" }, out: { type: "string" } } });
const env = values.env as (typeof ENVS)[number] | undefined;
if (!env || !ENVS.includes(env) || !values.out) {
  console.error(`Usage: node backfill-glory.ts --env <${ENVS.join("|")}> --out <file.sql>`);
  process.exit(1);
}
// The top level of wrangler.jsonc is local dev; every deployment is a named environment.
const where = env === "dev" ? ["--local"] : ["--remote", "--env", env];
const bucket = `mush2-replays-${env}`;

function wrangler(args: string[]): Buffer | null {
  const r = spawnSync("npx", ["wrangler", ...args], { cwd: SERVER_DIR, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

function query<T>(sql: string): T[] {
  const out = wrangler(["d1", "execute", "DB", ...where, "--json", "--command", sql]);
  if (!out) throw new Error(`D1 query failed: ${sql}`);
  return (JSON.parse(out.toString("utf8")) as { results: T[] }[])[0]?.results ?? [];
}

function r2Json(key: string): unknown {
  const out = wrangler(["r2", "object", "get", `${bucket}/${key}`, "--pipe", ...where]);
  if (!out || out.length === 0) return null;
  // Chunks are stored gzipped (contentEncoding: gzip) and come back as stored; the index is plain JSON.
  const text = out[0] === 0x1f && out[1] === 0x8b ? gunzipSync(out).toString("utf8") : out.toString("utf8");
  return JSON.parse(text);
}

const sqlNum = (n: number) => {
  if (!Number.isInteger(n)) throw new Error(`not an integer: ${n}`);
  return String(n);
};
const sqlStr = (s: string) => `'${s.replaceAll("'", "''")}'`;

interface GameRow {
  id: string;
  ending: string;
}
interface SeatRow {
  seat: string;
}

const games = query<GameRow>(
  "SELECT g.room_id AS id, g.ending FROM games g WHERE g.cycles_per_day IS NULL OR EXISTS (SELECT 1 FROM game_players p WHERE p.room_id = g.room_id AND p.glory IS NULL) ORDER BY g.ended_at",
);
console.log(`${env}: ${games.length} games with a NULL to fill`);

const lines: string[] = [];
const skipped = new Map<string, number>();
const skip = (why: string) => skipped.set(why, (skipped.get(why) ?? 0) + 1);
let filledGames = 0;
let filledSeats = 0;

for (const [i, g] of games.entries()) {
  process.stderr.write(`\r${i + 1}/${games.length}`);
  const index = r2Json(indexKey(g.id)) as { chunks?: unknown[] } | null;
  if (!index?.chunks?.length) {
    skip("no replay index");
    continue;
  }
  const chunk = r2Json(chunkKey(g.id, index.chunks.length - 1)) as { history: unknown }[] | null;
  if (!chunk?.length) {
    skip("last chunk missing");
    continue;
  }
  let view: any;
  try {
    // The raw recorded view, not readFrame: normalizing an older shape could fill in a default glory of 0.
    view = lastView(chunk.map((e) => e.history));
  } catch (e) {
    skip(`history unreadable (${e instanceof Error ? e.message : "error"})`);
    continue;
  }
  if (view?.phase !== "ended") {
    skip("last frame not ended");
    continue;
  }

  const stmts: string[] = [];
  const cpd = view.config?.cyclesPerDay;
  if (Number.isInteger(cpd) && cpd >= 1) {
    stmts.push(`UPDATE games SET cycles_per_day = ${sqlNum(cpd)} WHERE room_id = ${sqlStr(g.id)} AND cycles_per_day IS NULL;`);
  }

  // Glory, like stats, is the mind's: the seat is each body's `mind` (as finishedEntry). Retired ships keep NULL.
  if (g.ending !== "retired") {
    const seats = new Set(query<SeatRow>(`SELECT seat FROM game_players WHERE room_id = ${sqlStr(g.id)}`).map((r) => r.seat));
    const bodies: any[] = view.players ?? [];
    const scored = bodies.filter((b) => typeof b.mind === "string" && Number.isInteger(b.glory?.score));
    if (scored.length === 0) {
      skip("no glory in state (game predates glory)");
    } else if (scored.length !== seats.size || !scored.every((b) => seats.has(b.mind))) {
      skip("seats don't match D1");
    } else {
      for (const b of scored) {
        stmts.push(`UPDATE game_players SET glory = ${sqlNum(b.glory.score)} WHERE room_id = ${sqlStr(g.id)} AND seat = ${sqlStr(b.mind)} AND glory IS NULL;`);
      }
      filledSeats += scored.length;
    }
  }

  if (stmts.length > 0) {
    filledGames++;
    lines.push(`-- ${g.id}`, ...stmts);
  }
}
process.stderr.write("\n");

writeFileSync(values.out, `${lines.join("\n")}\n`);
console.log(`${filledGames} games (${filledSeats} seats' glory) written to ${values.out}`);
for (const [why, n] of skipped) console.log(`skipped ${n}: ${why}`);
const apply = env === "dev" ? "--local" : `--env ${env} --remote`;
console.log(`Review it, then: (cd server && npx wrangler d1 execute DB ${apply} --file ${resolve(values.out)})`);
```
