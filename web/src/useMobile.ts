import { useSyncExternalStore } from "react";

/** Keep in sync with the `@media (max-width: 1023px)` block in styles/responsive.css. */
const MOBILE_QUERY = "(max-width: 1023px)";

// Read on use, not at import, so a test file's own matchMedia counts even when another file loaded this module first.
const mobileQuery = () => window.matchMedia(MOBILE_QUERY);
const subscribe = (onChange: () => void) => {
  const query = mobileQuery();
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** True when the tabbed phone layout is active (bottom nav, one panel at a time). */
export function useMobile(): boolean {
  return useSyncExternalStore(subscribe, () => mobileQuery().matches);
}
