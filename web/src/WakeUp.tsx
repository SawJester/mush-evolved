import { useEffect, useRef, useState } from "react";
import { onSceneDrawn } from "./sceneDrawn.ts";
import "./wakeUp.css";

/** Longest the overlay can stay up once playing, in case animationend never fires (e.g. animations disabled). */
const FALLBACK_MS = 3000;
/** Longest the intro holds on dark waiting for the room to be drawn (a slow connection, no room view) before playing anyway. */
const HOLD_MAX_MS = 5000;

/** `wake`: the full cryo wake-up, for boarding after picking a character. `fade`: a plain fade in from dark, for any other way in. */
export type Intro = "wake" | "fade";

/**
 * Played over the game on the way in. `wake` is waking from cryo sleep (the first time you join a ship):
 * the eye blinks open while a cold blur clears. `fade` just fades in from dark. Purely visual; it never blocks input.
 * Either holds on its first, dark frame until the room has been drawn (sceneDrawn.ts), so it doesn't play while the
 * game is still loading, which would make it stutter.
 */
export function WakeUp({ kind = "wake", onDone }: { kind?: Intro; onDone: () => void }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (playing) return;
    const play = () => setPlaying(true);
    const unsubscribe = onSceneDrawn(play);
    const timer = setTimeout(play, HOLD_MAX_MS);
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [playing]);
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(onDone, FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [playing, onDone]);

  return (
    <div
      className={`wake${kind === "fade" ? " wake-fade-only" : ""}${playing ? "" : " wake-hold"}`}
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onDone();
      }}
    >
      {kind === "wake" && <div className="wake-eye" />}
    </div>
  );
}

/**
 * Tells screen-reader users the game is ready once the (aria-hidden) wake-up intro ends.
 * The text is captured when the intro ends, so later cycle changes don't re-announce it.
 */
export function WakeUpAnnouncement({ waking, text }: { waking: boolean; text: string }) {
  const wasWaking = useRef(waking);
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    if (wasWaking.current && !waking) setAnnounced(text);
    wasWaking.current = waking;
  }, [waking, text]);
  return (
    <p role="status" className="sr-only">
      {announced}
    </p>
  );
}
