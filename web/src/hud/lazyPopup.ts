// Popups mounted on first use. Feeds draw hundreds of rows, and a Base UI Root, Trigger, Portal and Positioner for each
// row's timestamp or "⋯" menu was most of a row's cost. Until the player reaches for one, the row draws a plain stand-in
// that looks the same; the first hover (mouse or pen), tap, click or key press mounts the real popup and hands the
// interaction over, so it opens as if it had been there all along. Once mounted it stays mounted.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

type Arm = "hover" | "press";

export interface StandInProps {
  onPointerEnter: (event: PointerEvent<HTMLElement>) => void;
  onClick: (event: MouseEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  role?: "button";
  tabIndex?: number;
}

export interface LazyPopup {
  /** Whether to render the real popup (its trigger takes `triggerRef`) instead of the stand-in. */
  armed: boolean;
  /** Spread onto the stand-in. */
  standIn: StandInProps;
  triggerRef: (element: HTMLElement | null) => void;
}

/**
 * `native`: the trigger is a `<button>`. Otherwise the stand-in gets what Base UI gives a non-native trigger (a button
 * role, a tab stop, Enter and Space), so keyboard users can reach it before it is mounted.
 */
export function useLazyPopup({ native = true }: { native?: boolean } = {}): LazyPopup {
  const [armed, setArmed] = useState<Arm | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const refocus = useRef(false);
  const handedOver = useRef(false);
  const triggerRef = useCallback((element: HTMLElement | null) => {
    trigger.current = element;
  }, []);

  // The stand-in's DOM node is replaced, so give focus to the real trigger if the stand-in had it.
  useLayoutEffect(() => {
    if (armed && refocus.current) {
      refocus.current = false;
      trigger.current?.focus();
    }
  }, [armed]);

  // Replay what armed it once the trigger's own listeners are attached (child effects run first). Guarded so a
  // StrictMode re-run doesn't click twice and close it again.
  useEffect(() => {
    const element = trigger.current;
    if (!armed || !element || handedOver.current) return;
    handedOver.current = true;
    if (armed === "press") element.click();
    // The pointer is already inside, so the trigger never saw it enter; its own hover delay takes it from here.
    else if (element.matches(":hover")) element.dispatchEvent(new globalThis.MouseEvent("mouseenter"));
  }, [armed]);

  const press = (event: { currentTarget: HTMLElement }) => {
    refocus.current = document.activeElement === event.currentTarget;
    setArmed("press");
  };
  const standIn: StandInProps = {
    onPointerEnter(event) {
      if (event.pointerType !== "touch") setArmed("hover");
    },
    onClick: press,
  };
  if (!native) {
    standIn.role = "button";
    standIn.tabIndex = 0;
    standIn.onKeyDown = (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      press(event);
    };
  }
  return { armed: armed !== null, standIn, triggerRef };
}
