// New room log lines over who or what they came from, fading after 5 seconds (#927; which lines, `scene/logPops.ts`).
// A layer of its own over the room panel, not in the zoomed world, so the text keeps one readable size and always stays
// inside the panel. Each stack is placed again on every frame (`popLayout.ts`), so it follows its source as they walk
// and the camera moves, clear of names, badges, bars, speech bubbles and the HUD's cards.
//
// Hidden from screen readers: the announcer (announce.ts) already reads new lines. It takes no pointer events.

import { memo, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { WARNING_ICON } from "../art/assets.ts";
import { LogText } from "../emotes/LogText.tsx";
import { MAX_POPS, type LogPop } from "../scene/logPops.ts";
import { POP_MS } from "../scene/useLogPops.ts";
import { placeStacks, type Box } from "./popLayout.ts";
import type { FrameTarget } from "./scene.ts";

/** Lines over one thing, oldest first. */
export interface PopStack {
  key: string;
  /** Its sprite's box in the scene, and the walker it moves with, if any; null for the fixed spot. */
  over: (Box & { walker?: string }) | null;
  pops: LogPop[];
}

/** The HUD's cards and buttons that always stand over the room view (GameView): lines keep off them. */
const HUD = [".self-hud-top", ".room-top-right", ".room-top-left", ".room-corner", ".zoom-controls", ".inventory-controls", ".ship-controls", ".tip-card", ".peek-bar"].map((c) => `.room-view > ${c}, .room-view > * > ${c}`).join(", ");

/** The bob of the status badges (iso.css `status-bob`), in room pixels. */
const BOB = 2;

/** What is over people's heads (SceneOverlay), in room pixels from its walker's place. */
interface Overhead extends Box {
  walker: string;
}

/** Everything over the heads in `room`, measured from the DOM without its transforms, so animations don't move it. */
function overheads(room: HTMLElement): Overhead[] {
  return [...room.querySelectorAll<HTMLElement>(".iso-badge-anchor")].flatMap((anchor) =>
    ([...anchor.children] as HTMLElement[]).map((el) => {
      // An all-seeing replay's Mush icon stands out to the left of the name.
      const role = el.querySelector<HTMLElement>(":scope > .overhead-role");
      const left = role ? role.offsetWidth + 2 : 0;
      const height = Math.max(el.offsetHeight, role?.offsetHeight ?? 0);
      return {
        walker: anchor.dataset.walker!,
        // Each is centred over the head by a translate of half its width.
        x: anchor.offsetLeft + el.offsetLeft - el.offsetWidth / 2 - left,
        y: anchor.offsetTop + el.offsetTop + el.offsetHeight - height - BOB,
        width: el.offsetWidth + left,
        height: height + BOB,
      };
    }),
  );
}

export function LogPopLayer({ stacks, panel, zoom, ref }: { stacks: readonly PopStack[]; panel: { width: number; height: number }; zoom: number; ref?: Ref<FrameTarget> }) {
  const layer = useRef<HTMLDivElement>(null);
  /** Sizes read once per commit, not on every frame. */
  const measured = useRef<{ nodes: HTMLElement[]; sizes: { width: number; height: number }[]; heads: Overhead[]; hud: Box[] }>({ nodes: [], sizes: [], heads: [], hud: [] });
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el || stacks.length === 0) return;
    const nodes = [...el.children] as HTMLElement[];
    const from = el.getBoundingClientRect();
    measured.current = {
      nodes,
      sizes: nodes.map((n) => ({ width: n.offsetWidth, height: n.offsetHeight })),
      heads: el.parentElement ? overheads(el.parentElement) : [],
      hud: [...(el.closest(".room-view")?.querySelectorAll(HUD) ?? [])].map((h) => {
        const r = h.getBoundingClientRect();
        return { x: r.left - from.left, y: r.top - from.top, width: r.width, height: r.height };
      }).filter((b) => b.width > 0 && b.height > 0),
    };
  });
  useImperativeHandle(ref, () => ({
    setFrame({ camera, offsetOf }) {
      if (stacks.length === 0) return;
      const { nodes, sizes, heads, hud } = measured.current;
      const onPanel = (b: Box, walker: string | undefined): Box => {
        const o = walker === undefined ? { x: 0, y: 0 } : offsetOf(walker);
        return { x: (b.x + o.x + camera.x) * zoom, y: (b.y + o.y + camera.y) * zoom, width: b.width * zoom, height: b.height * zoom };
      };
      const places = placeStacks(
        stacks.map((s, i) => ({ width: sizes[i]?.width ?? 0, height: sizes[i]?.height ?? 0, over: s.over && onPanel(s.over, s.over.walker) })),
        [...hud, ...heads.map((h) => onPanel(h, h.walker))],
        panel,
      );
      places.forEach(({ x, y }, i) => {
        const node = nodes[i];
        const transform = `translate(${x}px, ${y}px)`;
        if (node && node.style.transform !== transform) node.style.transform = transform;
      });
    },
  }));
  return (
    <div ref={layer} className="log-pops" aria-hidden="true">
      {stacks.map((s) => (
        <div key={s.key} className="log-pop-stack" data-over={s.key}>
          {s.pops.slice(-MAX_POPS).map((p) => (
            <Line key={p.id} pop={p} />
          ))}
        </div>
      ))}
    </div>
  );
}

const Line = memo(function Line({ pop: { entry, at } }: { pop: LogPop }) {
  // Drawn again partway (its source just appeared, or left), it picks its fade up where it was.
  const [age] = useState(() => Math.round(performance.now() - at));
  const level = entry.level === "warning" || entry.level === "danger" ? entry.level : undefined;
  return (
    <div className={`log-pop${level ? ` ${level}` : ""}`} style={{ "--pop-ms": `${POP_MS}ms`, "--pop-age": `${age}ms` } as CSSProperties}>
      {level && <img src={WARNING_ICON} alt="" />}
      <span>
        <LogText entry={entry} />
      </span>
    </div>
  );
});
