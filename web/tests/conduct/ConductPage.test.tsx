// @vitest-environment jsdom
//
// The code of conduct page (#290) shows every rule that a sanction can cite, in the UI language.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { CONDUCT_RULES, conductRuleName } from "@mush2/shared";
import { MeProvider } from "../../src/account/api.ts";
import i18n from "../../src/i18n/index.ts";
import { LOCALES } from "../../src/i18n/locale.ts";
import ConductPage from "../../src/conduct/ConductPage.tsx";

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await i18n.changeLanguage("en");
});

describe("ConductPage", () => {
  it.each(LOCALES)("shows one title and every rule by its number and name (%s)", async (locale) => {
    await i18n.changeLanguage(locale);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "signed_out" })));
    render(
      <MemoryRouter>
        <MeProvider>
          <ConductPage />
        </MeProvider>
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const rules = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(rules).toEqual(CONDUCT_RULES.map((code) => conductRuleName(locale, code)));
  });
});
