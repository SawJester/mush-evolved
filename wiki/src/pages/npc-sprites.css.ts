// The hostiles' sprites in one stylesheet (#893), served at /wiki/npc-sprites.css and linked from every page (astro.config.mjs), since the sidebar shows them: the
// game's own crop (`hostileSprite`), as rules rather than inline `style`s, which would each add a hash to the wiki's
// CSP (scripts/headers.ts). Three screen pixels per art pixel, one in the overview's list (`wiki-npc-small`), and 20px high in
// the sidebar (`wiki-npc-nav`).
import { WIKI_HOSTILES } from "@mush2/shared";
import { hostileFrame, hostileSprite } from "../../../web/src/art/assets.ts";

const kebab = (property: string) => property.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The vermin fills little of its 32x48 frame (22x16 pixels, 3 across and 24 down), so the sidebar shows just that part, at the art's own size. */
function verminNavRule(): string {
  const { sx, sy } = hostileFrame("vermin")!;
  return `.wiki-npc-vermin.wiki-npc-nav { --art-3: 1; flex: none; width: 22px; height: 16px; background-position: ${-sx - 3}px ${-sy - 24}px; image-rendering: pixelated; }`;
}

export function GET(): Response {
  const rules = WIKI_HOSTILES.map((kind) => {
    const style = Object.entries(hostileSprite(kind, 3) ?? {}).map(([property, value]) => `${kebab(property)}: ${value};`);
    return `.wiki-npc-${kind} { --art-3: 3; ${style.join(" ")} }`;
  });
  return new Response(`${[...rules, ".wiki-npc-small { --art-3: 1; }", ".wiki-npc-nav { --art-3: calc(20 / 48); image-rendering: auto; }", verminNavRule()].join("\n")}\n`, { headers: { "Content-Type": "text/css; charset=utf-8" } });
}
