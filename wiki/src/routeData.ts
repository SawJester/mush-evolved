// Adds the generated pages (#679) to Starlight's sidebar. Starlight builds the sidebar from the page folders of the
// `docs` collection, which the generated pages are not in, so this appends one group per section, listed from the
// same `shared` tables the pages are made from: a new character or skill shows up with no list to edit.
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { wikiLanguage, wikiUrl, type WikiSection } from "@mush2/shared";
import { characters, gameText, skillName, skills } from "./game.ts";

type Entry = { id: string; label: string };

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const lang = wikiLanguage(route.lang);
  const path = context.url.pathname;
  const group = (label: string, section: WikiSection, entries: Entry[]) => ({
    type: "group" as const,
    label,
    collapsed: !path.includes(`/${section}/`),
    badge: undefined,
    entries: entries
      .map(({ id, label }) => {
        const href = wikiUrl(lang, section, id);
        return { type: "link" as const, label, href, isCurrent: path === href, badge: undefined, attrs: {} };
      })
      .sort((a, b) => a.label.localeCompare(b.label, lang)),
  });
  route.sidebar.push(
    group(gameText(lang, "emotes.picker.categories.characters")!, "characters", characters.map((c) => ({ id: c.id, label: c.name }))),
    group(gameText(lang, "lobby.characterSkills")!, "skills", skills.map((id) => ({ id, label: skillName(lang, id) }))),
  );
});
