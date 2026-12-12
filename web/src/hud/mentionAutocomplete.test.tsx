// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChannelId } from "@mush2/shared";

// jsdom has no matchMedia; EmotePicker (inside ChatInput) imports useMobile which reads it at module load.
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
});

import { loadGameLocale } from "../i18n/index.ts";
await loadGameLocale();
import { bustIcon } from "../art/assets.ts";
import { ChatDraftsContext, createDraftStore } from "../chatDrafts.ts";
import { ChatInput } from "./ChatInput.tsx";
import { filterMentionOptions, findMentionTrigger, insertMention } from "./mentionAutocomplete.ts";
import { MentionsProvider, type MentionCrewMember } from "./mentionsContext.tsx";

afterEach(cleanup);

const SAMPLE_CREW: MentionCrewMember[] = [
  { character: "eleesha", name: "Eleesha Williams", given: "Eleesha", surname: "Williams", username: "ewilliams", alive: true },
  { character: "jinsu", name: "Kim Jin Su", given: "Jin Su", surname: "Kim", username: "kjinsu", alive: true },
  { character: "paola", name: "Paola Rinaldo", given: "Paola", surname: "Rinaldo", username: "prinaldo", alive: true },
  { character: "chao", name: "Wang Chao", given: "Chao", surname: "Wang", username: "wchao", alive: false },
];

describe("mentionAutocomplete pure logic (#638)", () => {
  it("detects @ at start, after whitespace, or after punctuation, and ignores mid-word @", () => {
    expect(findMentionTrigger("@", 1)).toEqual({ start: 0, end: 1, query: "" });
    expect(findMentionTrigger("@jin", 4)).toEqual({ start: 0, end: 4, query: "jin" });
    expect(findMentionTrigger("hello @pa", 9)).toEqual({ start: 6, end: 9, query: "pa" });
    expect(findMentionTrigger("line1\n@ch", 9)).toEqual({ start: 6, end: 9, query: "ch" });
    expect(findMentionTrigger("hey (@wi", 8)).toEqual({ start: 5, end: 8, query: "wi" });
    expect(findMentionTrigger("a@b", 3)).toBeNull();
    expect(findMentionTrigger("foo_@bar", 8)).toBeNull();
    expect(findMentionTrigger("@pa ", 4)).toBeNull();
    expect(findMentionTrigger("@pa", 1, 3)).toBeNull();
  });

  it("filters by username, given name, or surname ignoring case and accents", () => {
    expect(filterMentionOptions(SAMPLE_CREW, "ÉLEE", false).map((o) => o.username)).toEqual(["ewilliams"]);
    expect(filterMentionOptions(SAMPLE_CREW, "rinaldo", false).map((o) => o.username)).toEqual(["prinaldo"]);
    expect(filterMentionOptions(SAMPLE_CREW, "Kim", false).map((o) => o.username)).toEqual(["kjinsu"]);
    expect(filterMentionOptions(SAMPLE_CREW, "jinsu", false).map((o) => o.username)).toEqual(["kjinsu"]);
    expect(filterMentionOptions(SAMPLE_CREW, "wch", false).map((o) => o.username)).toEqual(["wchao"]);
  });

  it("includes @everyone only when allowed and ranks prefix matches before substring matches", () => {
    const withEveryone = filterMentionOptions(SAMPLE_CREW, "", true);
    expect(withEveryone[0]).toEqual({ kind: "everyone", username: "everyone" });
    expect(filterMentionOptions(SAMPLE_CREW, "", false).some((o) => o.kind === "everyone")).toBe(false);

    const byE = filterMentionOptions(SAMPLE_CREW, "e", true).map((o) => o.username);
    expect(byE).toEqual(["everyone", "ewilliams"]);
  });

  it("inserts @username with a trailing space and respects maxLength", () => {
    const trig = findMentionTrigger("hi @pr there", 6)!;
    expect(insertMention("hi @pr there", trig, "prinaldo", 500)).toEqual({
      next: "hi @prinaldo  there",
      caret: 13,
    });
    expect(insertMention("hi @pr", findMentionTrigger("hi @pr", 6)!, "prinaldo", 10)).toEqual({
      next: "hi @pr",
      caret: 6,
    });
  });
});

