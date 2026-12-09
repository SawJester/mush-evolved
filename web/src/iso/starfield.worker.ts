// Makes the star field tiles (starfield.ts) off the main thread, for the lobby's preload: the cruising sky takes
// about 0.1 s to make, enough to stutter whatever animates meanwhile. Each layer is sent back as it is made, cruising
// ones first, its pixels transferred rather than copied. The worker says "ready" once loaded, and is sent the sizes
// only then (as checks.worker.ts does: messages posted while a module worker loads were sometimes lost).

import { ftlStarfield, ftlStarLayer, starfield, type StarfieldImage, starLayer } from "./starfield.ts";

export type SkyLayerName = "sky" | "stars" | "ftlSky" | "ftlStars";
export interface SkyRequest {
  skySize: number;
  starsSize: number;
}
export type SkyReply = { ready: true } | { layer: SkyLayerName; image: StarfieldImage };

self.addEventListener("message", (e: MessageEvent<SkyRequest>) => {
  const { skySize, starsSize } = e.data;
  const layers: [SkyLayerName, () => StarfieldImage][] = [
    ["sky", () => starfield(skySize)],
    ["stars", () => starLayer(starsSize)],
    ["ftlSky", () => ftlStarfield(skySize)],
    ["ftlStars", () => ftlStarLayer(starsSize)],
  ];
  for (const [layer, make] of layers) {
    const image = make();
    self.postMessage({ layer, image } satisfies SkyReply, { transfer: [image.rgba.buffer] });
  }
});
self.postMessage({ ready: true } satisfies SkyReply);
