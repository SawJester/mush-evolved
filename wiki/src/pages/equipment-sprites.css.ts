// Every equipment page's sprite rule in one stylesheet (#680), served at /wiki/equipment-sprites.css and linked from
// the equipment pages, so the sprites need no inline `style` (each distinct one would add a hash to the wiki's CSP,
// scripts/headers.ts).
import { equipmentPages } from "../game.ts";
import { spriteRule } from "../equipmentArt.ts";

export function GET(): Response {
  const css = equipmentPages.flatMap(({ slug, type }) => spriteRule(type, slug) ?? []).join("\n");
  return new Response(`${css}\n`, { headers: { "Content-Type": "text/css; charset=utf-8" } });
}
