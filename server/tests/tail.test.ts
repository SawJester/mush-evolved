import { afterEach, describe, expect, it, vi } from "vitest";
import tail, { entries, MAX_TEXT, parseLine, pushBody, type TailEnv } from "../src/tail.ts";

afterEach(() => vi.restoreAllMocks());

const log = (level: string, message: unknown, timestamp = 1000): TraceLog => ({ level, message, timestamp });
const json = (value: object) => [JSON.stringify(value)];

function item(over: Partial<TraceItem> = {}): TraceItem {
  return {
    event: { request: { url: "https://x/parties/game-room/abc?token=secret", method: "GET", headers: { "cf-connecting-ip": "203.0.113.9" }, cf: {} } },
    eventTimestamp: 500,
    logs: [],
    exceptions: [],
    diagnosticsChannelEvents: [],
    scriptName: "mush2-server-staging",
    outcome: "ok",
    executionModel: "durableObject",
    truncated: false,
    cpuTime: 1,
    wallTime: 1,
    ...over,
  } as unknown as TraceItem;
}

const ENV: TailEnv = { LOKI_URL: "https://loki.test/push", DEPLOYMENT: "staging", GRAFANA_USER: "42", GRAFANA_TOKEN: "tok" };

describe("tail: parseLine", () => {
  it("keeps a log.ts line's level, event and whitelisted fields", () => {
    const line = { level: "error", event: "persist_failed", roomId: "r1", seat: "p3", kind: "move", attempt: 2, errorName: "Error", message: "D1 down" };
    expect(parseLine(log("error", json(line)))).toEqual(line);
    expect(parseLine(log("warn", json({ level: "warn", event: "kick_failed", code: "not_found" })))).toEqual({ level: "warn", event: "kick_failed", code: "not_found" });
  });

  it("drops keys outside LogFields and fields of the wrong type", () => {
    const line = { level: "error", event: "message_failed", roomId: "r1", ip: "203.0.113.9", url: "https://x/?token=t", accountId: "acc", headers: { a: 1 }, stack: "at x", seat: 7, attempt: "2", status: Number.NaN };
    expect(parseLine(log("error", json(line)))).toEqual({ level: "error", event: "message_failed", roomId: "r1" });
  });

  it("cuts every string, message included, to MAX_TEXT characters", () => {
    const line = parseLine(log("error", json({ level: "error", event: "persist_failed", message: "x".repeat(5000), roomId: "y".repeat(500) })));
    expect(line?.message).toHaveLength(MAX_TEXT);
    expect(line?.roomId).toHaveLength(MAX_TEXT);
  });

  it("ignores other levels, unknown events, plain text and lines whose level disagrees", () => {
    expect(parseLine(log("log", json({ level: "error", event: "persist_failed" })))).toBeNull();
    expect(parseLine(log("info", json({ level: "info", event: "persist_failed" })))).toBeNull();
    expect(parseLine(log("error", json({ level: "error", event: "player_said", message: "hi" })))).toBeNull();
    expect(parseLine(log("error", json({ level: "warn", event: "persist_failed" })))).toBeNull();
    expect(parseLine(log("error", ["Uncaught TypeError at https://x/?token=t from 203.0.113.9"]))).toBeNull();
    expect(parseLine(log("error", [JSON.stringify({ level: "error", event: "persist_failed" }), "extra"]))).toBeNull();
    expect(parseLine(log("error", ["{not json"]))).toBeNull();
    expect(parseLine(log("error", ["[1,2]"]))).toBeNull();
  });

  it("accepts the line as a bare string too", () => {
    expect(parseLine(log("warn", JSON.stringify({ level: "warn", event: "retire_failed" })))).toEqual({ level: "warn", event: "retire_failed" });
  });
});

