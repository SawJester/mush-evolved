import type { ReactNode } from "react";

/**
 * The body of a game tooltip, in a fixed order (owner, 2026-12-18): a bold heading (with an optional icon), then this
 * game's state in regular text, then a divider and the description, which is the same in every game, as muted `.sub`
 * text. Game state is never `.sub`. Put it inside a `.tooltip` popup.
 *
 * `state` may render nothing (a list with nothing to list); the divider is drawn only when the state block has content
 * and a description follows (`.game-tip-state:not(:empty) + .game-tip-about` in top-bar.css).
 */
export function GameTip({ icon, head, state, about }: { icon?: string; head: ReactNode; state?: ReactNode; about?: ReactNode }) {
  return (
    <div className="game-tip">
      <strong className="game-tip-head">
        {icon !== undefined && <img src={icon} alt="" />}
        {head}
      </strong>
      {state !== undefined && <div className="game-tip-state">{state}</div>}
      {about !== undefined && <div className="game-tip-about sub">{about}</div>}
    </div>
  );
}
