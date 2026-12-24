// The allowlist of link destinations that survive chat moderation (#592), and the one matcher that both the server
// (moderation.ts) and the client (Markdown.tsx, as a second check) use. Pure: no I/O.

// The WHATWG URL parser, a global in every runtime shared runs in (browser, Workers, Node). Shared builds without the
// DOM lib, so only the part used here is declared, for this module alone.
declare const URL: new (input: string) => {
  readonly href: string;
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
  readonly hostname: string;
  readonly port: string;
  readonly pathname: string;
};

/** A trusted destination: a host (`*.` also matches any subdomain), optionally limited to a path and the paths below it. */
export interface SafeLink {
  host: string;
  path?: string;
}

export const SAFE_LINKS: readonly SafeLink[] = [
  // The game and its sources.
  { host: "github.com", path: "/nearbear/mush-evolved" },
  // Our own wiki, on each environment's exact host (anyone can register a workers.dev site) and only under /wiki.
  { host: "mush2-server.nearbearnearbear.workers.dev", path: "/wiki" },
  { host: "mush2-server-staging.nearbearnearbear.workers.dev", path: "/wiki" },
  { host: "mush2-server-test.nearbearnearbear.workers.dev", path: "/wiki" },
  { host: "emushpedia.com" },
  { host: "*.emushpedia.com" },
  { host: "mushrespored.miraheze.org" },
  { host: "eternaltwin.org" },
  { host: "*.eternaltwin.org" },
  // General reference and media.
  { host: "wikipedia.org" },
  { host: "*.wikipedia.org" },
  { host: "wiktionary.org" },
  { host: "*.wiktionary.org" },
  { host: "youtube.com" },
  { host: "www.youtube.com" },
  { host: "m.youtube.com" },
  { host: "youtu.be" },
];

// Common TLDs for bare-domain detection (#641): skips file extensions (txt, js, pdf…) and short words that often
// follow a missed space after a period (in, it, at, no, so, to, is, us).
const COMMON_TLDS =
  "com|net|org|gg|io|me|tv|co|ly|fr|es|be|uk|ca|de|eu|nl|ch|jp|br|mx|au|ru|pl|pt|se|app|dev|xyz|info|biz|edu|gov|cc|gl|im|live|chat|site|online|link|club|pro|cloud|tech|wiki";

/**
 * A link candidate in free text: a scheme, `www.`, or a bare `label.tld` with a common TLD (not preceded or followed
 * by `@`, so email addresses are left for the contact filter). Punctuation at its end is trimmed after.
 */
export const LINK_CANDIDATE = new RegExp(
  `\\b[a-z][a-z0-9+.-]*:\\/\\/\\S+|(?<![a-z0-9_.@/-])(?:www\\.\\S+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${COMMON_TLDS})(?::\\d+)?(?:[/?#]\\S*)?(?![a-z0-9_@%+-]|\\.[a-z0-9]))`,
  "gi",
);

const TRAILING = /[.,;:!?'"*~>`]$/;
const PAIRS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/**
 * Splits a candidate into the link and the sentence punctuation after it. A closing bracket stays when the link opened
 * one (`https://en.wikipedia.org/wiki/Mush_(video_game)`), and goes when it closes text around the link.
 */
export function trimLink(candidate: string): { link: string; trailing: string } {
  let link = candidate;
  for (;;) {
    const last = link.at(-1) ?? "";
    const open = PAIRS[last];
    const unbalanced = open !== undefined && count(link, open) < count(link, last);
    if (!TRAILING.test(last) && !unbalanced) break;
    link = link.slice(0, -1);
  }
  return { link, trailing: candidate.slice(link.length) };
}

const count = (s: string, c: string) => s.split(c).length - 1;

/**
 * The address to open when `link` is allowlisted, otherwise null. Only `https:` on the default port, with no user or
 * password; the path is matched after the URL parser has resolved `..` and `.`, and only at a segment boundary.
 */
export function safeLinkHref(link: string, allow: readonly SafeLink[] = SAFE_LINKS): string | null {
  if (!/^https:\/\//i.test(link)) return null;
  const url = parseUrl(link);
  if (!url) return null;
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname;
  const path = url.pathname.toLowerCase();
  const ok = allow.some((rule) => {
    const hostOk = rule.host.startsWith("*.") ? host.endsWith(rule.host.slice(1)) : host === rule.host;
    if (!hostOk) return false;
    if (!rule.path) return true;
    const prefix = rule.path.toLowerCase();
    return path === prefix || path.startsWith(prefix + "/");
  });
  return ok ? url.href : null;
}

function parseUrl(link: string) {
  try {
    return new URL(link);
  } catch {
    return null;
  }
}

export type LinkPiece = { text: string } | { text: string; href: string };

/** `text` cut into plain text and allowlisted links (with the address to open). Unsafe links stay plain text. */
export function linkPieces(text: string, allow: readonly SafeLink[] = SAFE_LINKS): LinkPiece[] {
  const pieces: LinkPiece[] = [];
  let plain = "";
  let at = 0;
  for (const m of text.matchAll(LINK_CANDIDATE)) {
    const { link, trailing } = trimLink(m[0]);
    const href = safeLinkHref(link, allow);
    plain += text.slice(at, m.index);
    at = m.index + m[0].length;
    if (!href) {
      plain += m[0];
      continue;
    }
    if (plain) pieces.push({ text: plain });
    pieces.push({ text: link, href });
    plain = trailing;
  }
  plain += text.slice(at);
  if (plain) pieces.push({ text: plain });
  return pieces;
}
