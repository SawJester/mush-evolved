// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

import { SHARE_ICON } from "../../src/art/assets.ts";
import { ShareButton } from "../../src/hud/ShareButton.tsx";
import i18n from "../../src/i18n/index.ts";

afterEach(cleanup);

function draw(props: Partial<Parameters<typeof ShareButton>[0]> = {}) {
  const onShare = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <ShareButton label="Share status" onShare={onShare} {...props} />
    </I18nextProvider>,
  );
  return { onShare, button: screen.getByRole("button", { name: "Share status" }) };
}

describe("ShareButton", () => {
  it("is a big button with the message icon, opening a form in one press", () => {
    const { onShare, button } = draw();
    expect(button.classList.contains("big")).toBe(true);
    expect(button.querySelector("img")!.getAttribute("src")).toBe(SHARE_ICON);
    fireEvent.click(button);
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it("takes a double press when it posts at once", () => {
    const { onShare, button } = draw({ postsAtOnce: true });
    fireEvent.click(button);
    expect(onShare).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onShare).toHaveBeenCalledTimes(1);
  });

  it("is disabled, and shares nothing, while sharing is forbidden", () => {
    const { onShare, button } = draw({ postsAtOnce: true, forbidden: "No iTrackie" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onShare).not.toHaveBeenCalled();
  });

  it("takes focus back after the form, once", () => {
    const refocus = { current: true };
    const { button } = draw({ refocus });
    expect(document.activeElement).toBe(button);
    expect(refocus.current).toBe(false);
  });
});
