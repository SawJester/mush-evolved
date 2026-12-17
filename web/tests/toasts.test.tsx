// @vitest-environment jsdom
//
// Toasts (#375): stack up to three distinct messages at once, deduplicate identical messages instead of filling
// every slot with copies, and keep the persistent update notice alongside transient toasts.

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Element.prototype.getAnimations = () => [];
});

import { showError, showSuccess, showUpdateAvailable, showWarning, ToastProvider } from "../src/Toasts.tsx";
import { noticeFailure, noticeSuccess, type SubmitOutcome } from "../src/reliableSubmit.ts";

afterEach(() => {
  cleanup();
});

function visibleToastTexts(): string[] {
  return [...document.querySelectorAll(".toast:not([data-limited]) .toast-text")].map((el) => el.textContent ?? "");
}

function allToastTexts(): string[] {
  return [...document.querySelectorAll(".toast .toast-text")].map((el) => el.textContent ?? "");
}

describe("Toasts (#375)", () => {
  it("stacks up to three distinct messages and marks older ones limited", () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    act(() => {
      showSuccess("Signed in");
      showWarning("Rate limited");
      showError("Action rejected");
    });

    expect(visibleToastTexts()).toEqual(["Action rejected", "Rate limited", "Signed in"]);

    act(() => {
      showError("Fourth message");
    });

    expect(visibleToastTexts()).toEqual(["Fourth message", "Action rejected", "Rate limited"]);
    expect(document.querySelectorAll(".toast[data-limited]")).toHaveLength(1);
  });

  it("replaces an identical message instead of adding a duplicate", () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    act(() => {
      showError("Rate limited");
      showWarning("Signed in");
      showError("Rate limited");
    });

    expect(allToastTexts()).toEqual(["Rate limited", "Signed in"]);
    expect(visibleToastTexts()).toEqual(["Rate limited", "Signed in"]);
  });

  it("promotes a repeated message back into the visible stack if it was limited", () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    act(() => {
      showError("First");
      showError("Second");
      showError("Third");
      showError("Fourth");
    });
    expect(visibleToastTexts()).toEqual(["Fourth", "Third", "Second"]);

    act(() => {
      showError("First");
    });
    expect(visibleToastTexts()).toEqual(["First", "Fourth", "Third"]);
    expect(allToastTexts()).toEqual(["First", "Fourth", "Third", "Second"]);
  });

  it("keeps the persistent update notice when transient toasts appear", () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    act(() => {
      showUpdateAvailable("New build ready", "Reload", () => {});
      showError("Temporary error");
      showWarning("Temporary warning");
    });

    expect(visibleToastTexts()).toEqual(["Temporary warning", "Temporary error", "New build ready"]);
  });
});

describe("noticeSuccess", () => {
  it("shows a success toast when acked and passes the outcome through", async () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    const outcome = await act(async () => noticeSuccess(Promise.resolve<SubmitOutcome>({ ok: true }), "Project status shared."));

    expect(outcome).toEqual({ ok: true });
    expect(visibleToastTexts()).toEqual(["Project status shared."]);
    expect(document.querySelector(".toast")?.getAttribute("data-type")).toBe("success");
  });

  it("does not show a success toast on failure and lets noticeFailure toast the error", async () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    const failed = Promise.resolve<SubmitOutcome>({ ok: false, failure: { error: "projects_share_forbidden" } });
    const passed = noticeSuccess(failed, "Project status shared.");
    noticeFailure(passed);
    const outcome = await act(async () => passed);

    expect(outcome).toEqual({ ok: false, failure: { error: "projects_share_forbidden" } });
    expect(document.querySelectorAll('.toast[data-type="success"]')).toHaveLength(0);
    expect(document.querySelectorAll('.toast[data-type="error"]')).toHaveLength(1);
  });

  it("is a no-op when there is no submission (read-only)", () => {
    render(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    expect(noticeSuccess(undefined, "Project status shared.")).toBeUndefined();
    expect(allToastTexts()).toEqual([]);
  });
});
