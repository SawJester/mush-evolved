import type { ReactElement, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameClientMessage } from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import type { GameTransport } from "./gameTransport.ts";
import { GameTransportProvider, GameTransportScope, useGameTransport } from "./gameTransportContext.tsx";

/** Renders what `GameView` wraps its tree in, and hands back the transport its components would get. */
function transportIn(scope: (probe: ReactNode) => ReactElement): GameTransport {
  let got: GameTransport | undefined;
  const Probe = () => {
    got = useGameTransport();
    return null;
  };
  renderToStaticMarkup(scope(<Probe />));
  if (!got) throw new Error("no transport");
  return got;
}

describe("GameTransportScope (#608)", () => {
  it("works without a provider, over GameView's own send (a replay, the design kit, <GameView send={spy} />)", () => {
    const spy = vi.fn<(msg: GameClientMessage) => void>();
    const t = transportIn((probe) => <GameTransportScope send={spy}>{probe}</GameTransportScope>);
    expect(t.isOpen()).toBe(true);
    expect(t.send({ type: "ready" } as never)).toBe(true);
    expect(t.request({ type: "ready" } as never, "r1")).toBe(true);
    expect(spy.mock.calls).toEqual([[{ type: "ready" }], [{ type: "ready", reqId: "r1" }]]);
  });

  it("sends nothing in a read-only view", () => {
    const t = transportIn((probe) => <GameTransportScope send={undefined}>{probe}</GameTransportScope>);
    expect(t.isOpen()).toBe(false);
    expect(t.send({ type: "ready" } as never)).toBe(false);
  });

  it("keeps GameScreen's live transport when there is one", () => {
    const live: GameTransport = { send: () => false, request: () => false, isOpen: () => false, subscribe: () => () => {}, onAck: () => () => {} };
    const spy = vi.fn();
    const t = transportIn((probe) => (
      <GameTransportProvider value={live}>
        <GameTransportScope send={spy}>{probe}</GameTransportScope>
      </GameTransportProvider>
    ));
    expect(t).toBe(live);
  });
});
