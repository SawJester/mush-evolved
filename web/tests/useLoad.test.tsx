// @vitest-environment jsdom
//
// The shared loading hook (#692): loading, failed and ready; Try again; no stale answer after a cancel; 429 waits.

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/i18n/index.ts";
import { throwIfRateLimited } from "../src/account/api.ts";
import { LOADING_DELAY_MS, LoadedView, type Loaded, useLoad } from "../src/useLoad.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useLoad (#692)", () => {
  it("shows loading, then the value; a failure offers Try again, which loads again", async () => {
    const answers = [deferred<string>(), deferred<string>()];
    let call = 0;
    const { result } = renderHook(() => useLoad(() => answers[call++].promise, []));
    expect(result.current.status).toBe("loading");
    await act(async () => answers[0].reject(new Error("503")));
    expect(result.current.status).toBe("error");
    act(() => (result.current as Extract<Loaded<string>, { status: "error" }>).retry());
    expect(result.current.status).toBe("loading");
    await act(async () => answers[1].resolve("ready"));
    expect(result.current).toMatchObject({ status: "ok", value: "ready" });
  });

  it("never shows an answer for earlier inputs, and cancels its request", async () => {
    const answers: Record<string, ReturnType<typeof deferred<string>>> = { a: deferred(), b: deferred() };
    const signals: Record<string, AbortSignal> = {};
    const { result, rerender } = renderHook(
      ({ id }) =>
        useLoad(
          (signal) => {
            signals[id] = signal;
            return answers[id].promise;
          },
          [id],
        ),
      { initialProps: { id: "a" } },
    );
    rerender({ id: "b" });
    expect(signals.a.aborted).toBe(true);
    // "a" answers late: it never lands.
    await act(async () => answers.a.resolve("A"));
    expect(result.current.status).toBe("loading");
    await act(async () => answers.b.resolve("B"));
    expect(result.current).toMatchObject({ status: "ok", value: "B" });
  });

  it("says loading on the first render with new inputs, never the old answer", async () => {
    const { result, rerender } = renderHook(({ id }) => useLoad(async () => id.toUpperCase(), [id]), { initialProps: { id: "a" } });
    await act(async () => {});
    expect(result.current).toMatchObject({ status: "ok", value: "A" });
    rerender({ id: "b" });
    expect(result.current.status).toBe("loading");
    await act(async () => {});
    expect(result.current).toMatchObject({ status: "ok", value: "B" });
  });

  it("aborts on unmount", () => {
    let seen: AbortSignal | undefined;
    const { unmount } = renderHook(() =>
      useLoad((signal) => {
        seen = signal;
        return new Promise<string>(() => {});
      }, []),
    );
    unmount();
    expect(seen?.aborted).toBe(true);
  });

  it("over the rate limit, says so and asks again once Retry-After has passed", async () => {
    vi.useFakeTimers();
    let call = 0;
    const { result } = renderHook(() =>
      useLoad(async () => {
        call++;
        if (call === 1) throwIfRateLimited(new Response(null, { status: 429, headers: { "Retry-After": "2" } }));
        return "ready";
      }, []),
    );
    await act(async () => {});
    expect(result.current.status).toBe("rateLimited");
    await act(async () => vi.advanceTimersByTime(1999));
    expect(call).toBe(1);
    await act(async () => vi.advanceTimersByTime(1));
    expect(result.current).toMatchObject({ status: "ok", value: "ready" });
  });

  it("reload keeps the value on screen until the new answer replaces it", async () => {
    const answers = [deferred<string>(), deferred<string>()];
    let call = 0;
    const { result } = renderHook(() => useLoad(() => answers[call++].promise, []));
    await act(async () => answers[0].resolve("old"));
    act(() => (result.current as Extract<Loaded<string>, { status: "ok" }>).reload());
    expect(result.current).toMatchObject({ status: "ok", value: "old" });
    await act(async () => answers[1].resolve("new"));
    expect(result.current).toMatchObject({ status: "ok", value: "new" });
  });
});

describe("LoadedView (#692)", () => {
  it("draws the page's loading and failed lines, the Try again button and the ready content", async () => {
    let fail = true;
    function Page() {
      const state = useLoad(async () => {
        if (fail) throw new Error("503");
        return "content";
      }, []);
      return (
        <LoadedView state={state} loading="Loading things…" error="The things couldn't be loaded.">
          {(value) => <p>{value}</p>}
        </LoadedView>
      );
    }
    render(<Page />);
    expect(screen.getByText("Loading things…")).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("The things couldn't be loaded.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("content")).toBeTruthy();
  });

  it("keeps the loading line invisible for the first moment, then shows it", () => {
    vi.useFakeTimers();
    try {
      function Page() {
        const state = useLoad(() => new Promise<string>(() => {}), []);
        return (
          <LoadedView state={state} loading="Loading things…" error="Failed.">
            {(value) => <p>{value}</p>}
          </LoadedView>
        );
      }
      render(<Page />);
      const line = screen.getByText("Loading things…");
      expect(line.hasAttribute("data-waiting")).toBe(true);
      act(() => vi.advanceTimersByTime(LOADING_DELAY_MS));
      expect(line.hasAttribute("data-waiting")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
