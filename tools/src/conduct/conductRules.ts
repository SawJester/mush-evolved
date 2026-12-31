// Writes shared/src/locales/conductRules.json from the code of conduct: each rule's number and its name in every
// language, read from the `### 1.1. Name` headings of docs/plans/code-of-conduct.md and its .fr and .es translations.
//
// Run with `npm run conduct-rules` after adding, renaming or translating a rule. A test fails when the file is stale.

import { readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "../../..");
export const OUTPUT = resolve(ROOT, "shared/src/locales/conductRules.json");

export const CONDUCT_FILES = {
  en: "docs/plans/code-of-conduct.md",
  fr: "docs/plans/code-of-conduct.fr.md",
  es: "docs/plans/code-of-conduct.es.md",
} as const;
type Language = keyof typeof CONDUCT_FILES;
const LANGUAGES = Object.keys(CONDUCT_FILES) as Language[];

const RULE_HEADING = /^### (\d+\.\d+)\. (.+)$/;

export interface RuleHeading {
  code: string;
  name: string;
}

/** The numbered rules of one language's text, in order. Every `###` heading must be one. */
export function ruleHeadings(markdown: string): RuleHeading[] {
  const headings = markdown.split("\n").filter((line) => line.startsWith("### "));
  return headings.map((line) => {
    const match = RULE_HEADING.exec(line);
    if (!match) throw new Error(`Not a numbered rule: "${line}"`);
    return { code: match[1]!, name: match[2]!.trim() };
  });
}

export const readConduct = (language: Language): string => readFileSync(resolve(ROOT, CONDUCT_FILES[language]), "utf8");

/** The JSON file's text. Throws when a number is repeated or a translation doesn't have the same numbers as the English. */
export function conductRulesJson(texts: Record<Language, string>): string {
  const english = ruleHeadings(texts.en);
  const codes = english.map((rule) => rule.code);
  if (new Set(codes).size !== codes.length) throw new Error("A rule number is used twice");

  const catalog: Record<string, Record<string, string>> = {};
  for (const code of codes) catalog[code] = {};
  for (const language of LANGUAGES) {
    const rules = ruleHeadings(texts[language]);
    const translatedCodes = rules.map((rule) => rule.code);
    if (translatedCodes.join() !== codes.join()) throw new Error(`${CONDUCT_FILES[language]} doesn't have the same rules as the English`);
    for (const { code, name } of rules) catalog[code]![language] = name;
  }
  return `${JSON.stringify(catalog, null, 2)}\n`;
}

export const currentConductRulesJson = (): string =>
  conductRulesJson({ en: readConduct("en"), fr: readConduct("fr"), es: readConduct("es") });

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  writeFileSync(OUTPUT, currentConductRulesJson());
  console.log(`Wrote ${relative(process.cwd(), OUTPUT)}`);
}
