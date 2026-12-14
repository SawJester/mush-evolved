import { useLayoutEffect, useRef } from "react";

/**
 * A one-line title that sits beside a regular icon button (the iTrackie's title and its ⋯ menu): drawn large, and if it
 * doesn't fit on one line at that size, marked `data-long` so its CSS drops it to one smaller size and lets it wrap onto
 * a second row; past two rows it is cut with an ellipsis, never shrunk further. Measured unwrapped, at the large size. Refits when `content` changes, when the title is resized, and when a web font
 * finishes loading (the display font changes the width without resizing the box).
 */
export function useTitleFit<T extends HTMLElement>(content: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    void content;
    const title = ref.current;
    if (!title) return;
    const fit = () => {
      delete title.dataset.long;
      if (title.scrollWidth > title.clientWidth) title.dataset.long = "";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(title);
    // Absent in jsdom (the web tests).
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }, [content]);
  return ref;
}
