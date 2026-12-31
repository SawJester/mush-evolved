// The basic privacy page for the private beta (#966), at /privacy, in the UI language. Every statement in the texts must
// match what the site does: change them, and their date, together with what is stored or shown (docs/ops/data-requests.md).

import { useTranslation } from "react-i18next";
import type { Locale } from "../i18n/locale.ts";
import { TextPage } from "../site/TextPage.tsx";
import en from "./privacy.en.md?raw";
import es from "./privacy.es.md?raw";
import fr from "./privacy.fr.md?raw";

const TEXTS: Record<Locale, string> = { en, fr, es };

export default function PrivacyPage() {
  const { t } = useTranslation();
  return <TextPage heading={t(($) => $.siteNav.privacy)} texts={TEXTS} />;
}
