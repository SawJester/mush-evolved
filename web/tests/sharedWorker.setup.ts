// Runs around each test file that shares its worker with others (`web/vitest.verify.config.ts`), and undoes what the
// file changed outside its own modules: timers, globals, prototypes, the page and storage. The worker keeps one jsdom
// window for all of its files.

import { afterAll, vi } from "vitest";

const hasDom = typeof window !== "undefined";
const targets: object[] = hasDom ? [globalThis, document, Element.prototype, HTMLElement.prototype] : [globalThis];
const before = targets.map((target) => Object.getOwnPropertyDescriptors(target) as Record<string, PropertyDescriptor>);

function same(a: PropertyDescriptor, b: PropertyDescriptor): boolean {
  return Object.is(a.value, b.value) && a.get === b.get && a.set === b.set;
}

afterAll(() => {
  // Spies first: one made while the timers were fake puts a fake timer back when it is restored.
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  targets.forEach((target, i) => {
    const old = before[i]!;
    for (const [key, now] of Object.entries(Object.getOwnPropertyDescriptors(target)) as [string, PropertyDescriptor][]) {
      if (!now.configurable) continue;
      const was = old[key];
      // React marks the document it listens to; without the mark it would listen twice.
      if (!was) {
        if (!key.startsWith("_react") && !key.startsWith("__react")) delete (target as Record<string, unknown>)[key];
      } else if (!same(was, now)) Object.defineProperty(target, key, was);
    }
  });
  if (!hasDom) return;
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
});
