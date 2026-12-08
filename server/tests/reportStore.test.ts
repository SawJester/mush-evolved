import { MAX_REPORTS_PER_DAY, REPORT_DAY_WINDOW_MS } from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { ReportStore } from "../src/reportStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let db: SqlDatabase;
let accounts: AccountStore;
let reports: ReportStore;

async function makeAccount(name: string): Promise<string> {
  const res = await accounts.createAccount(name, "google", `sub-${name}`, 1000);
  if (!res.ok) throw new Error(`Failed to create account ${name}: ${res.reason}`);
  return res.account.id;
}

beforeEach(() => {
  db = migratedDatabase();
  accounts = new AccountStore(db);
  reports = new ReportStore(db);
});

describe("ReportStore", () => {
  it("stores player and message reports with context and target metadata", async () => {
    const r1 = await makeAccount("Reporter1");
    const r2 = await makeAccount("Reporter2");
    const target = await makeAccount("BadPlayer");

    expect(
      await reports.submit(
        {
          roomId: "room-1",
          reporterAccountId: r1,
          targetKind: "player",
          targetAccountId: target,
          targetSeat: "p1",
          reason: "cheating",
          note: "Relayed hidden info",
          cycle: 5,
        },
        10_000,
      ),
    ).toEqual({ outcome: "created" });

    expect(
      await reports.submit(
        {
          roomId: "room-1",
          reporterAccountId: r2,
          targetKind: "message",
          targetAccountId: target,
          targetSeat: "p1",
          messageId: 42,
          channel: "global",
          messageSeq: 7,
          reason: "harassment",
          note: null,
          cycle: 3,
          context: [{ id: 42, channel: "global", seq: 7, from: "p1", at: 9000, cycle: 3, text: "mean text", cited: true }],
        },
        12_000,
      ),
    ).toEqual({ outcome: "created" });

    const { results } = await db
      .prepare("SELECT target_kind, target_account_id, note, context_json FROM reports WHERE room_id = ? ORDER BY created_at DESC")
      .bind("room-1")
      .all<{ target_kind: string; target_account_id: string; note: string | null; context_json: string | null }>();
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.target_kind)).toEqual(["message", "player"]);
    expect(results.every((r) => r.target_account_id === target)).toBe(true);
    expect(JSON.parse(results[0]!.context_json!)).toHaveLength(1);
    expect(results[1]!.note).toBe("Relayed hidden info");
  });

  it("drops repeat reports without counting them toward the daily cap", async () => {
    const reporter = await makeAccount("Reporter");
    const target = await makeAccount("Target");
    const t0 = 1_700_000_000_000;

    // Submit 10 distinct message reports (hitting the cap) + several duplicate attempts in between
    for (let i = 0; i < MAX_REPORTS_PER_DAY; i++) {
      expect(
        await reports.submit(
          {
            roomId: "room-1",
            reporterAccountId: reporter,
            targetKind: "message",
            targetAccountId: target,
            targetSeat: "p1",
            messageId: 100 + i,
            channel: "global",
            messageSeq: i,
            reason: "spam",
            note: null,
            cycle: 1,
            context: [],
          },
          t0 + i * 1000,
        ),
      ).toEqual({ outcome: "created" });

      // Duplicate of the same message is dropped and does not consume quota
      expect(
        await reports.submit(
          {
            roomId: "room-1",
            reporterAccountId: reporter,
            targetKind: "message",
            targetAccountId: target,
            targetSeat: "p1",
            messageId: 100 + i,
            channel: "global",
            messageSeq: i,
            reason: "harassment",
            note: "retry",
            cycle: 1,
            context: [],
          },
          t0 + i * 1000 + 500,
        ),
      ).toEqual({ outcome: "duplicate" });
    }

    // 11th distinct report within 24h hits daily_limit
    expect(
      await reports.submit(
        {
          roomId: "room-1",
          reporterAccountId: reporter,
          targetKind: "player",
          targetAccountId: target,
          targetSeat: "p1",
          reason: "other",
          note: null,
          cycle: null,
        },
        t0 + 60_000,
      ),
    ).toEqual({ outcome: "daily_limit" });

    // After 24 hours pass, reporter can submit again
    expect(
      await reports.submit(
        {
          roomId: "room-1",
          reporterAccountId: reporter,
          targetKind: "player",
          targetAccountId: target,
          targetSeat: "p1",
          reason: "other",
          note: null,
          cycle: null,
        },
        t0 + REPORT_DAY_WINDOW_MS + 10_000,
      ),
    ).toEqual({ outcome: "created" });

    // Duplicate player report on same (room, reporter, target) is dropped
    expect(
      await reports.submit(
        {
          roomId: "room-1",
          reporterAccountId: reporter,
          targetKind: "player",
          targetAccountId: target,
          targetSeat: "p1",
          reason: "cheating",
          note: null,
          cycle: 2,
        },
        t0 + REPORT_DAY_WINDOW_MS + 20_000,
      ),
    ).toEqual({ outcome: "duplicate" });
  });

  it("tracks open reports per room for retention", async () => {
    const reporter = await makeAccount("Reporter");
    const target = await makeAccount("Target");

    expect(await reports.hasOpenReports("room-1")).toBe(false);

    await reports.submit(
      {
        roomId: "room-1",
        reporterAccountId: reporter,
        targetKind: "player",
        targetAccountId: target,
        targetSeat: "p1",
        reason: "hate_speech",
        note: "quote",
        cycle: 2,
      },
      10_000,
    );

    expect(await reports.hasOpenReports("room-1")).toBe(true);

    await db.prepare("UPDATE reports SET status = 'closed', closed_at = 20000 WHERE room_id = ?").bind("room-1").run();
    expect(await reports.hasOpenReports("room-1")).toBe(false);
  });
});
