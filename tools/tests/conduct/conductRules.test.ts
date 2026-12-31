// The rule list sanctions cite is made from the code of conduct's headings (#290).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONDUCT_FILES, conductRulesJson, currentConductRulesJson, OUTPUT, readConduct, ruleHeadings } from "../../src/conduct/conductRules.ts";

const LANGUAGES = Object.keys(CONDUCT_FILES) as (keyof typeof CONDUCT_FILES)[];

describe("the code of conduct's rule list", () => {
  it("is up to date (if not, run `npm run conduct-rules`)", () => {
    expect(readFileSync(OUTPUT, "utf8")).toBe(currentConductRulesJson());
  });

  it.each(LANGUAGES)("gives every rule a consequence and cites only real rules (%s)", (language) => {
    const text = readConduct(language);
    const codes = ruleHeadings(text).map((rule) => rule.code);
    const sections = text.split(/^### /m).slice(1);
    const lacking = sections.filter((section) => !/^\*(Consequence|Conséquence|Consecuencia) ?: .+\*$/m.test(section)).map((section) => section.split("\n")[0]);
    expect(lacking).toEqual([]);
    const cited = [...text.matchAll(/(?:rule|règle|regla) (\d+\.\d+)/gi)].map((match) => match[1]);
    expect(cited.length).toBeGreaterThan(0);
    expect(codes).toEqual(expect.arrayContaining(cited));
  });

  it("refuses an unnumbered rule, a repeated number and a translation with other rules", () => {
    const one = "### 1.1. One\n";
    expect(() => ruleHeadings("### One\n")).toThrow("Not a numbered rule");
    expect(() => conductRulesJson({ en: one + one, fr: one, es: one })).toThrow("used twice");
    expect(() => conductRulesJson({ en: one, fr: "### 1.2. Un\n", es: one })).toThrow("code-of-conduct.fr.md");
  });
});
