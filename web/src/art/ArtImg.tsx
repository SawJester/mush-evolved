// An <img> for Mush art whose visible pixels don't fill the file's canvas (bounds from artBounds.ts):
// - fit="center" keeps the canvas size and shifts the art into its middle, by whole source pixels, as a percentage
//   of the image's own size, so it stays right at any UI scale, zoom or device pixel ratio.
// - fit="trim" makes the element exactly the art's size: a <span class="art-trim"> with the art's aspect ratio, the
//   canvas cropped away. Size it by setting the span's width or height in a class; by default it is the art's own
//   size in CSS px (scale it with `zoom`, as other art is).
// An image whose art fills its canvas (or that isn't measured) renders as a plain <img>.

import type { CSSProperties, ImgHTMLAttributes } from "react";
import { artBounds, centerShift } from "./artBounds.ts";

const pct = (n: number) => `${(n * 100).toFixed(4).replace(/\.?0+$/, "")}%`;

export function ArtImg({ src, fit, className, style, alt = "", ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src: string; fit: "center" | "trim" }) {
  const b = artBounds(src);
  if (!b) return <img src={src} alt={alt} className={className} style={style} {...rest} />;
  if (fit === "center") {
    const s = centerShift(b);
    const translate = s.x || s.y ? `${pct(s.x / b.width)} ${pct(s.y / b.height)}` : undefined;
    return <img src={src} alt={alt} className={className} style={translate ? { ...style, translate } : style} {...rest} />;
  }
  const box = {
    "--trim-w": b.artWidth,
    "--trim-h": b.artHeight,
    aspectRatio: `${b.artWidth} / ${b.artHeight}`,
  } as CSSProperties;
  const img: CSSProperties = {
    width: pct(b.width / b.artWidth),
    left: pct(-b.x / b.artWidth),
    top: pct(-b.y / b.artHeight),
  };
  return (
    <span className={className ? `art-trim ${className}` : "art-trim"} style={{ ...box, ...style }}>
      <img src={src} alt={alt} style={img} {...rest} />
    </span>
  );
}