describe("ChatInput @ mention autocomplete (#638)", () => {
  const crewView = (alive = true) => ({
    you: { character: "jinsu" as const, alive },
    players: [
      { character: "paola" as const, alive: true },
      { character: "chao" as const, alive: false },
    ],
  });

  function typeAt(box: HTMLTextAreaElement, value: string, caret = value.length) {
    fireEvent.change(box, { target: { value, selectionStart: caret, selectionEnd: caret } });
  }

  it("mounts nothing until @ is typed, then shows pixel busts, full names, usernames, dead marker, and @everyone", () => {
    const onSend = vi.fn();
    render(
      <MentionsProvider view={crewView(true)}>
        <ChatInput draftKey="global" enabled placeholder="Say..." onSend={onSend} />
      </MentionsProvider>,
    );

    const box = screen.getByRole("combobox") as HTMLTextAreaElement;
    expect(box.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("listbox")).toBeNull();

    typeAt(box, "hi @");

    expect(box.getAttribute("aria-expanded")).toBe("true");
    const listbox = screen.getByRole("listbox");
    expect(box.getAttribute("aria-controls")).toBe(listbox.id);

    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.getAttribute("aria-label"))).toEqual([
      "Everyone (@everyone)",
      "Kim Jin Su (@jkim)",
      "Paola Rinaldo (@prinaldo)",
      "Wang Chao (@cwang, dead)",
    ]);

    // Crew entries use pixel busts (bustIcon), never chibi portraits.
    const paolaImg = options[2]!.querySelector("img.mention-option-bust") as HTMLImageElement;
    expect(paolaImg.getAttribute("src")).toBe(bustIcon("paola"));
    expect(options[3]!.textContent).toContain("Dead");
  });

  it("omits @everyone for dead senders and non-everyone channels", () => {
    const { rerender } = render(
      <MentionsProvider view={crewView(false)}>
        <ChatInput draftKey="global" enabled placeholder="Say..." onSend={vi.fn()} />
      </MentionsProvider>,
    );
    const box = screen.getByRole("combobox") as HTMLTextAreaElement;
    typeAt(box, "@");
    expect(screen.getAllByRole("option").some((o) => o.textContent?.includes("@everyone"))).toBe(false);

    rerender(
      <MentionsProvider view={crewView(true)}>
        <ChatInput draftKey="graveyard" enabled placeholder="Say..." onSend={vi.fn()} />
      </MentionsProvider>,
    );
    typeAt(box, "@");
    expect(screen.getAllByRole("option").some((o) => o.textContent?.includes("@everyone"))).toBe(false);
  });

  it("navigates with arrows, picks with Enter or Tab without sending, and sends on Enter when closed", () => {
    const onSend = vi.fn();
    render(
      <MentionsProvider view={crewView(true)}>
        <ChatInput draftKey="room-bridge" enabled placeholder="Say..." onSend={onSend} />
      </MentionsProvider>,
    );
    const box = screen.getByRole("combobox") as HTMLTextAreaElement;
    typeAt(box, "@");

    const options = screen.getAllByRole("option");
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]!.id);

    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBe(options[2]!.id);
    expect(options[2]!.getAttribute("aria-selected")).toBe("true");

    // Enter picks Paola Rinaldo without sending.
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("@prinaldo ");
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();

    // Tab picks from a second mention.
    typeAt(box, "@prinaldo @ch");
    fireEvent.keyDown(box, { key: "Tab" });
    expect(box.value).toBe("@prinaldo @cwang ");
    expect(onSend).not.toHaveBeenCalled();

    // Enter when closed sends the message.
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("@prinaldo @cwang ");
  });

  it("closes on Escape without sending or triggering window Escape layers", () => {
    const onSend = vi.fn();
    const roomLayerEscape = vi.fn();
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) roomLayerEscape();
    };
    window.addEventListener("keydown", onWindowKey);
    try {
      render(
        <MentionsProvider view={crewView(true)}>
          <ChatInput draftKey="global" enabled placeholder="Say..." onSend={onSend} />
        </MentionsProvider>,
      );
      const box = screen.getByRole("combobox") as HTMLTextAreaElement;
      box.focus();
      typeAt(box, "hello @p");
      expect(screen.getByRole("listbox")).toBeTruthy();

      fireEvent.keyDown(box, { key: "Escape" });
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(onSend).not.toHaveBeenCalled();
      expect(roomLayerEscape).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(box);
    } finally {
      window.removeEventListener("keydown", onWindowKey);
    }
  });

  it("picks on a single click, closes on blur, and resets on channel switch without storing list state in drafts", () => {
    const drafts = createDraftStore();
    const renderChannel = (channel: ChannelId) => (
      <MentionsProvider view={crewView(true)}>
        <ChatDraftsContext.Provider value={drafts}>
          <ChatInput draftKey={channel} enabled placeholder="Say..." onSend={vi.fn()} />
        </ChatDraftsContext.Provider>
      </MentionsProvider>
    );

    const { rerender } = render(renderChannel("global"));
    const box = screen.getByRole("combobox") as HTMLTextAreaElement;
    typeAt(box, "hi @pa");

    // One click picks immediately.
    const option = screen.getByRole("option", { name: "Paola Rinaldo (@prinaldo)" });
    fireEvent.pointerDown(option);
    fireEvent.click(option);
    expect(box.value).toBe("hi @prinaldo ");
    expect(screen.queryByRole("listbox")).toBeNull();

    // Draft holds only text (and optional height/as), never mention list state.
    expect(drafts.get("global")).toEqual({ text: "hi @prinaldo " });

    // Blur closes the list.
    typeAt(box, "hi @prinaldo @ch");
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.blur(box);
    expect(screen.queryByRole("listbox")).toBeNull();

    // Switching channel closes the list.
    typeAt(box, "hi @prinaldo @cha");
    expect(screen.getByRole("listbox")).toBeTruthy();
    rerender(renderChannel("th-1"));
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
