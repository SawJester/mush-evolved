// Phones: the on-screen keyboard covers the bottom of the room view instead of squeezing it (owner, 2026-11-27).
//
// The viewport meta's interactive-widget=resizes-content shrinks the page (and 100dvh) when the keyboard opens, which
// the chat input wants: its feed and field get everything above the keyboard. In the room view that would shrink the
// notes and inventory panels and lift the peek bar over the keyboard, though you never need the peek bar while typing.
// So while a text field in the room view has focus, the game keeps the height it had before the keyboard opened
// (--game-height on main.game, responsive.css), and the keyboard draws over the peek bar and the bottom nav. The
// browser still scrolls the page to keep the caret in sight if it goes under the keyboard.
//
// It also marks main.game with data-keyboard while a text field has focus and the keyboard is up, which hides the
// bottom nav and peek bar while typing in chat (responsive.css). Focus alone isn't enough: closing the keyboard
// (Android's back button) leaves the field focused, and the nav has to come back then.

import { type RefObject, useEffect } from "react";

/** Below the height with no keyboard by more than this: the keyboard is up. Browser bars hiding move it by less. */
const KEYBOARD_MIN_PX = 150;

const TEXT_FIELD = "textarea, input:not([type=checkbox], [type=radio], [type=range], [type=button], [type=submit], [type=reset], [type=file], [type=color])";

const textField = (): HTMLElement | null => {
  const el = document.activeElement;
  return el instanceof HTMLElement && (el.isContentEditable || el.matches(TEXT_FIELD)) ? el : null;
};

/** The visible height, in layout pixels so pinch zoom doesn't count. iOS shrinks only the visual viewport. */
const visibleHeight = (): number => {
  const vv = window.visualViewport;
  return vv ? Math.min(window.innerHeight, vv.height * vv.scale) : window.innerHeight;
};

export function useKeyboardOverRoom(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const main = ref.current;
    if (!enabled || !main) return;
    // The window's width and heights with no keyboard up: taken whenever no text field has focus.
    const measure = () => ({ width: window.innerWidth, height: window.innerHeight, visible: visibleHeight() });
    let full = measure();
    const sync = () => {
      const field = textField();
      if (!field) {
        full = measure();
        main.style.removeProperty("--game-height");
        delete main.dataset.keyboard;
        return;
      }
      // Turned while typing: the old heights are wrong and the new ones aren't known.
      const turned = window.innerWidth !== full.width;
      if (field.closest(".room-view")) {
        // Let the page size itself after a turn.
        if (turned) main.style.removeProperty("--game-height");
        else main.style.setProperty("--game-height", `${full.height}px`);
      } else {
        main.style.removeProperty("--game-height");
      }
      // After a turn, guess the keyboard is still up, as it was when typing started.
      const keyboard = turned || visibleHeight() < full.visible - KEYBOARD_MIN_PX;
      if (keyboard) main.dataset.keyboard = "";
      else delete main.dataset.keyboard;
    };
    // focusout fires before focus lands on the next field, so check once it has.
    const later = () => requestAnimationFrame(sync);
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", later);
    window.addEventListener("resize", sync);
    window.visualViewport?.addEventListener("resize", sync);
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", later);
      window.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("resize", sync);
      main.style.removeProperty("--game-height");
      delete main.dataset.keyboard;
    };
  }, [ref, enabled]);
}
