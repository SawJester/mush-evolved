import { useSyncExternalStore } from "react";
import { ratio, subscribeDevicePixelRatio } from "./devicePixels.ts";

/** The current devicePixelRatio, re-rendering when it changes. */
export function useDevicePixelRatio(): number {
  return useSyncExternalStore(subscribeDevicePixelRatio, ratio, () => 1);
}
