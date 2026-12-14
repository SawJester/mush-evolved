import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let db: SqlDatabase;
let accounts: AccountStore;
let store: NotificationStore;

async function makeAccount(name: string): Promise<string> {
  const res = await accounts.createAccount(name, "google", `sub-${name}`, 1000);
  if (!res.ok) throw new Error(res.reason);
  return res.account.id;
}

const TEST = { kind: "test", params: {} } as const;

beforeEach(() => {
  db = migratedDatabase();
  accounts = new AccountStore(db);
  store = new NotificationStore(db);
});

describe("NotificationStore", () => {
  it("lists newest first, up to the limit, and counts unread", async () => {
    const a = await makeAccount("Chun");
    for (let i = 0; i < 3; i++) await store.notify(a, TEST, 1000 + i);
    const all = await store.list(a);
    expect(all.map((n) => n.createdAt)).toEqual([1002, 1001, 1000]);
    expect(all[0]).toEqual({ kind: "test", params: {}, id: all[0]!.id, createdAt: 1002, read: false });
    expect(await store.list(a, 2)).toHaveLength(2);
    expect(await store.unreadCount(a)).toBe(3);
  });

  it("marks read up to an id, leaving later notices unread", async () => {
    const a = await makeAccount("Chun");
    await store.notify(a, TEST, 1000);
    const [listed] = await store.list(a);
    await store.notify(a, TEST, 2000); // arrives after the list was fetched
    expect(await store.markRead(a, listed!.id, 3000)).toBe(1);
    const after = await store.list(a);
    expect(after.map((n) => n.read)).toEqual([false, true]);
    // Marking again doesn't move an earlier read time or count anything twice.
    expect(await store.markRead(a, listed!.id, 4000)).toBe(1);
  });

  it("finds the newest unread notice of a kind, and marks only that kind read when asked (#714)", async () => {
    const a = await makeAccount("Chun");
    const KICK = { kind: "inactive_kick", params: {} } as const;
    expect(await store.newestUnread(a, "inactive_kick")).toBeNull();
    await store.notify(a, TEST, 1000);
    await store.notify(a, KICK, 1001);
    const kick = await store.newestUnread(a, "inactive_kick");
    expect(kick).not.toBeNull();
    expect(await store.markRead(a, kick!, 2000, "inactive_kick")).toBe(1);
    expect(await store.newestUnread(a, "inactive_kick")).toBeNull();
    expect((await store.list(a)).map((n) => [n.kind, n.read])).toEqual([
      ["inactive_kick", true],
      ["test", false],
    ]);
  });

  it("keeps accounts apart", async () => {
    const a = await makeAccount("Chun");
    const b = await makeAccount("Roland");
    await store.notify(a, TEST, 1000);
    expect(await store.list(b)).toEqual([]);
    expect(await store.unreadCount(b)).toBe(0);
    // b marking "everything" read touches none of a's notices.
    expect(await store.markRead(b, Number.MAX_SAFE_INTEGER, 2000)).toBe(0);
    expect(await store.unreadCount(a)).toBe(1);
  });

  it("writes nothing when its batch fails", async () => {
    const a = await makeAccount("Chun");
    const failing = db.prepare("INSERT INTO notifications (account_id, kind, params, created_at) VALUES (?, ?, ?, ?)").bind("no-such-account", "test", "{}", 1);
    await expect(db.batch([store.insertStatement(a, TEST, 1000), failing])).rejects.toThrow();
    expect(await store.list(a)).toEqual([]);
  });

  it("reads a stored notice it can't parse as unknown", async () => {
    const a = await makeAccount("Chun");
    await db.prepare("INSERT INTO notifications (account_id, kind, params, created_at) VALUES (?, ?, ?, ?)").bind(a, "retired_kind", "{}", 1000).run();
    await db.prepare("INSERT INTO notifications (account_id, kind, params, created_at) VALUES (?, ?, ?, ?)").bind(a, "test", "not json", 1001).run();
    await db.prepare("INSERT INTO notifications (account_id, kind, params, created_at) VALUES (?, ?, ?, ?)").bind(a, "test", '{"x":1}', 1002).run();
    expect((await store.list(a)).map((n) => n.kind)).toEqual(["unknown", "unknown", "unknown"]);
  });

  it("goes with its account", async () => {
    const a = await makeAccount("Chun");
    await store.notify(a, TEST, 1000);
    // Only the account row's own dependents are cleared first; the cascade handles notifications.
    await db.prepare("DELETE FROM identities WHERE account_id = ?").bind(a).run();
    await db.prepare("DELETE FROM name_history WHERE account_id = ?").bind(a).run();
    await db.prepare("DELETE FROM accounts WHERE id = ?").bind(a).run();
    expect(await db.prepare("SELECT COUNT(*) AS n FROM notifications").first<{ n: number }>()).toEqual({ n: 0 });
  });
});
