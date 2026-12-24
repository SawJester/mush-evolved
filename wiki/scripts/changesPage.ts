// Run before `astro build` and `astro dev`: writes the wiki's "Changes from eMush" page from
// `docs/rules/changes-from-emush.md`, the only copy anyone edits. The page is gitignored. It goes in the `docs`
// collection's folder, so Starlight gives it a sidebar entry, a table of contents, search and the fr/es fallback.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { changesPage } from "./changesMarkdown.ts";

const ROOT = resolve(import.meta.dirname, "../..");

writeFileSync(
  resolve(ROOT, "wiki/src/content/docs/en/changes-from-emush.md"),
  changesPage(readFileSync(resolve(ROOT, "docs/rules/changes-from-emush.md"), "utf8")),
);
