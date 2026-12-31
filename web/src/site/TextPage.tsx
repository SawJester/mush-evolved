// A page that is one long text: the code of conduct (#290) and the privacy page (#966).

import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import { DEFAULT_LOCALE, type Locale, matchLocale } from "../i18n/locale.ts";
import { SitePageHeader } from "./SitePageHeader.tsx";
import "./text-page.css";

/** The text without its `# Title` line, which the page header shows instead. */
const withoutTitle = (text: string) => text.replace(/^# .*\n/, "");

/** Shows the Markdown text of the UI language, under the site's page header. */
export function TextPage({ heading, texts }: { heading: string; texts: Record<Locale, string> }) {
  const { i18n } = useTranslation();
  const locale = matchLocale(i18n.resolvedLanguage) ?? DEFAULT_LOCALE;
  return (
    <main className="text-page">
      <SitePageHeader heading={heading} />
      <article className="text-page-body">
        <ReactMarkdown>{withoutTitle(texts[locale])}</ReactMarkdown>
      </article>
    </main>
  );
}
