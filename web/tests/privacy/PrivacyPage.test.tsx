// @vitest-environment jsdom
//
// The privacy page (#966) in each UI language, signed out: its date, the contact address and the same sections.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MeProvider } from "../../src/account/api.ts";
import i18n from "../../src/i18n/index.ts";
import { LOCALES, type Locale } from "../../src/i18n/locale.ts";
import PrivacyPage from "../../src/privacy/PrivacyPage.tsx";

const CONTACT = "nearbearnearbear@gmail.com";
const UPDATED: Record<Locale, string> = {
  en: "Last updated: ",
  fr: "Dernière mise à jour : ",
  es: "Última actualización: ",
};
/** When the texts were last changed: one date, so the three languages can't drift apart. */
const UPDATED_ON = new Date(Date.UTC(2026, 11, 30));

async function renderPage(locale: Locale) {
  await i18n.changeLanguage(locale);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "signed_out" })));
  return render(
    <MemoryRouter>
      <MeProvider>
        <PrivacyPage />
      </MeProvider>
    </MemoryRouter>,
  );
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await i18n.changeLanguage("en");
});

describe("PrivacyPage", () => {
  it.each(LOCALES)("shows its title, date and contact (%s)", async (locale) => {
    await renderPage(locale);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const day = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, { dateStyle: "long", timeZone: "UTC" }).format(UPDATED_ON);
    expect(screen.getByText(`${UPDATED[locale]}${day}.`)).toBeTruthy();
    const contacts = screen.getAllByRole("link", { name: CONTACT });
    expect(contacts.map((link) => link.getAttribute("href"))).toEqual([`mailto:${CONTACT}`, `mailto:${CONTACT}`]);
  });

  it("has the same sections and points in every language", async () => {
    const shapes: string[] = [];
    for (const locale of LOCALES) {
      const { container } = await renderPage(locale);
      const blocks = [...container.querySelectorAll("article h2, article li")];
      shapes.push(blocks.map((block) => block.tagName).join(" "));
      cleanup();
    }
    expect(new Set(shapes).size).toBe(1);
  });
});
