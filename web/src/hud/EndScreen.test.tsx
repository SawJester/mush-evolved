// @vitest-environment jsdom
import type { CrewReveal } from "@mush2/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import i18n, { loadGameLocale } from "../i18n/index.ts";
import { genderContext } from "../i18n/logContext.ts";
import { PedestalCard } from "./EndScreen.tsx";

await loadGameLocale();

const base: CrewReveal = { id: "p1", name: "someone", isBot: false, character: "chun", role: "human", alive: true, glory: { score: 0, byCause: {} }, stats: {} };
const render = (member: CrewReveal) =>
  renderToStaticMarkup(
    <PedestalCard
      character={member.character}
      you={false}
      member={member}
      fmt={new Intl.NumberFormat("en")}
      canUpvote={false}
      upvoted={false}
      upvoteDisabled={false}
      onToggleUpvote={() => {}}
    />,
  );

describe("PedestalCard cause of death (#416)", () => {
  it("shows a dead player's cause beside the dead icon", () => {
    const html = render({ ...base, alive: false, deathCause: "daedalus_destroyed" });
    expect(html).toContain('class="end-crew-dead"');
    expect(html).toContain('<span class="end-crew-cause">Daedalus destroyed</span>');
  });

  it("shows Unknown for a stored cause with no label, so adding the label later fills it in", () => {
    const html = render({ ...base, alive: false, deathCause: "not_a_cause" as CrewReveal["deathCause"] });
    expect(html).toContain('<span class="end-crew-cause">Unknown</span>');
  });

  it("shows nothing for the living, or for a death from before causes were stored", () => {
    expect(render(base)).not.toContain("end-crew-cause");
    const old = render({ ...base, alive: false });
    expect(old).toContain('class="end-crew-dead"');
    expect(old).not.toContain("end-crew-cause");
  });
});

describe("cause of death wording by gender (#416)", () => {
  afterAll(async () => {
    await i18n.changeLanguage("en");
  });

  it("gives the plain key to a neutral character, a masked someone, or no character", () => {
    expect(genderContext("andie")).toBeUndefined();
    expect(genderContext("chun")).toBe("female");
    expect(genderContext("derek")).toBe("male");
    expect(genderContext(undefined)).toBeUndefined();
  });

  it("agrees with the dead character in French: feminine, masculine, and gender-free for Andie", async () => {
    await i18n.changeLanguage("fr");
    await loadGameLocale();
    const cause = (character: CrewReveal["character"]) =>
      render({ ...base, character, alive: false, deathCause: "assassinated" }).match(/<span class="end-crew-cause">([^<]*)</)?.[1];
    expect(cause("chun")).toBe("assassinée");
    expect(cause("derek")).toBe("assassiné");
    expect(cause("andie")).toBe("assassinat");
  });
});
