// A log line with its template's emotes drawn (#521). `names.logPieces` decides what is an emote: only `:tokens:` in
// the translation string, never in a param, so a custom item or cat name always shows as typed.

import { Fragment } from "react";
import { type LogLike, type LogPiece, useNames } from "../i18n/names.ts";
import { Emote } from "./Emote.tsx";

function StyledText({ piece }: { piece: Extract<LogPiece, { text: string }> }) {
  const text = piece.italic ? <em>{piece.text}</em> : piece.text;
  return piece.bold ? <strong>{text}</strong> : text;
}

export function LogText({ entry }: { entry: LogLike }) {
  const names = useNames();
  return (
    <>
      {names.logPieces(entry).map((p, i) => (
        <Fragment key={i}>{"token" in p ? <Emote token={p.token} /> : <StyledText piece={p} />}</Fragment>
      ))}
    </>
  );
}
