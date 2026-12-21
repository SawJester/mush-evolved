// A character's full-length portrait with things laid over it (skill slots, status effects, glory): the inspect panel's
// figure, also each seat's portrait on the post-game page (EndScreen.tsx's PostGameRow). The look and the sizing are
// inspect.css's (.inspect-figure, .inspect-figure-art, .inspect-art): cropped to the skill slots' height, and on phones
// (responsive.css) spanning the width with smaller slots and the crop centred on the same point of the art.

import type { ReactNode } from "react";

export function CharacterFigure({
  art,
  alt,
  fallback,
  className,
  children,
}: {
  /** The full-length art (`characterImage`); without it, `fallback` is drawn instead. */
  art: string | undefined;
  alt: string;
  fallback?: ReactNode;
  /** Extra class on the outer box, for a caller's own layout. */
  className?: string;
  /** Overlays, positioned against the art's box. */
  children?: ReactNode;
}) {
  return (
    <div className={className ? `inspect-figure ${className}` : "inspect-figure"}>
      <div className="inspect-figure-art">
        {art ? <img className="inspect-art" src={art} alt={alt} /> : fallback}
        {children}
      </div>
    </div>
  );
}
