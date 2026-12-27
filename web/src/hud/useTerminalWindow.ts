import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Which terminal's window (or turret view) this tab has open. It follows where the server has you (`seatedAt`, the
 * equipment id of your `occupancy` spot; null elsewhere), so with the game open in several tabs, opening or closing a
 * terminal in one does so in all of them (owner, 2026-12-26), and so does the server ending your use of it (attacked,
 * watching a camera, a wheelchair push; #861).
 *
 * Your own opening shows at once, before the server answers. Until it has, where the server has you is from before this
 * opening, and says nothing about it (the answer comes ahead of the views that show it). A terminal you closed again
 * before the server seated you stays closed. Loading with you seated opens nothing: you get up (IsoRoom.tsx).
 *
 * `follow`: false when the seat isn't yours to use (a replay, a watched teammate), which opens nothing by itself.
 * `forget` runs when the server, not this tab, closes or changes the window.
 */
export function useTerminalWindow(seatedAt: string | null, follow: boolean, forget: () => void): { terminalId: string | null; open: (id: string, answered: Promise<{ ok: boolean } | void>) => void; close: () => void } {
  const [terminalId, setTerminalId] = useState<string | null>(null);
  /** The latest opening still waiting for its answer. */
  const opening = useRef<object | null>(null);
  /** Terminals this tab opened that the server hasn't shown you at yet, oldest first. */
  const asked = useRef<{ id: string }[]>([]);
  const seatedBefore = useRef(seatedAt);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the server's word on where you are moves it; the rest is read as it stands then.
  useEffect(() => {
    const before = seatedBefore.current;
    seatedBefore.current = seatedAt;
    if (before === seatedAt) return;
    const mine = asked.current.findIndex((a) => a.id === seatedAt);
    asked.current.splice(0, mine + 1);
    if (opening.current || seatedAt === terminalId) return;
    if (seatedAt === null) {
      if (before !== terminalId) return;
    } else if (!follow || asked.current.length > 0 || (mine >= 0 && terminalId === null)) return;
    setTerminalId(seatedAt);
    forget();
  }, [seatedAt]);
  const open = useCallback((id: string, answered: Promise<{ ok: boolean } | void>) => {
    const token = { id };
    opening.current = token;
    asked.current.push(token);
    const done = (outcome?: { ok: boolean } | void) => {
      if (opening.current === token) opening.current = null;
      // Refused, or the server already had you there (your closing walk was refused, say): no change of seat will come to
      // clear it. With an earlier opening still to be seen, one will.
      const alreadyThere = seatedBefore.current === id && asked.current[0] === token;
      if (!outcome?.ok || alreadyThere) asked.current = asked.current.filter((a) => a !== token);
    };
    answered.then(done, () => done());
    setTerminalId(id);
  }, []);
  const close = useCallback(() => setTerminalId(null), []);
  return { terminalId, open, close };
}
