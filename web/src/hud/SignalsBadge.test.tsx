// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SignalView } from "@mush2/shared";
import { signalsSample } from "../designKit/samples.ts";
import { loadGameLocale } from "../i18n/index.ts";
import { SignalsBadge } from "./SignalsBadge.tsx";

await loadGameLocale();
afterEach(cleanup);

// The sample holds a rebel base partly decoded, one merchant at its trades, one hailing, one refused and one lost.
const all = signalsSample.view.comms.terminal!.signals!;
const withoutRebels = all.filter((s) => s.kind !== "rebel");
const withoutHailing = (signals: SignalView[]) => signals.filter((s) => s.status !== "active" || s.feed.length > 0);

function badge(signals: SignalView[]) {
  const { container } = render(<SignalsBadge signals={signals} />);
  const shown = container.querySelector(".tab-badge")!;
  return { text: shown.textContent, classes: shown.className, label: container.querySelector(".sr-only")!.textContent };
}

describe("the Signals tab's badge", () => {
  it("is red while a rebel base is transmitting, and counts the hailing merchants too", () => {
    const { text, classes, label } = badge(all);
    const rebels = all.filter((s) => s.kind === "rebel" && s.status === "active").length;
    expect(text).toBe(String(rebels + 1));
    expect(classes).toContain("alert");
    expect(label).toContain("rebel base");
  });

  it("is amber when only merchants wait to be contacted", () => {
    const { text, classes } = badge(withoutRebels);
    expect(text).toBe("1");
    expect(classes).toContain("warning");
  });

  it("is a plain tick once merchants are at their trades and rebel bases are decoded", () => {
    const rebel = all.find((s) => s.kind === "rebel")!;
    const { text, classes, label } = badge([...withoutHailing(withoutRebels), { ...rebel, status: "reached" }]);
    expect(text).toBe("✓");
    expect(classes).not.toMatch(/alert|warning/);
    expect(label).toBe("No signal waiting");
  });
});
