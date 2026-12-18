// Everyone a view places: you plus the other players, or the other players alone when the view has no real self
// (an observer, #652, whose `you` is a placeholder and must never be drawn or counted as a crewmate).

/** `view.you` and `view.players` as one list, you first; just `view.players` when `observer`. */
export function allPeople<Y, P>(view: { you: Y; players: readonly P[] }, observer = false): (Y | P)[] {
  return observer ? [...view.players] : [view.you, ...view.players];
}
