// Each equipment's picture (#903), served at /wiki/equipment-pictures/<type>.png and shown on its page in every language:
// a room that has it, with it picked out. Drawn when the wiki is built (`roomPicture.ts`), so no image is committed.
import type { APIRoute } from "astro";
import { encodePng } from "../../../../tools/src/shipLayout/png.ts";
import { equipmentPages } from "../../game.ts";
import { type EquipmentSpot, equipmentPicture, equipmentSpot } from "../../roomPicture.ts";

export function getStaticPaths() {
  return equipmentPages.flatMap(({ slug, type }) => {
    const spot = equipmentSpot(type);
    return spot ? [{ params: { slug }, props: { spot } }] : [];
  });
}

export const GET: APIRoute<{ spot: EquipmentSpot }> = ({ props }) =>
  new Response(new Uint8Array(encodePng(equipmentPicture(props.spot))), { headers: { "Content-Type": "image/png" } });
