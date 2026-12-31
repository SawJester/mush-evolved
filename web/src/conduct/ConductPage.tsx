// The code of conduct (#290), at /rules and titled "Rules", in the UI language. The text is docs/plans/code-of-conduct.md and its
// translations, bundled as they are; the rule numbers sanctions cite come from the same files (shared/src/conductRules.ts).

import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import en from "../../../docs/plans/code-of-conduct.md?raw";
import es from "../../../docs/plans/code-of-conduct.es.md?raw";
import fr from "../../../docs/plans/code-of-conduct.fr.md?raw";
import { DEFAULT_LOCALE, type Locale, matchLocale } from "../i18n/locale.ts";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import "./conduct.css";

const TEXTS: Record<Locale, string> = { en, fr, es };

/** The text without its `# Title` line, which the page header shows instead. */
const withoutTitle = (text: string) => text.replace(/^# .*\n/, "");

export default function ConductPage() {
  const { t, i18n } = useTranslation();
  const locale = matchLocale(i18n.resolvedLanguage) ?? DEFAULT_LOCALE;
  return (
    <main className="conduct-page">
      <SitePageHeader heading={t(($) => $.siteNav.conduct)} />
      <article className="conduct-text">
        <ReactMarkdown>{withoutTitle(TEXTS[locale])}</ReactMarkdown>
      </article>
    </main>
  );
}
