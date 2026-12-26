// Who a chat line says wrote it. A message sent through a room's camera (Watchman, #713) names the camera when the view
// hides its sender (`from` is null); an all-seeing replay sends the real one, and names them.

import { CAMERA_EQUIPMENT, type CharacterId, type ChatLine } from "@mush2/shared";
import type { useNames } from "../i18n/names.ts";

export const fromCamera = (m: Pick<ChatLine, "from" | "viaCamera">): boolean => m.viaCamera === true && m.from === null;

/** The name over `m`, whose sender plays `character` ("" when unknown). */
export const senderName = (m: Pick<ChatLine, "from" | "viaCamera">, character: CharacterId | undefined, names: ReturnType<typeof useNames>): string =>
  fromCamera(m) ? names.equipment(CAMERA_EQUIPMENT) : character ? names.character(character) : "";
