// The code of conduct (#290), at /rules and titled "Rules", in the UI language. The text is docs/plans/code-of-conduct.md and its
// translations, bundled as they are; the rule numbers sanctions cite come from the same files (shared/src/conductRules.ts).

import { useTranslation } from "react-i18next";
import en from "../../../docs/plans/code-of-conduct.md?raw";
import es from "../../../docs/plans/code-of-conduct.es.md?raw";
import fr from "../../../docs/plans/code-of-conduct.fr.md?raw";
import type { Locale } from "../i18n/locale.ts";
import { TextPage } from "../site/TextPage.tsx";

const TEXTS: Record<Locale, string> = { en, fr, es };

export default function ConductPage() {
  const { t } = useTranslation();
  return <TextPage heading={t(($) => $.siteNav.conduct)} texts={TEXTS} />;
}
