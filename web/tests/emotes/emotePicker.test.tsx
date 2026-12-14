// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { setMobileMatch } = vi.hoisted(() => {
  let mobile = false;
  const listeners = new Set<() => void>();
  window.matchMedia = (query: string) =>
    ({
      get matches() {
        return mobile && query.includes("1023");
      },
      media: query,
      onchange: null,
      addEventListener(_type: string, fn: () => void) {
        listeners.add(fn);
      },
      removeEventListener(_type: string, fn: () => void) {
        listeners.delete(fn);
      },
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
  Element.prototype.getAnimations = () => [];
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  return {
    setMobileMatch(next: boolean) {
      mobile = next;
      for (const fn of listeners) fn();
    },
  };
});

import { RECENT_EMOTES_KEY } from "../../src/emotes/recentEmotes.ts";
import { ChatInput } from "../../src/hud/ChatInput.tsx";
import { NotesOverlay } from "../../src/hud/NotesOverlay.tsx";
import { useRoomFocus } from "../../src/hud/useRoomFocus.ts";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
await loadGameLocale();
import { NotesProvider, createNotesStore } from "../../src/notes.ts";

beforeEach(async () => {
  localStorage.clear();
  setMobileMatch(false);
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
});

const wrap = (node: React.ReactNode) => render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);

