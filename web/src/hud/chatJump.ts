// Going to one message from outside its feed (#618: a chat search hit). The iTrackie opens the message's tab, thread,
// feature or channel and sets the target here; the feed showing that channel (`Thread`, or `RoomLog` for room chat)
// turns to the message's page, scrolls to it, highlights it and calls `done`. One target at a time; a new one replaces it.

import { createContext, useContext } from "react";
import type { ChannelId } from "@mush2/shared";

export interface JumpTarget {
  channel: ChannelId;
  seq: number;
  /** From the keyboard: focus follows to the message. */
  focus: boolean;
  /** Tells two jumps to the same message apart. */
  id: number;
}

export interface ChatJump {
  target: JumpTarget | null;
  /** The feed reached the target (or gave up on it): clears it, so remounting the feed doesn't jump again. */
  done: (id: number) => void;
}

export const ChatJumpContext = createContext<ChatJump | null>(null);

/** The pending jump into `channel`, if there is one. */
export function useJumpTarget(channel: ChannelId): { target: JumpTarget | null; done: (id: number) => void } {
  const jump = useContext(ChatJumpContext);
  return { target: jump?.target?.channel === channel ? jump.target : null, done: jump?.done ?? noop };
}

const noop = () => {};

/** How long a jumped-to message stays highlighted (`[data-jumped]` in chat.css). */
const HIGHLIGHT_MS = 2000;

/**
 * Scrolls the feed so `row` is in the middle of its scroll area, without scrolling anything outside it, and highlights
 * it for a moment. With `focus`, the row takes focus (which marks it read, like any focus).
 */
export function revealJumped(row: HTMLElement, focus: boolean): void {
  const viewport = row.closest<HTMLElement>(".scroll-viewport");
  if (viewport) {
    const offset = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
    viewport.scrollTop += offset - Math.max(0, (viewport.clientHeight - row.offsetHeight) / 2);
  }
  if (focus) row.focus({ preventScroll: true });
  // Not React state: rows are memoized and this is a passing effect. React never sets the attribute, so never clears it.
  row.setAttribute("data-jumped", "");
  setTimeout(() => row.removeAttribute("data-jumped"), HIGHLIGHT_MS);
}
