// @vitest-environment jsdom
//
// The phone's back button with a dialog open (#848): it dismisses the top dialog, or goes back from a screen inside it,
// and never touches what is behind. Only dismissing: nothing is confirmed, and one that can't be dismissed stays.

import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog } from "@base-ui/react/dialog";
import { type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addSignal, type EquipmentView, viewFor } from "@mush2/shared";

const media = vi.hoisted(() => {
  const media = { mobile: true };
  window.matchMedia = (query: string) =>
    ({ get matches() { return query === "(max-width: 1023px)" && media.mobile; }, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  return media;
});

import { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { GameView } from "../../src/GameView.tsx";
import { useBackButton } from "../../src/hud/backButton.ts";
import { ConfirmPanel } from "../../src/hud/ConfirmPanel.tsx";
import { FramedDialog } from "../../src/hud/FramedDialog.tsx";
import { SkillSlots } from "../../src/hud/SkillSlots.tsx";
import { TerminalDialog } from "../../src/hud/TerminalDialog.tsx";
import { moveToEquipment, sampleState, sampleView } from "../../src/designKit/sampleView.ts";

/**
 * Lets the hook's timer and jsdom's asynchronous history run, then waits for any closing dialog to unmount: Base UI
 * keeps one mounted (marked `data-ending-style`) until its exit transition ends, which on a slow machine is later than
 * the fixed wait.
 */
const settle = async () => {
  await act(() => new Promise<void>((r) => setTimeout(r, 30)));
  await waitFor(() => expect(document.querySelector("[data-ending-style]")).toBeNull());
};
const back = async () => {
  act(() => history.back());
  await settle();
};
const click = async (name: string | RegExp) => {
  await userEvent.click(screen.getByRole("button", { name }));
  await settle();
};
/** "game" (its own entry), "game+" (the back entry), or "before" (left the game). */
const at = () => {
  const s = history.state as { page?: string; mush2BackEntry?: boolean } | null;
  return `${s?.page}${s?.mush2BackEntry ? "+" : ""}`;
};
const dialogs = () => screen.queryAllByRole("dialog").length;

beforeEach(() => {
  media.mobile = true;
  history.pushState({ page: "before" }, "", "/");
  history.pushState({ page: "game" }, "", "/play");
});
afterEach(async () => {
  cleanup();
  await settle();
});

/** A game screen with something to go up from behind the dialogs. */
function Page({ behind = null, phone = true, children }: { behind?: (() => void) | null; phone?: boolean; children: ReactNode }) {
  useBackButton(phone ? "room" : null, { room: behind, inspect: null }, phone);
  return <>{children}</>;
}

function Framed({ name, children }: { name: string; children?: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>{`Open ${name}`}</button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <FramedDialog heading={name} closeLabel={`Close ${name}`}>{children}</FramedDialog>
      </Dialog.Root>
    </>
  );
}

describe("back with a dialog open", () => {
  it("closes the dialog, then acts on what was behind it", async () => {
    const behind = vi.fn();
    render(<Page behind={behind}><Framed name="A" /></Page>);
    await settle();
    await back();
    expect([dialogs(), behind.mock.calls.length, at()]).toEqual([0, 0, "game+"]);
    await back();
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it("leaves no press behind when closed another way, and forward reopens nothing", async () => {
    render(<Page><Framed name="A" /></Page>);
    await settle();
    expect(at()).toBe("game+");
    await click("Close A");
    expect([dialogs(), at()]).toEqual([0, "game"]);
    await click("Open A");
    await userEvent.keyboard("{Escape}");
    await settle();
    expect([dialogs(), at()]).toEqual([0, "game"]);
    await click("Open A");
    await back();
    act(() => history.forward());
    await settle();
    expect([dialogs(), at()]).toEqual([0, "game"]);
    await back();
    expect(at()).toBe("before");
  });

  it("doesn't add the entry again while the closed dialog is still going away", async () => {
    render(<Page><Framed name="A" /></Page>);
    await settle();
    const push = vi.spyOn(history, "pushState");
    await back();
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it("cancels a confirmation without confirming, then closes the dialog under it", async () => {
    const yes = vi.fn();
    function Ask() {
      const [asking, setAsking] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setAsking(true)}>Ask</button>
          <ConfirmPanel open={asking} onOpenChange={setAsking} heading="Sure?" message="Really?" yesLabel="Yes" backLabel="No" onYes={yes} />
        </>
      );
    }
    render(<Page><Framed name="A"><Ask /></Framed></Page>);
    await click("Ask");
    expect(screen.getByText("Sure?")).toBeTruthy();
    await back();
    expect(screen.queryByText("Sure?")).toBeNull();
    expect([dialogs(), at()]).toEqual([1, "game+"]);
    await back();
    expect([dialogs(), at()]).toEqual([0, "game"]);
    expect(yes).not.toHaveBeenCalled();
  });

  it("acts on the dialog drawn on top, even if one opened later under it", async () => {
    const cancel = vi.fn();
    const ui = (late: boolean) => (
      <Page>
        <ConfirmPanel open onOpenChange={cancel} heading="Sure?" message="Really?" backLabel="No" />
        {late && <Framed name="Late" />}
      </Page>
    );
    const r = render(ui(false));
    await settle();
    r.rerender(ui(true));
    await settle();
    await back();
    expect(cancel).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.getByText("Late")).toBeTruthy();
  });

  it("goes from a skill's confirmation to the list, then closes the picker, picking nothing", async () => {
    const onAction = vi.fn();
    const view = sampleView();
    render(<Page><SkillSlots view={view} skills={[]} isYou onAction={onAction} /></Page>);
    await userEvent.click(document.querySelector<HTMLElement>(".skill-slot-open")!);
    await userEvent.click(document.querySelector<HTMLElement>(".skill-list [role=button]")!);
    await settle();
    expect(document.querySelector(".skill-confirm")).not.toBeNull();
    await back();
    expect(document.querySelector(".skill-confirm")).toBeNull();
    expect(document.querySelector(".skill-list")).not.toBeNull();
    await back();
    expect([dialogs(), at()]).toEqual([0, "game"]);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("does nothing on desktop", async () => {
    media.mobile = false;
    render(<Page phone={false}><Framed name="A" /></Page>);
    await settle();
    expect(at()).toBe("game");
  });
});

describe("back in a terminal", () => {
  function comms() {
    const s = moveToEquipment(sampleState(), "COM_CENTER");
    s.titles.comms_officer = "p0";
    s.signals = { list: [], nextId: 1 };
    addSignal(s, "merchant", s.cycle + 4, { merchant: { kind: "transport", event: "HUMAN_VS_FUEL", deals: [{ give: [{ kind: "fuel", count: 1 }], receive: [{ kind: "item", item: "ration", count: 2 }] }] } });
    const view = viewFor(s, "p0");
    return { view, terminal: view.roomEquipment.find((e) => e.type === "COM_CENTER")! };
  }
  function Terminal({ closed }: { closed: () => void }) {
    const [{ view, terminal }] = useState(comms);
    const [open, setOpen] = useState<EquipmentView | null>(terminal);
    return (
      <Page>
        <button type="button" onClick={() => setOpen(null)}>Walk away</button>
        <TerminalDialog terminal={open} view={view} onAction={() => {}} selected={{ kind: "none" }} onSelect={() => {}} onClose={() => { closed(); setOpen(null); }} />
      </Page>
    );
  }

  it("goes from a signal's conversation to the list, then closes the terminal; tabs add no steps", async () => {
    const closed = vi.fn();
    render(<Terminal closed={closed} />);
    await settle();
    const tabs = screen.getAllByRole("tab");
    const signals = screen.getByRole("tab", { name: /Signals/ });
    const length = history.length;
    for (const tab of [...tabs, signals]) await userEvent.click(tab);
    await settle();
    expect([history.length, at()]).toEqual([length, "game+"]);
    await userEvent.click(document.querySelector<HTMLElement>(".signal-list button")!);
    await settle();
    expect(document.querySelector(".signal-conversation")).not.toBeNull();
    await back();
    expect(document.querySelector(".signal-conversation")).toBeNull();
    expect([closed.mock.calls.length, at()]).toEqual([0, "game+"]);
    await back();
    expect([closed.mock.calls.length, dialogs(), at()]).toEqual([1, 0, "game"]);
  });

  it("shuts the inventory over it first", async () => {
    const closed = vi.fn();
    render(<Terminal closed={closed} />);
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Inventory/ }));
    await settle();
    await back();
    expect(document.querySelector(".inventory-popup")).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    await back();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("leaves no press behind when you walk away", async () => {
    render(<Terminal closed={() => {}} />);
    await settle();
    expect(at()).toBe("game+");
    await userEvent.click(screen.getByText("Walk away"));
    await settle();
    expect([dialogs(), at()]).toEqual([0, "game"]);
  });
});

it("keeps a dialog that must be acknowledged open, and stays in the game", async () => {
  const send = vi.fn();
  const base = sampleView();
  render(<GameView view={{ ...base, you: { ...base.you, convertedNotice: true } }} send={send} onLeave={() => {}} />);
  await settle();
  const before = send.mock.calls.length;
  for (let i = 0; i < 2; i++) {
    await back();
    expect(document.querySelector(".confirm-popup")).not.toBeNull();
    expect(at()).toBe("game+");
  }
  expect(send).toHaveBeenCalledTimes(before);
});
