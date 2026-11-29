// Per-device recent emotes (#522): stored in localStorage by canonical emote id so switching UI languages keeps the
// same recent list while inserting the new language's alias.

import { useSyncExternalStore } from "react";
import { type Emote, emoteFor } from "./emotes.ts";

export const RECENT_EMOTES_KEY = "mush2.recentEmotes";
export const MAX_RECENT_EMOTES = 12;

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedList: readonly Emote[] = [];

function readRaw(): string | null {
  try {
    return localStorage.getItem(RECENT_EMOTES_KEY);
  } catch {
    return null;
  }
}

function parseRecent(raw: string | null): readonly Emote[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: Emote[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const emote = emoteFor(item);
      if (!emote || seen.has(emote.id)) continue;
      seen.add(emote.id);
      out.push(emote);
      if (out.length >= MAX_RECENT_EMOTES) break;
    }
    return out;
  } catch {
    return [];
  }
}

function getSnapshot(): readonly Emote[] {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedList = parseRecent(raw);
  }
  return cachedList;
}

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === RECENT_EMOTES_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Record an emote id as the most recently picked on this device. */
export function recordRecentEmote(id: string): void {
  const emote = emoteFor(id);
  if (!emote) return;
  const current = getSnapshot().map((e) => e.id);
  const next = [emote.id, ...current.filter((x) => x !== emote.id)].slice(0, MAX_RECENT_EMOTES);
  const raw = JSON.stringify(next);
  try {
    localStorage.setItem(RECENT_EMOTES_KEY, raw);
  } catch {
    // Storage blocked: keep in-memory cache for this session.
  }
  cachedRaw = raw;
  cachedList = parseRecent(raw);
  notify();
}

/** Subscribes to this device's recently picked emotes, newest first. */
export function useRecentEmotes(): readonly Emote[] {
  return useSyncExternalStore(subscribe, getSnapshot);
}
