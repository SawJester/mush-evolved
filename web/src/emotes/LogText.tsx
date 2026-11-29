// A log line with its template's emotes drawn (#521). `names.logPieces` decides what is an emote: only `:tokens:` in
// the translation string, never in a param, so a custom item or cat name always shows as typed.

import type { LogEntry } from "@mush2/shared";
import { Fragment } from "react";
import { useNames } from "../i18n/names.ts";
import { Emote } from "./Emote.tsx";

export function LogText({ entry }: { entry: Pick<LogEntry, "key" | "params" | "maskedActor"> }) {
  const names = useNames();
  return (
    <>
      {names.logPieces(entry).map((p, i) => (
        <Fragment key={i}>{"token" in p ? <Emote token={p.token} /> : p.bold ? <strong>{p.text}</strong> : p.text}</Fragment>
      ))}
    </>
  );
}