describe("EmotePicker", () => {
  it("opens a desktop popover with the six category tabs and inserts at the cursor in ChatInput", async () => {
    const onSend = vi.fn();
    wrap(<ChatInput enabled placeholder="Say something" onSend={onSend} />);

    const textarea = screen.getByRole("combobox") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Need  now" } });
    textarea.setSelectionRange(5, 5);

    const trigger = screen.getByRole("button", { name: "Insert emote" });
    await act(async () => fireEvent.click(trigger));

    // Icon tabs (#523): the category name is the accessible name, not visible text.
    const tabs = screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"));
    expect(tabs).toEqual(["Characters", "Game", "Statuses", "Triumph", "Skills", "Sectors"]);

    await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Game" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Action points (:ap:)" })));

    expect(textarea.value).toBe("Need :ap: now");
  });

  it("inserts the French alias (:pa:) when the reader's language is French", async () => {
    await i18n.changeLanguage("fr");
    wrap(<ChatInput enabled placeholder="Dire quelque chose" onSend={vi.fn()} />);

    const trigger = screen.getByRole("button", { name: "Insérer une émote" });
    await act(async () => fireEvent.click(trigger));

    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "pa" } });

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Points d'action (:pa:)" })));

    const textarea = screen.getByRole("combobox") as HTMLTextAreaElement;
    expect(textarea.value).toBe(":pa:");
  });

  it("searches by translated name and by alias, and shows an empty state when nothing matches", async () => {
    wrap(<ChatInput enabled placeholder="Say something" onSend={vi.fn()} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Insert emote" })));

    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "pmo" } });
    expect(screen.getByRole("button", { name: "Morale (:morale:)" })).toBeTruthy();

    fireEvent.change(search, { target: { value: "Landing site" } });
    expect(screen.getByRole("button", { name: "Landing site (:landing:)" })).toBeTruthy();

    fireEvent.change(search, { target: { value: "zzzz-no-such-emote" } });
    expect(screen.getByText("No matching emotes.")).toBeTruthy();
  });

  it("persists Recent in localStorage across reloads", async () => {
    const first = wrap(<ChatInput enabled placeholder="Say something" onSend={vi.fn()} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Insert emote" })));
    await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Game" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Fire (:fire:)" })));

    expect(JSON.parse(localStorage.getItem(RECENT_EMOTES_KEY) ?? "[]")).toEqual(["fire"]);
    first.unmount();

    // Fresh mount reads Recent back from localStorage.
    wrap(<ChatInput enabled placeholder="Say something" onSend={vi.fn()} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Insert emote" })));

    const recentRegion = screen.getByRole("region", { name: "Recent" });
    expect(within(recentRegion).getByRole("button", { name: "Fire (:fire:)" })).toBeTruthy();
  });

  it("renders a bottom sheet dialog on the phone layout", async () => {
    setMobileMatch(true);
    wrap(<ChatInput enabled placeholder="Say something" onSend={vi.fn()} />);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Insert emote" })));
    const dialog = screen.getByRole("dialog", { name: "Emotes" });
    expect(dialog.className).toContain("emote-sheet-popup");
    expect(within(dialog).getByRole("button", { name: "Close emotes" })).toBeTruthy();
  });

  it("inserts into private notes, disables in Preview mode, and keeps notes open when Escape closes the picker", async () => {
    const store = createNotesStore(vi.fn());
    store.fromServer([{ text: "Plan " }]);
    // The room view's focus owns Escape (useRoomFocus); the notes start open.
    function RoomNotes() {
      const { focus, setFocus, openChange, holdEscape } = useRoomFocus({ active: false, back: () => {} });
      useLayoutEffect(() => setFocus("notes"), [setFocus]);
      return <NotesOverlay open={focus === "notes"} onOpenChange={openChange.notes} holdEscape={holdEscape} />;
    }

    wrap(
      <NotesProvider value={store}>
        <RoomNotes />
      </NotesProvider>,
    );

    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;
    textarea.setSelectionRange(5, 5);

    const trigger = screen.getByRole("button", { name: "Insert emote" });
    await act(async () => fireEvent.click(trigger));

    // Escape closes the picker without dismissing NotesOverlay.
    await act(async () => fireEvent.keyDown(document, { key: "Escape" }));
    expect(screen.queryByRole("textbox")).not.toBeNull();

    // Open again and pick an emote.
    await act(async () => fireEvent.click(trigger));
    await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Game" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mush (:mush:)" })));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Plan :mush:");

    // Switching to Preview disables the picker trigger.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Preview" })));
    expect((screen.getByRole("button", { name: "Insert emote" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("renames a note in place, and picks a tab's icon by pressing the open tab again", async () => {
    const store = createNotesStore(vi.fn());
    store.fromServer([{ text: "a" }, { text: "b" }]);
    function RoomNotes() {
      const { focus, setFocus, openChange, holdEscape } = useRoomFocus({ active: false, back: () => {} });
      useLayoutEffect(() => setFocus("notes"), [setFocus]);
      return <NotesOverlay open={focus === "notes"} onOpenChange={openChange.notes} holdEscape={holdEscape} />;
    }
    wrap(
      <NotesProvider value={store}>
        <RoomNotes />
      </NotesProvider>,
    );

    // Pressing the title opens a box; Escape puts it back and leaves the notes open; Enter saves.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Rename note: Note 1" })));
    const box = screen.getByRole("textbox", { name: "Note title" });
    await act(async () => fireEvent.change(box, { target: { value: "Nope" } }));
    await act(async () => fireEvent.keyDown(box, { key: "Escape" }));
    expect(store.snapshot().notes[0]!.title).toBeUndefined();
    expect(screen.queryByRole("textbox", { name: "Note title" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Rename note: Note 1" })));
    const again = screen.getByRole("textbox", { name: "Note title" });
    await act(async () => fireEvent.change(again, { target: { value: " Plan " } }));
    await act(async () => fireEvent.keyDown(again, { key: "Enter" }));
    expect(store.snapshot().notes[0]!.title).toBe("Plan");
    expect(screen.getByRole("tab", { name: "Plan" })).toBeTruthy();

    // A press on another tab only opens it; a press on the open tab opens the icon picker.
    await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Note 2" })));
    expect(screen.queryByRole("dialog", { name: "Emotes" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Note 2" })));
    await act(async () => fireEvent.click(screen.getByRole("tab", { name: "Game" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mush (:mush:)" })));
    expect(store.snapshot().notes[1]!.icon).toBe("mush");
  });
});
