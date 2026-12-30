// What each section of generated pages is called, in the sidebar and in the search box's filter.
import { WIKI_BASE, WIKI_SECTIONS, type WikiSection } from "@mush2/shared";
import { DISEASE_GROUPS, diseaseFacts, diseasePages, gameText } from "./game.ts";

type Translate = (key: string) => string;

/** A section's name. Diseases, disorders and injuries share a section but have a name each: see `pageType`. */
export function sectionLabel(lang: string, section: WikiSection, t: Translate): string {
  switch (section) {
    case "characters":
      return gameText(lang, "emotes.picker.categories.characters")!;
    case "skills":
      return gameText(lang, "lobby.characterSkills")!;
    case "titles":
      return gameText(lang, "titles.label")!;
    case "research":
      return gameText(lang, "research.title")!;
    case "incidents":
      return gameText(lang, "incidents.label")!;
    default:
      return t(`wiki.${section}`);
  }
}

/** The kind of page at a path, as the search filter lists it, or undefined for one in no section (the home page). */
export function pageType(lang: string, path: string, t: Translate): string | undefined {
  const [section, id] = path.slice(`${WIKI_BASE}/${lang}/`.length).split("/");
  // The Plants page is listed with the items in the sidebar.
  if (section === "plants") return sectionLabel(lang, "items", t);
  if (section === "diseases") {
    const kind = diseasePages.includes(id!) ? diseaseFacts(id!).kind : id === "disorders" ? "disorder" : id === "injuries" ? "injury" : "disease";
    return t(DISEASE_GROUPS.find((g) => g.kind === kind)!.label);
  }
  const known = WIKI_SECTIONS.find((s) => s === section);
  return known && sectionLabel(lang, known, t);
}
