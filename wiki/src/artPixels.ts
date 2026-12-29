// The room pictures and equipment sprites at a whole number of device pixels per art pixel, as the game draws its rooms
// (web/src/iso/devicePixels.ts), at any browser zoom or screen scaling. Runs in the browser on the pages that show them.

import { cssZoom, pixelBase, ratio, subscribeDevicePixelRatio } from "../../web/src/iso/devicePixels.ts";

/**
 * CSS pixels per art pixel for a picture `width` art pixels wide in `available` CSS pixels: the game's scale, or the
 * largest whole number of device pixels under it that fits. Never under one device pixel: a wider picture scrolls.
 */
export function pictureScale(width: number, available: number, dpr: number): number {
  const fits = Math.floor((available * dpr) / width + 1e-3);
  return Math.max(1, Math.min(pixelBase(dpr), fits)) / dpr;
}

function sizePictures(): void {
  const dpr = ratio();
  document.documentElement.style.setProperty("--art-px", String(cssZoom(1, dpr)));
  for (const img of document.querySelectorAll<HTMLImageElement>(".wiki-room-scroll > .wiki-room-picture")) {
    const box = img.parentElement!;
    const width = Number(img.getAttribute("width"));
    const scale = pictureScale(width, box.clientWidth, dpr);
    const size = `${width * scale}px`;
    if (img.style.width === size) continue;
    img.style.maxWidth = "none";
    img.style.width = size;
    // A picture that scrolls starts at the equipment it picks out, or at its middle.
    box.scrollLeft = Number(img.dataset.focusX ?? width / 2) * scale - box.clientWidth / 2;
  }
}

if (typeof document !== "undefined") {
  sizePictures();
  subscribeDevicePixelRatio(sizePictures);
  window.addEventListener("resize", sizePictures);
}
