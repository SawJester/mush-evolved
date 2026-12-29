// Where the log lines popping up in the room view go (#927). Pure. Everything is in the room panel's pixels.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A stack of lines to place. */
export interface Stack {
  width: number;
  height: number;
  /** What it goes over, or null for the fixed spot at the panel's top middle. */
  over: Box | null;
}

/** Space kept round a stack, and between it and the panel's edge. */
const GAP = 2;
const EDGE = 4;

const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width + GAP && b.x < a.x + a.width + GAP && a.y < b.y + b.height + GAP && b.y < a.y + a.height + GAP;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

/** `box` moved up (-1) or down (1) past everything in its way, or null if that takes it out of the panel. */
function slide(box: Box, dir: 1 | -1, taken: readonly Box[], panelHeight: number): Box | null {
  let at = box;
  for (;;) {
    if (at.y < EDGE || at.y + at.height > panelHeight - EDGE) return null;
    const hit = taken.find((t) => overlaps(at, t));
    if (!hit) return at;
    at = { ...at, y: dir < 0 ? hit.y - GAP - at.height : hit.y + hit.height + GAP };
  }
}

/**
 * The top-left corner of each of `stacks`, in their order: just over what each is about, moved up past `obstacles`
 * (names, badges, bars, speech bubbles, the HUD's cards) and each other, or below it when there is no room above.
 * Always inside `panel`, even when what it is about isn't, or when there is no free place left (then it overlaps).
 */
export function placeStacks(stacks: readonly Stack[], obstacles: readonly Box[], panel: { width: number; height: number }): { x: number; y: number }[] {
  const taken = [...obstacles];
  const placed: { x: number; y: number }[] = [];
  // The fixed spot first, then from the bottom up, so a stack in front keeps its place and the ones behind move up over it.
  const order = stacks.map((_, i) => i).sort((a, b) => (stacks[b]!.over?.y ?? Infinity) - (stacks[a]!.over?.y ?? Infinity) || a - b);
  for (const i of order) {
    const { width, height, over } = stacks[i]!;
    const middle = over ? over.x + over.width / 2 : panel.width / 2;
    const inside = (y: number): Box => ({
      x: Math.round(clamp(middle - width / 2, EDGE, Math.max(EDGE, panel.width - EDGE - width))),
      y: Math.round(clamp(y, EDGE, Math.max(EDGE, panel.height - EDGE - height))),
      width,
      height,
    });
    const start = inside(over ? over.y - GAP - height : EDGE);
    const box = (over && slide(start, -1, taken, panel.height)) ?? slide(over ? inside(over.y + over.height + GAP) : start, 1, taken, panel.height) ?? start;
    taken.push(box);
    placed[i] = { x: box.x, y: box.y };
  }
  return placed;
}
