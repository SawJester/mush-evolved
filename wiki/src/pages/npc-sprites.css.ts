// The hostiles' sprites in one stylesheet (#893), served at /wiki/npc-sprites.css and linked from the NPC pages: the
// game's own crop (`hostileSprite`), as rules rather than inline `style`s, which would each add a hash to the wiki's
// CSP (scripts/headers.ts). Three screen pixels per art pixel, one in the overview's list (`wiki-npc-small`).
import { WIKI_HOSTILES } from "@mush2/shared";
import { hostileSprite } from "../../../web/src/art/assets.ts";

const kebab = (property: string) => property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function GET(): Response {
  const rules = WIKI_HOSTILES.map((kind) => {
    const style = Object.entries(hostileSprite(kind, 3) ?? {}).map(([property, value]) => `${kebab(property)}: ${value};`);
    return `.wiki-npc-${kind} { --art-3: 3; ${style.join(" ")} }`;
  });
  return new Response(`${[...rules, ".wiki-npc-small { --art-3: 1; }"].join("\n")}\n`, { headers: { "Content-Type": "text/css; charset=utf-8" } });
}
