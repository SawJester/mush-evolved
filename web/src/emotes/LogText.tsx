// A log line with its template's emotes drawn (#521). `names.logPieces` decides what is an emote: only `:tokens:` in
// the translation string, never in a param, so a custom item or cat name always shows as typed.

import { Fragment } from "react";
import { type LogLike, useNames } from "../i18n/names.ts";
import { Emote } from "./Emote.tsx";

export function LogText({ entry }: { entry: LogLike }) {
  const names = useNames();
  return (
    <>
      {names.logPieces(entry).map((p, i) => (
        <Fragment key={i}>{"token" in p ? <Emote token={p.token} /> : p.bold ? <strong>{p.text}</strong> : p.text}</Fragment>
      ))}
    </>
  );
}
