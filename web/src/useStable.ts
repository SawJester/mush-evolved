// A callback with a fixed identity that always invokes the latest closure, so memoized children don't re-render when
// their parent creates fresh inline handlers on each update (#785).

import { useCallback, useLayoutEffect, useRef } from "react";

export function useStable<Args extends unknown[], R>(fn: (...args: Args) => R): (...args: Args) => R {
  const ref = useRef(fn);
  useLayoutEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: Args) => ref.current(...args), []);
}
