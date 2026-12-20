import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildWatcher,
  createBuildGate,
  GRACE_MS,
  isOutdated,
  MAX_MISMATCH_RETRIES,
  MISMATCH_RETRY_MS,
  updateLink,
} from "./buildCheck.ts";

describe("isOutdated", () => {
  it("is true when the server runs another build", () => {
    expect(isOutdated("bbb", "aaa")).toBe(true);
  });
  it("is false for the same build", () => {
    expect(isOutdated("aaa", "aaa")).toBe(false);
  });
  it("ignores dev on either side", () => {
    expect(isOutdated("dev", "aaa")).toBe(false);
    expect(isOutdated("aaa", "dev")).toBe(false);
  });
});

describe("buildWatcher", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("notifies once a mismatch has gone unanswered for the grace period", () => {
    const notify = vi.fn();
    const onBuild = buildWatcher("aaa", notify);
    onBuild("old");
    vi.advanceTimersByTime(GRACE_MS - 1);
    expect(notify).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(notify).toHaveBeenCalledOnce();
  });
  it("calls the notice off when a matching build arrives in time", () => {
    const notify = vi.fn();
    const onBuild = buildWatcher("aaa", notify);
    onBuild("old");
    vi.advanceTimersByTime(GRACE_MS / 2);
    onBuild("aaa");
    vi.advanceTimersByTime(GRACE_MS * 2);
    expect(notify).not.toHaveBeenCalled();
  });
  it("doesn't restart the wait on repeated mismatches, and notifies only once", () => {
    const notify = vi.fn();
    const onBuild = buildWatcher("aaa", notify);
    onBuild("old");
    vi.advanceTimersByTime(GRACE_MS - 1);
    onBuild("old");
    vi.advanceTimersByTime(1);
    onBuild("old");
    vi.advanceTimersByTime(GRACE_MS * 2);
    expect(notify).toHaveBeenCalledOnce();
  });
  it("never notifies for dev or a matching build", () => {
    const notify = vi.fn();
    const onBuild = buildWatcher("aaa", notify);
    onBuild("dev");
    onBuild("aaa");
    vi.advanceTimersByTime(GRACE_MS * 2);
    expect(notify).not.toHaveBeenCalled();
  });
  it("passes the latest mismatched build's release tag to notify (#720)", () => {
    const notify = vi.fn();
    const onBuild = buildWatcher("aaa", notify);
    onBuild("bbb", null);
    vi.advanceTimersByTime(GRACE_MS / 2);
    onBuild("ccc", "2026.12.15.2");
    vi.advanceTimersByTime(GRACE_MS / 2);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith("2026.12.15.2");
  });
  it("passes null when the new build has no patch-notes release (#720)", () => {
    const notify = vi.fn();
    const onBuild = buildWatcher("aaa", notify);
    onBuild("bbb", null);
    vi.advanceTimersByTime(GRACE_MS);
    expect(notify).toHaveBeenCalledWith(null);
  });
});

describe("updateLink (#720)", () => {
  it("builds a localized patch-notes link with the release anchor", () => {
    expect(updateLink("en", "2026.12.15", "What's new")).toEqual({
      label: "What's new",
      href: "/wiki/en/patch-notes/#20261215",
    });
    expect(updateLink("fr", "2026.12.15.2", "Nouveautés")).toEqual({
      label: "Nouveautés",
      href: "/wiki/fr/patch-notes/#202612152",
    });
    expect(updateLink("es", "2026.12.15", "Novedades")).toEqual({
      label: "Novedades",
      href: "/wiki/es/patch-notes/#20261215",
    });
  });
  it("returns undefined when there is no release or an invalid one", () => {
    expect(updateLink("en", null, "What's new")).toBeUndefined();
    expect(updateLink("en", "../bad", "What's new")).toBeUndefined();
  });
});

describe("createBuildGate", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("rejects views from a mismatched build and retries on initial connect until the DO rolls over", () => {
    const retry = vi.fn();
    const gate = createBuildGate("new", retry);
    gate.onOpen();
    gate.onBuild("old");
    expect(gate.acceptView()).toBe(false);

    vi.advanceTimersByTime(MISMATCH_RETRY_MS - 1);
    expect(retry).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(retry).toHaveBeenCalledOnce();

    // After reconnect, the DO has rolled over to the matching build.
    gate.onOpen();
    gate.onBuild("new");
    expect(gate.acceptView()).toBe(true);
    vi.advanceTimersByTime(MISMATCH_RETRY_MS * 2);
    expect(retry).toHaveBeenCalledOnce();
  });

  it("keeps accepting views once one is on screen, so a tab open across a deploy doesn't freeze", () => {
    const retry = vi.fn();
    const gate = createBuildGate("old", retry);
    gate.onOpen();
    gate.onBuild("old");
    expect(gate.acceptView()).toBe(true);

    // Server deploys a newer build; reconnect reports a mismatch. The update notice handles it, not the gate.
    gate.onOpen();
    gate.onBuild("new");
    expect(gate.acceptView()).toBe(true);
    vi.advanceTimersByTime(MISMATCH_RETRY_MS * 3);
    expect(retry).not.toHaveBeenCalled();
  });

  it("stops reconnecting after MAX_MISMATCH_RETRIES for a client that never matches", () => {
    const retry = vi.fn();
    const gate = createBuildGate("stale", retry);
    for (let i = 0; i < MAX_MISMATCH_RETRIES + 3; i++) {
      gate.onOpen();
      gate.onBuild("new");
      expect(gate.acceptView()).toBe(false);
      vi.advanceTimersByTime(MISMATCH_RETRY_MS);
    }
    expect(retry).toHaveBeenCalledTimes(MAX_MISMATCH_RETRIES);
  });

  it("gives up once, after the last reconnect still mismatches", () => {
    const retry = vi.fn();
    const giveUp = vi.fn();
    const gate = createBuildGate("stale", retry, giveUp);
    for (let i = 0; i < MAX_MISMATCH_RETRIES + 3; i++) {
      gate.onOpen();
      gate.onBuild("new");
      if (i < MAX_MISMATCH_RETRIES) expect(giveUp).not.toHaveBeenCalled();
      vi.advanceTimersByTime(MISMATCH_RETRY_MS);
    }
    expect(giveUp).toHaveBeenCalledTimes(1);
  });

  it("accepts views when either side is dev", () => {
    const retry = vi.fn();
    const gate = createBuildGate("dev", retry);
    gate.onOpen();
    gate.onBuild("abc");
    expect(gate.acceptView()).toBe(true);
    vi.advanceTimersByTime(MISMATCH_RETRY_MS * 2);
    expect(retry).not.toHaveBeenCalled();
  });

  it("cancels a pending retry on dispose", () => {
    const retry = vi.fn();
    const gate = createBuildGate("new", retry);
    gate.onOpen();
    gate.onBuild("old");
    gate.dispose();
    vi.advanceTimersByTime(MISMATCH_RETRY_MS * 2);
    expect(retry).not.toHaveBeenCalled();
  });
});
