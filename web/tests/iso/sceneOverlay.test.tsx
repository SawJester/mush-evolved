// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { loadGameLocale } from "../../src/i18n/index.ts";
import { SceneOverlay, type Anchor } from "../../src/iso/SceneOverlay.tsx";

await loadGameLocale();
afterEach(cleanup);

const anchor = (id: string): Anchor => ({ key: `a:${id}`, x: 0, y: 0, width: 32, height: 48, person: { id, statuses: [], busy: { bar: { since: 0, until: 1000 } } } });

// Moving a node in the DOM restarts its CSS animation, so a bar would start over each time two people swap paint order.
it("never moves people's badges in the DOM when their paint order changes, only their z-index", () => {
  const [a, b] = [anchor("a"), anchor("b")];
  const overlay = (anchors: Anchor[]) => <SceneOverlay anchors={anchors} width={100} height={100} bubbles={new Map()} />;
  const { container, rerender } = render(overlay([a, b]));
  const nodes = () => [...container.querySelectorAll<HTMLElement>("[data-walker]")];
  const z = (id: string) => Number(nodes().find((n) => n.dataset.walker === id)!.style.zIndex);
  const before = nodes();
  expect(z("b")).toBeGreaterThan(z("a"));
  rerender(overlay([b, a]));
  expect(nodes()).toEqual(before);
  expect(nodes().map((n) => n.dataset.walker)).toEqual(before.map((n) => n.dataset.walker));
  expect(nodes().map((n) => n.dataset.walker)).toEqual(["a", "b"]);
  expect(z("a")).toBeGreaterThan(z("b"));
});
