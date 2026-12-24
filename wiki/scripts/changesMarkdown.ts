// Turns `docs/rules/changes-from-emush.md` (GitHub Markdown) into a Starlight page. Pure, so it can be tested.

/** GitHub's callouts and the Starlight aside each becomes. */
const ASIDES: Record<string, string> = { NOTE: "note", TIP: "tip", IMPORTANT: "note", WARNING: "caution", CAUTION: "caution" };

/** `> [!NOTE]` and the quoted lines under it, as a `:::note` block. */
function asides(markdown: string): string {
  return markdown.replace(/^> \[!(\w+)\]\n((?:>.*(?:\n|$))*)/gm, (_, kind: string, body: string) => {
    const aside = ASIDES[kind];
    if (!aside) throw new Error(`changes-from-emush.md: no wiki aside for the callout [!${kind}]`);
    return `:::${aside}\n${body.replace(/^> ?/gm, "").trim()}\n:::\n`;
  });
}

/** The wiki page's source. Throws when the doc has something the wiki can't show, so the build fails instead. */
export function changesPage(doc: string): string {
  const source = doc.replaceAll("\r\n", "\n");
  const title = /^# (.+)\n/.exec(source)?.[1];
  if (!title) throw new Error("changes-from-emush.md: must start with a # title");
  // A relative link works between docs in the repo but points nowhere on the wiki.
  const relative = /\]\((?!#|https?:\/\/)[^)]*\)/.exec(source);
  if (relative) throw new Error(`changes-from-emush.md: a relative link has no page on the wiki: ${relative[0]}`);
  const body = source
    .slice(source.indexOf("\n") + 1)
    // Starlight has its own table of contents.
    .replace(/^\*\*Jump to:\*\*\n(?:.+\n)*/m, "");
  return [
    "---",
    `title: ${JSON.stringify(title)}`,
    'description: "Gameplay and interface differences between Mush: Evolved and eMush."',
    "sidebar:",
    '  label: "Changes from eMush"',
    "---",
    "",
    "<!-- Generated from docs/rules/changes-from-emush.md by wiki/scripts/changesPage.ts: edit that file. -->",
    "",
    // The wrapper lets styles/custom.css size this page's wide tables alone.
    '<div class="wide-tables">',
    "",
    asides(body).trim(),
    "",
    "</div>",
    "",
  ].join("\n");
}
