// Splits text into plain text and emote tokens (#519). Pure: it takes the lookup, so tests need no art.
//
// A token is `:` + 2-32 of `a-z`, `0-9`, `_` + `:`. One that isn't a known id or alias stays as typed text, and its
// closing colon can still open the next token, so `12:30:ap:` renders `:ap:`. Uppercase and one-letter tokens never
// match.

export type Piece = { text: string } | { token: string };

const TOKEN = /:([a-z0-9_]{2,32}):/g;

export function tokenize(text: string, isEmote: (token: string) => boolean): Piece[] {
  const pieces: Piece[] = [];
  let start = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    const token = m[1]!;
    if (!isEmote(token)) {
      TOKEN.lastIndex = m.index + token.length + 1; // retry from the closing colon
      continue;
    }
    if (m.index > start) pieces.push({ text: text.slice(start, m.index) });
    pieces.push({ token });
    start = TOKEN.lastIndex;
  }
  if (start < text.length) pieces.push({ text: text.slice(start) });
  return pieces;
}
