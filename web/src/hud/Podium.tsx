// A standing sprite on its podium (styles/podium.css), or the bare podium when nobody stands on it. Decorative: the
// caller names who it is. Used by the character picker and the Icarus's seats.

import type { CharacterId } from "@mush2/shared";
import { standingSprite } from "../art/assets.ts";
import { UnknownFigure } from "./UnknownFigure.tsx";

/** `unknown` stands the unknown crew member (#576) on it instead of a character. */
export function Podium({ character, unknown = false }: { character?: CharacterId | undefined; unknown?: boolean }) {
  return (
    <span className="pod-figure" aria-hidden="true">
      <span className="pod-podium" />
      {unknown && <UnknownFigure className="pod-sprite" width={32} height={48} />}
      {!unknown && character && <span className="pod-sprite" style={standingSprite(character)} />}
    </span>
  );
}
