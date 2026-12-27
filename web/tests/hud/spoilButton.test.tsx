// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nextProvider } from "react-i18next";
import type { ActionOption, PlayerView } from "@mush2/shared";

vi.hoisted(() => {
  window.matchMedia = (query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { TerminalBody } from "../../src/hud/TerminalDialog.tsx";
import { terminalSamples } from "../../src/designKit/samples.ts";

afterEach(cleanup);

it("a spoil's button keeps its visible text, since it has no gain badge", () => {
  const { view: base, terminal } = terminalSamples.find((s) => s.terminal.type === "RESEARCH_LAB")!;
  const research = base.actions.find(({ action }) => action.type === "research")!;
  const spoil = { ...research, action: { ...research.action, type: "spoil_research" } } as ActionOption;
  const view: PlayerView = { ...base, actions: [research, spoil] };
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <TerminalBody terminal={terminal} view={view} onAction={() => {}} />
    </I18nextProvider>,
  );
  const label = () => container.querySelector(".research-footer .action-label")!;
  const visible = () => [...label().childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("");
  expect(label().querySelector(".relay-badge")).toBeTruthy();
  expect(visible()).not.toContain("Progress");

  fireEvent.click(screen.getByRole("button", { name: "Spoil samples" }));
  expect(label().querySelector(".relay-badge")).toBeNull();
  expect(visible()).toContain("Progress");
});

it("a research row has its name in its card, and its button in the bottom row, after the bar", () => {
  const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "RESEARCH_LAB")!;
  const { container } = render(
    <I18nextProvider i18n={i18n}>
      <TerminalBody terminal={terminal} view={view} onAction={() => {}} />
    </I18nextProvider>,
  );
  const row = container.querySelector(".research-item-active")!;
  expect(row.querySelector(".project-card.light > .project-card-title")!.textContent).toBeTruthy();
  expect(row.lastElementChild!.className).toBe("research-footer");
  expect(row.lastElementChild!.previousElementSibling!.className).toContain("research-progress");
  expect(row.lastElementChild!.querySelector("button[data-action=research], button.action-disabled")).toBeTruthy();
});

it("a research that needs nothing says so, ticked", () => {
  const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "RESEARCH_LAB")!;
  render(
    <I18nextProvider i18n={i18n}>
      <TerminalBody terminal={terminal} view={view} onAction={() => {}} />
    </I18nextProvider>,
  );
  const line = screen.getAllByText("No requirements")[0]!;
  expect(line.className).toBe("research-need-met");
  expect(line.querySelector("img")!.getAttribute("alt")).toBe("Met");
});
