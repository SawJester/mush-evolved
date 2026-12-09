// "The room is on screen": the room renderer says so each time it draws with all its art loaded, and the wake-up
// (WakeUp.tsx) waits for the first one before opening the eye, so the blink doesn't play over the game loading.

const listeners = new Set<() => void>();

/** Called by a room renderer after it draws a scene whose art has all loaded. Cheap when nobody listens. */
export function sceneDrawn(): void {
  for (const fn of listeners) fn();
}

/** Calls `fn` each time the room is drawn; returns the unsubscribe. */
export function onSceneDrawn(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
