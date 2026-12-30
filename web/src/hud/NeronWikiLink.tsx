// The link from a NERON announcement to the wiki page about it (#959), opened in a new tab. Only an icon: the page's name
// ("Fire", "Oxygen leak") is its tooltip and accessible name, like the Inspect panel's wiki link. Nothing for an announcement with no page. Which page is `neronWikiPage`'s to say (shared).

import { useTranslation } from "react-i18next";
import { neronWikiPage, type NeronWikiSubject, type SystemMessage } from "@mush2/shared";
import { WIKI_ICON } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { Hint } from "./IconButton.tsx";

export function NeronWikiLink({ message }: { message: Pick<SystemMessage, "key" | "params"> }) {
  const { t, i18n } = useTranslation();
  const subjectName = useSubjectName();
  const page = neronWikiPage(i18n.resolvedLanguage ?? "en", message.key, message.params);
  if (!page) return null;
  const label = t(($) => $.inspect.wiki, { name: subjectName(page.subject) });
  return (
    <Hint label={label}>
      <a className="neron-wiki-link" href={page.url} target="_blank" rel="noopener noreferrer" aria-label={label}>
        <img src={WIKI_ICON} alt="" />
      </a>
    </Hint>
  );
}

function useSubjectName(): (subject: NeronWikiSubject) => string {
  const { t } = useTranslation();
  const names = useNames();
  return (subject) => {
    switch (subject.kind) {
      case "incident":
        return names.incident(subject.id);
      case "incidents":
        return t(($) => $.incidents.label);
      case "equipment":
        return names.equipment(subject.type);
      case "item":
        return names.item(subject.type);
      case "title":
        return names.title(subject.id);
      case "titles":
        return t(($) => $.titles.label);
      case "npc":
        return names.hostileName(subject.id);
      case "rebelBase":
        return names.rebelBase(subject.id);
    }
  };
}
