// The unknown crew member (#576): a body shown without saying who it is, as a white question mark on a black oval
// (placeholder art, owner 2026-12-09). Used for the anonymous living alpha Mush in the crew popover and the picker's Random card.
// Sized like the sprite it stands in for: a 32x48 standing sprite or a portrait.

import type { CSSProperties } from "react";

export function UnknownFigure({ width, height, className, label }: { width: number; height: number; className?: string; label?: string }) {
  const style = { width, height, fontSize: Math.max(8, Math.round(height * 0.6)) } as CSSProperties;
  const classes = className ? `unknown-figure ${className}` : "unknown-figure";
  // Decorative unless labelled: the caller usually names it nearby.
  return label ? (
    <span className={classes} style={style} role="img" aria-label={label}>
      ?
    </span>
  ) : (
    <span className={classes} style={style} aria-hidden="true">
      ?
    </span>
  );
}
