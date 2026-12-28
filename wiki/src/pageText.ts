// A page's description: the text link previews and search engines show for it. It is made of the lines the page already
// shows, as plain text, since a <meta> tag can hold no icon or link.
import { tokenize } from "@mush2/shared";
import { emoteFor } from "../../web/src/emotes/emotes.ts";
import { gameText } from "./game.ts";

/** Link previews and search engines cut a description at about this many characters. */
const MAX_LENGTH = 200;

/** A page's text as it reads aloud: `:token:` emotes by name, `[[href|label]]` links and HTML tags by their text. */
export function plainText(lang: string, text: string): string {
  return tokenize(text, (token) => emoteFor(token) !== undefined)
    .map((piece) => {
      if (!("token" in piece)) return piece.text;
      const emote = emoteFor(piece.token)!;
      return emote.label ?? (emote.nameKey && gameText(lang, emote.nameKey)) ?? piece.token;
    })
    .join("")
    .replace(/\[\[[^|\]]+\|([^\]]+)\]\]/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The first line, then as many whole lines after it as fit. Undefined when there is no text at all. */
export function pageDescription(lang: string, lines: readonly (string | undefined)[]): string | undefined {
  const [first, ...rest] = lines.map((line) => plainText(lang, line ?? "")).filter(Boolean);
  if (!first) return undefined;
  let description = first;
  for (const line of rest) {
    if (description.length + 1 + line.length > MAX_LENGTH) break;
    description += ` ${line}`;
  }
  return description;
}
