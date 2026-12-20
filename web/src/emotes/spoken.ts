// Text as a screen reader should hear it (#536). An emote drawn as an icon is read by its `alt`, but a string that
// only goes to a screen reader (an announcement, an aria-label) would be read "colon mush colon". These helpers give
// each known `:token:` its translated name; an unknown token stays as typed, as `RichText` leaves it.

import type { TFunction } from "i18next";
import { type Piece, tokenize } from "@mush2/shared";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { type Emote, emoteFor } from "./emotes.ts";

/** An emote's name in the reader's language: a character's name, or its translated `nameKey`. */
export const emoteName = (emote: Emote, t: TFunction): string => emote.label ?? (emote.nameKey ? String(t(dynamicKey(emote.nameKey))) : emote.id);

/** Text and emote pieces joined into plain text, each emote read as its name. */
export function spokenPieces(pieces: readonly Piece[], t: TFunction): string {
  return pieces
    .map((p) => {
      if ("text" in p) return p.text;
      const emote = emoteFor(p.token);
      return emote ? emoteName(emote, t) : `:${p.token}:`;
    })
    .join("");
}

/** `text` with each known `:token:` replaced by the emote's name, for an announcement or an aria-label. */
export const spokenText = (text: string, t: TFunction): string => spokenPieces(tokenize(text, (token) => emoteFor(token) !== undefined), t);
