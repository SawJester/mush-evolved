// Each room's picture (#902), served at /wiki/room-pictures/<room>.png and shown on its page in every language. Drawn
// when the wiki is built (`roomPicture.ts`), so no image is committed.
import type { APIRoute } from "astro";
import { encodePng } from "../../../../tools/src/shipLayout/png.ts";
import { roomPages } from "../../game.ts";
import { roomPicture } from "../../roomPicture.ts";

export function getStaticPaths() {
  return roomPages.map(({ slug, room }) => ({ params: { slug }, props: { room } }));
}

export const GET: APIRoute<{ room: string }> = ({ props }) => new Response(new Uint8Array(encodePng(roomPicture(props.room))), { headers: { "Content-Type": "image/png" } });
