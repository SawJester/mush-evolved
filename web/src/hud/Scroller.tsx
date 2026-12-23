import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { ScrollArea } from "@base-ui/react/scroll-area";

/**
 * Scroll area that sticks to the bottom when new items arrive, when content grows while at the bottom (an outbox row
 * replaced by a taller server message, or an image loading), and again when it becomes visible (a hidden panel on the
 * phone layout or a kept-mounted tab/thread can't scroll while hidden). It also stays at the bottom when the viewport
 * shrinks while it's there, as when the phone keyboard opens under a chat box. With `top`, it goes to the top instead:
 * an older chat page is read from its start (owner, 2026-11-08, #355).
 */
export function Scroller({
  items,
  scrollKey,
  top = false,
  children,
}: {
  items: number;
  /** Back to the anchor when it changes too (another page of a thread). */
  scrollKey?: unknown;
  /** Anchor at the top rather than the bottom. */
  top?: boolean;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atTop = useRef(top);
  atTop.current = top;
  // Whether the last scroll left it at the bottom, and the scrollTop set by our own pin-to-bottom so a delayed scroll
  // event after content grows doesn't clear `atBottom` before the ResizeObserver catches up.
  const atBottom = useRef(!top);
  const pinnedScrollTop = useRef<number | null>(null);

  const pinToAnchor = useCallback((el: HTMLDivElement) => {
    el.scrollTop = atTop.current ? 0 : el.scrollHeight;
    atBottom.current = !atTop.current;
    pinnedScrollTop.current = atTop.current ? null : el.scrollTop;
  }, []);

  // Layout effect so `scrollTop` is at the anchor before paint and before Base UI's microtask measures thumb position.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `items`, `scrollKey` and `top` only trigger the scroll.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (el) pinToAnchor(el);
  }, [items, scrollKey, top, pinToAnchor]);

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    let wasHidden = el.clientHeight === 0;
    const onScroll = () => {
      if (el.clientHeight === 0) return;
      if (pinnedScrollTop.current !== null && el.scrollTop === pinnedScrollTop.current) {
        pinnedScrollTop.current = null;
        return;
      }
      pinnedScrollTop.current = null;
      atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 4;
    };
    const observer = new ResizeObserver(() => {
      if (wasHidden && el.clientHeight > 0) pinToAnchor(el);
      else if (!atTop.current && atBottom.current && el.clientHeight > 0) pinToAnchor(el);
      wasHidden = el.clientHeight === 0;
    });
    el.addEventListener("scroll", onScroll, { passive: true });
    observer.observe(el);
    if (content.current) observer.observe(content.current);
    return () => {
      el.removeEventListener("scroll", onScroll);
      observer.disconnect();
    };
  }, [pinToAnchor]);
  return (
    <ScrollFrame viewport={viewport} content={content}>
      {children}
    </ScrollFrame>
  );
}

/** The scroll area itself: viewport, content and scroll bar, with no scrolling of its own. */
export function ScrollFrame({ viewport, content, className, children }: { viewport: RefObject<HTMLDivElement | null>; content: RefObject<HTMLDivElement | null>; className?: string; children: ReactNode }) {
  return (
    <ScrollArea.Root className="scroll-root">
      <ScrollArea.Viewport ref={viewport} className={className ? `scroll-viewport ${className}` : "scroll-viewport"}>
        {/* ScrollArea.Content lets Base UI observe content height changes so the thumb resizes and stays flush at the bottom. */}
        <ScrollArea.Content ref={content} className="scroll-content" style={{ minWidth: 0 }}>
          {children}
        </ScrollArea.Content>
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar className="scroll-bar" orientation="vertical">
        <ScrollArea.Thumb className="scroll-thumb" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}