describe("tail: entries", () => {
  it("forwards nothing from a quiet invocation", () => {
    expect(entries([item(), item({ logs: [log("log", ["hello"])] })])).toEqual([]);
  });

  it("forwards an exception's name and entrypoint only, never its message or stack", () => {
    const out = entries([item({ entrypoint: "GameRoom", exceptions: [{ name: "TypeError", message: "Cannot read role of p3 at 203.0.113.9", stack: "TypeError: …\n at x", timestamp: 7 }] })]);
    expect(out).toEqual([{ level: "error", time: 7, line: { event: "uncaught_exception", errorName: "TypeError", entrypoint: "GameRoom" } }]);
    expect(JSON.stringify(out)).not.toMatch(/203\.0\.113|role|stack|token/);
  });

  it("replaces a name or entrypoint that isn't an identifier", () => {
    const out = entries([item({ entrypoint: "x y", exceptions: [{ name: "Error: secret text", message: "", timestamp: 1 }] })]);
    expect(out[0]?.line).toEqual({ event: "uncaught_exception", errorName: "unknown", entrypoint: "unknown" });
    expect(entries([item({ exceptions: [{ name: "Error", message: "", timestamp: 1 }] })])[0]?.line.entrypoint).toBe("default");
  });

  it("sends a heartbeat for each cron run, whatever its outcome", () => {
    const cron = { cron: "17 4 * * *", scheduledTime: 1 } as TraceItemScheduledEventInfo;
    expect(entries([item({ event: cron, eventTimestamp: 9 })])).toEqual([{ level: "info", time: 9, line: { event: "heartbeat", outcome: "ok" } }]);
    expect(entries([item({ event: cron, outcome: "exception" })])[0]?.line.outcome).toBe("exception");
  });

  it("notes an invocation whose logs Cloudflare cut", () => {
    expect(entries([item({ entrypoint: "GameRoom", truncated: true })])).toEqual([{ level: "warn", time: 500, line: { event: "logs_truncated", entrypoint: "GameRoom" } }]);
  });

  it("never carries the request's URL, IP or headers", () => {
    const out = entries([item({ logs: [log("error", json({ level: "error", event: "message_failed", roomId: "r1" }))] })]);
    expect(out).toEqual([{ level: "error", time: 1000, line: { event: "message_failed", roomId: "r1" } }]);
    expect(JSON.stringify(out)).not.toMatch(/token|203\.0\.113|parties/);
  });
});

describe("tail: push", () => {
  it("groups by level into labelled streams with nanosecond timestamps", () => {
    const body = JSON.parse(pushBody([
      { level: "error", time: 1500, line: { event: "persist_failed" } },
      { level: "warn", time: 1600, line: { event: "kick_failed" } },
      { level: "error", time: 1700, line: { event: "test_error", attempt: 1 } },
    ], "staging"));
    expect(body).toEqual({
      streams: [
        { stream: { service: "mush2", env: "staging", level: "error" }, values: [["1500000000", '{"event":"persist_failed"}'], ["1700000000", '{"event":"test_error","attempt":1}']] },
        { stream: { service: "mush2", env: "staging", level: "warn" }, values: [["1600000000", '{"event":"kick_failed"}']] },
      ],
    });
  });

  it("posts with basic auth when something is left, and not at all otherwise", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
    const ctx = {} as ExecutionContext;
    await tail.tail([item()], ENV, ctx);
    expect(fetch).not.toHaveBeenCalled();
    await tail.tail([item({ exceptions: [{ name: "Error", message: "m", timestamp: 1 }] })], ENV, ctx);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ENV.LOKI_URL);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa("42:tok")}`);
  });

  it("sends nothing without its secrets, and throws when Loki refuses", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 401 }));
    const failing = [item({ exceptions: [{ name: "Error", message: "m", timestamp: 1 }] })];
    await tail.tail(failing, { ...ENV, GRAFANA_TOKEN: undefined }, {} as ExecutionContext);
    expect(fetch).not.toHaveBeenCalled();
    await expect(tail.tail(failing, ENV, {} as ExecutionContext)).rejects.toThrow("401");
  });
});
