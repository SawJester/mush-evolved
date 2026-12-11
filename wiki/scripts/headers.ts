// Run after `astro build` (#678): writes `web/dist/_headers` as the game's `web/public/_headers` plus a `/wiki/*` rule
// with the wiki's own Content-Security-Policy.
//
// The game's CSP allows no inline script or style at all. Starlight's pages have a few inline scripts (theme, sidebar
// and table of contents, run before paint) and `style` attributes (icon sizes), so the wiki gets a policy that allows
// exactly those, by hash, and nothing else inline: every inline script and style in the built pages is hashed here.
// `'wasm-unsafe-eval'` is for Pagefind's search, which runs as WebAssembly; plain eval stays blocked.
//
// `! Content-Security-Policy` detaches the game's policy from /wiki/*, since two policies would both apply (and the
// game's would block the wiki). The other headers of the `/*` rule still apply. `vite preview` reads the built file the
// same way (web/vite.config.ts), so `npm run preview` shows a wiki CSP break before a deploy does.

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const WIKI_DIST = join(ROOT, "web/dist/wiki");
/** Cloudflare's limit on one `_headers` line. */
const MAX_LINE = 2000;

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith(".html") ? [path] : [];
  });
}

const sha = (text: string) => `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;

const scripts = new Set<string>();
const styles = new Set<string>();
let styleAttrs = false;
for (const file of htmlFiles(WIKI_DIST)) {
  const html = readFileSync(file, "utf8");
  for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\ssrc=/.test(attrs) || !body) continue;
    if (/type="application\/(ld\+)?json"/.test(attrs)) continue;
    scripts.add(sha(body));
  }
  for (const [, body] of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) styles.add(sha(body));
  for (const [, value] of html.matchAll(/\sstyle="([^"]*)"/g)) {
    // Attribute values are hashed as the browser sees them, after entity decoding.
    styles.add(sha(value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")));
    styleAttrs = true;
  }
  const handler = html.match(/<[^>]+\son[a-z]+=/);
  if (handler) throw new Error(`${file}: inline event handler (${handler[0].slice(0, 80)}); the wiki's CSP can't allow it.`);
}

const csp = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' ${[...scripts].sort().join(" ")}`.trim(),
  `style-src 'self'${styleAttrs ? " 'unsafe-hashes'" : ""} ${[...styles].sort().join(" ")}`.trim(),
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const line = `  Content-Security-Policy: ${csp}`;
if (line.length > MAX_LINE) {
  throw new Error(`The wiki's CSP is ${line.length} characters, over Cloudflare's ${MAX_LINE} per _headers line. Too many distinct inline scripts or styles: find which page adds them.`);
}

const game = readFileSync(join(ROOT, "web/public/_headers"), "utf8").trimEnd();
const block = [
  "",
  "# The wiki (#678), written by wiki/scripts/headers.ts at build time: its own CSP, allowing Starlight's inline scripts",
  "# and styles by hash. The game's policy is detached; the other headers of /* still apply.",
  "/wiki/*",
  "  ! Content-Security-Policy",
  line,
  "",
].join("\n");
writeFileSync(join(ROOT, "web/dist/_headers"), `${game}\n${block}`);
console.log(`wiki headers: ${scripts.size} script and ${styles.size} style hashes, ${line.length} characters`);
