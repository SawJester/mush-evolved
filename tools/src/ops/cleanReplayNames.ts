// `npm run clean-replay-names -- --env <dev|staging|production|test> [--room <id>] [--apply]` (#968, docs/ops/r2.md): takes the
// account names out of games that finished before replays stopped holding them, in their R2 chunks and in D1
// (`game_players.name`). Run once per deployment, after the code that no longer writes names is live there.
//
// Without `--apply` it only reads and reports; `--room` does one game. Each cleaned chunk is checked to rebuild to the same views before it
// replaces the old one. Safe to run again: a clean chunk is left alone. It uses the operator's own wrangler login, and
// prints room IDs, never a name or an account ID.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buffer, text } from "node:stream/consumers";
import { gunzipSync, gzipSync } from "node:zlib";
import type { ChunkEntry, ReplayIndex } from "../../../shared/src/replayChunks.ts";
import { cleanChunk, isMissingObject } from "./cleanReplays.ts";

const SERVER_DIR = resolve(import.meta.dirname, "../../../server");
const ENVS = ["dev", "staging", "production", "test"] as const;

/** Games worked on at once: each runs its own wrangler process. */
const PARALLEL = 4;

const { values } = parseArgs({ options: { env: { type: "string" }, room: { type: "string" }, apply: { type: "boolean", default: false } } });
const env = values.env as (typeof ENVS)[number] | undefined;
const room = values.room;
if (!env || !ENVS.includes(env) || (room !== undefined && !/^[A-Za-z0-9-]{1,64}$/.test(room))) {
  console.error(`Usage: npm run clean-replay-names -- --env <${ENVS.join("|")}> [--room <id>] [--apply]`);
  process.exit(1);
}
const apply = values.apply;
// The top level of wrangler.jsonc is local dev; every deployment is a named environment.
const where = env === "dev" ? ["--local"] : ["--remote", "--env", env];
const bucket = `mush2-replays-${env}`;

async function wrangler(args: string[]): Promise<{ ok: boolean; out: Buffer; err: string }> {
  const run = spawn("npx", ["wrangler", ...args], { cwd: SERVER_DIR, stdio: ["ignore", "pipe", "pipe"] });
  const exited = new Promise<number | null>((done, fail) => run.on("close", done).on("error", fail));
  const [status, out, err] = await Promise.all([exited, buffer(run.stdout), text(run.stderr)]);
  return { ok: status === 0, out, err };
}

async function query<T>(sql: string): Promise<T[]> {
  const { ok, out, err } = await wrangler(["d1", "execute", "DB", ...where, "--json", "--command", sql]);
  if (!ok) throw new Error(`D1 query failed: ${err || out.toString("utf8")}`);
  const [result] = JSON.parse(out.toString("utf8")) as { results: T[] }[];
  return result?.results ?? [];
}

/** An object's JSON, or null when it isn't there. Any other failure throws, so a network error never looks like a missing file. */
async function readJson<T>(key: string): Promise<T | null> {
  const { ok, out, err } = await wrangler(["r2", "object", "get", `${bucket}/${key}`, "--pipe", ...where]);
  if (!ok) {
    if (isMissingObject(err + out.toString("utf8"))) return null;
    throw new Error(`reading ${key} failed: ${err}`);
  }
  // Chunks come back gzipped, as stored; the index is plain JSON.
  const gzipped = out[0] === 0x1f && out[1] === 0x8b;
  return JSON.parse((gzipped ? gunzipSync(out) : out).toString("utf8")) as T;
}

const scratch = mkdtempSync(join(tmpdir(), "mush2-replays-"));

async function writeChunk(key: string, entries: readonly ChunkEntry[]): Promise<void> {
  const file = join(scratch, key.replaceAll("/", "_"));
  writeFileSync(file, gzipSync(JSON.stringify(entries)));
  const type = ["--content-type", "application/json", "--content-encoding", "gzip"];
  const { ok, err } = await wrangler(["r2", "object", "put", `${bucket}/${key}`, "--file", file, ...type, ...where]);
  if (!ok) throw new Error(`writing ${key} failed: ${err}`);
}

/** As shared/src/replayChunks.ts `replayKeys`. */
const indexKey = (roomId: string) => `replays/${roomId}/index.json`;
const chunkKey = (roomId: string, n: number) => `replays/${roomId}/chunk-${String(n).padStart(6, "0")}.json.gz`;

/** Cleans one game's chunks; returns how many held names, or null when it has no replay. */
async function cleanGame(roomId: string): Promise<number | null> {
  const index = await readJson<ReplayIndex>(indexKey(roomId));
  if (!index) return null;
  let changed = 0;
  for (let n = 0; n < index.chunks.length; n++) {
    const key = chunkKey(roomId, n);
    const entries = await readJson<ChunkEntry[]>(key);
    if (!entries) throw new Error(`${key} is missing`);
    const cleaned = cleanChunk(entries);
    if (!cleaned.changed) continue;
    if (apply) await writeChunk(key, cleaned.entries);
    changed++;
  }
  return changed;
}

const failed: string[] = [];
const total = { chunks: 0, withNames: 0, withoutReplay: 0, done: 0 };

async function countGame(id: string, games: number): Promise<void> {
  try {
    const changed = await cleanGame(id);
    if (changed === null) total.withoutReplay++;
    else if (changed > 0) total.withNames++;
    total.chunks += changed ?? 0;
  } catch (e) {
    failed.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
  }
  total.done++;
  process.stderr.write(`\r${total.done}/${games}`);
}

try {
  // `room` is checked above, so it is safe inside the SQL.
  const games = await query<{ id: string }>(`SELECT room_id AS id FROM games ${room ? `WHERE room_id = '${room}'` : ""} ORDER BY ended_at`);
  const waiting = games.map((g) => g.id);
  const worker = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) await countGame(id, games.length);
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  process.stderr.write("\n");
  console.log(`${env}: ${total.withNames} of ${games.length} games had names in ${total.chunks} chunks; ${total.withoutReplay} have no replay.`);
  const named = `name <> ''${room ? ` AND room_id = '${room}'` : ""}`;
  const [rows] = await query<{ n: number }>(`SELECT COUNT(*) AS n FROM game_players WHERE ${named}`);
  console.log(`${rows?.n ?? 0} rows in game_players had a name.`);
  if (apply) await query(`UPDATE game_players SET name = '' WHERE ${named}`);
  if (!apply) console.log("Nothing changed. Run again with --apply to clean them.");
  else if (failed.length === 0) console.log("Cleaned.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
if (failed.length > 0) {
  console.error(`${failed.length} games failed and may still hold names:\n${failed.join("\n")}`);
  process.exit(1);
}
