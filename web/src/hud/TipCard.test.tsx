// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayerView } from "@mush2/shared";

// jsdom has no matchMedia; the terminal pulls in modules that read it at load.
vi.hoisted(() => {
  if (typeof window !== "undefined" && !window.matchMedia) {
    window.matchMedia = (() => ({
      matches: false,
      media: "",
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  }
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { loadGameLocale } from "../i18n/index.ts";
await loadGameLocale();
import { signalsSample, terminalSamples } from "../designKit/samples.ts";
import { resetTips, setTipsOn } from "../tips.ts";
import { TerminalDialog } from "./TerminalDialog.tsx";
import { TipCard } from "./TipCard.tsx";

const TITLE = "Finishing a project discards the others";
const coreView = (): PlayerView => terminalSamples.find((s) => s.terminal.type === "NERON_CORE")!.view;
const noop = () => {};
const core = (view: PlayerView) => <TerminalDialog terminal={view.roomEquipment.find((e) => e.type === "NERON_CORE")!} view={view} onAction={noop} onClose={noop} />;
const withProjects = (view: PlayerView, ids: string[]): PlayerView => {
  const entry = Object.values(view.relay.projects)[0]!;
  return { ...view, relay: { ...view.relay, projects: Object.fromEntries(ids.map((id) => [id, entry])) } };
};

beforeEach(() => {
  setTipsOn(true);
  resetTips();
});
afterEach(cleanup);

describe("the tip card in a terminal's window", () => {
  it("hides the projects tip on ✕ until NERON's core's window is opened again", () => {
    const view = coreView();
    const first = render(core(view));
    expect(screen.getByText(TITLE).closest(".terminal-popup")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss tip" }));
    expect(screen.queryByText(TITLE)).toBeNull();
    first.unmount();
    // Closing the window brings back the room's card, which ends the snooze.
    const room = render(<TipCard view={view} />);
    expect(screen.queryByText(TITLE)).toBeNull();
    room.unmount();
    render(core(view));
    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  it("never shows the projects tip again after Don't show this tip again", () => {
    const view = coreView();
    const first = render(core(view));
    fireEvent.click(screen.getByRole("button", { name: "Don't show this tip again" }));
    expect(screen.queryByText(TITLE)).toBeNull();
    first.unmount();
    const room = render(<TipCard view={view} />);
    room.unmount();
    render(core(view));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("shows it with every project on offer (unrestricted terminals), but not for a short last batch", () => {
    const view = coreView();
    const { unmount } = render(core(withProjects(view, ["AUTO_WATERING", "BRIC_BROC", "DOOR_SENSOR", "NEROX"])));
    expect(screen.getByText(TITLE)).toBeTruthy();
    unmount();
    render(core(withProjects(view, ["AUTO_WATERING", "BRIC_BROC"])));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("shows the Sol tip in the Com center's window until the link is up", () => {
    const { view, terminal } = terminalSamples.find((s) => s.terminal.type === "COM_CENTER")!;
    const withLink = (linked: boolean): PlayerView => ({ ...view, comms: { ...view.comms, linked } });
    const comms = (linked: boolean) => <TerminalDialog terminal={terminal} view={withLink(linked)} onAction={noop} onClose={noop} />;
    const { rerender } = render(comms(false));
    expect(screen.getByText("Connect to Sol first").closest(".terminal-popup")).toBeTruthy();
    rerender(comms(true));
    expect(screen.queryByText("Connect to Sol first")).toBeNull();
  });

  it("names the transmitting rebel base and the Signals tab, both emphasised", () => {
    const { view, terminal } = signalsSample;
    render(<TerminalDialog terminal={terminal} view={view} onAction={noop} onClose={noop} />);
    const card = screen.getByText("Decode the rebel signal first").closest(".tip-card")!;
    const emphasised = [...card.querySelectorAll("strong.tip-key")].map((e) => e.textContent);
    expect(emphasised).toEqual(["Lost Children of Wolf", "Signals"]);
    expect(card.textContent).toMatch(/\d+% decoded\. Lost in \d+ cycles?\./);
    expect(card.textContent).not.toContain("<key>");
  });

  it("doesn't show it over the room", () => {
    render(<TipCard view={coreView()} />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});
