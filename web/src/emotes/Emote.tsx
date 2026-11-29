// Draws emotes (#519): `<RichText>` for plain text (names, descriptions, log pieces), `remarkEmotes` for chat
// Markdown, and `<EmoteLayer>`, mounted once, which holds the one tooltip every emote shares and makes copying a
// selection give back `:token:` instead of the icon.

import { Tooltip } from "@base-ui/react/tooltip";
import { memo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { emoteFor } from "./emotes.ts";
import { emoteName } from "./spoken.ts";
import { tokenize } from "@mush2/shared";

const isEmote = (token: string) => emoteFor(token) !== undefined;

/** Text and emote pieces, for a caller that draws text its own way. */
export const emotePieces = (text: string) => tokenize(text, isEmote);

/** One tooltip for every emote on the page: a trigger per icon is cheap, a popup per icon is not. */
const tip = Tooltip.createHandle<string>();

/** One emote by the token typed (an id or an alias), as an inline icon at text height named by its translated name. */
export function Emote({ token }: { token: string }) {
  const { t } = useTranslation();
  const emote = emoteFor(token);
  if (!emote) return <>{`:${token}:`}</>;
  const name = emoteName(emote, t);
  return (
    <Tooltip.Trigger
      handle={tip}
      payload={name}
      delay={300}
      render={<img className="emote" src={emote.url} alt={name} data-emote={token} draggable={false} />}
    />
  );
}

/** Plain text with its `:tokens:` drawn as emotes. */
export const RichText = memo(function RichText({ text }: { text: string }) {
  const pieces = emotePieces(text);
  if (pieces.length === 1 && "text" in pieces[0]!) return <>{text}</>;
  return <>{pieces.map((p, i) => ("token" in p ? <Emote key={i} token={p.token} /> : p.text))}</>;
});

/** Mount once at the app root: the shared emote tooltip and the copy handler. */
export function EmoteLayer() {
  useEffect(() => {
    document.addEventListener("copy", copyTokens);
    return () => document.removeEventListener("copy", copyTokens);
  }, []);
  return (
    <Tooltip.Root handle={tip}>
      {({ payload }) => (
        <Tooltip.Portal>
          <Tooltip.Positioner sideOffset={6}>
            <Tooltip.Popup className="tooltip">{payload}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      )}
    </Tooltip.Root>
  );
}

/** When a copied selection holds emotes, put the text on the clipboard with each one as its `:token:`. */
function copyTokens(e: ClipboardEvent) {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !e.clipboardData) return;
  const box = document.createElement("div");
  for (let i = 0; i < selection.rangeCount; i++) box.append(selection.getRangeAt(i).cloneContents());
  const emotes = box.querySelectorAll<HTMLElement>("img[data-emote]");
  if (emotes.length === 0) return;
  for (const img of emotes) img.replaceWith(`:${img.dataset["emote"]}:`);
  // innerText (unlike textContent) keeps line breaks between paragraphs, but only for an element laid out on the page.
  box.className = "emote-copy";
  document.body.append(box);
  const text = box.innerText;
  box.remove();
  e.clipboardData.setData("text/plain", text);
  e.preventDefault();
}
