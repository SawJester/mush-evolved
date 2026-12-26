// `roomModel` for the newest view, keeping every part an update didn't change, so the room's scene isn't rebuilt for it.

import { useLayoutEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { PlayerView } from "@mush2/shared";
import { useNames } from "../i18n/names.ts";
import { shareUnchanged } from "../shareView.ts";
import { roomModel } from "./roomModel.ts";

export function useRoomModel(view: PlayerView, observer: boolean): ReturnType<typeof roomModel> {
  const names = useNames();
  const { t } = useTranslation();
  const last = useRef<ReturnType<typeof roomModel> | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` stands in for names, a new object every render: it changes with the language.
  const model = useMemo(() => shareUnchanged(last.current, roomModel(view, observer, names)), [view, observer, t]);
  useLayoutEffect(() => {
    last.current = model;
  });
  return model;
}
