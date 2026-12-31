// @vitest-environment jsdom
import type { CrewReveal } from "@mush2/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";

// jsdom has no matchMedia; EndScreen's trackers pull in modules that read it at load.
vi.hoisted(() => {
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }) as MediaQueryList) as typeof window.matchMedia;
});
import i18n, { loadGameLocale } from "../i18n/index.ts";
import { genderContext } from "../i18n/logContext.ts";
import { byGlory, formatTitleSpan, PostGameRow, type UpvoteSpot } from "./EndScreen.tsx";

await loadGameLocale();

const base: CrewReveal = { id: "p1", name: "someone", isBot: false, character: "chun", role: "human", alive: true, glory: { score: 0, byCause: {} }, stats: {}, skills: [], titles: [] };
const fmt = new Intl.NumberFormat("en");
const render = (member: CrewReveal) =>
  renderToStaticMarkup(<PostGameRow character={member.character} you={false} member={member} faction={member.role} commentary={null} fmt={fmt} upvote={null} />);

describe("byGlory", () => {
  it("puts the highest glory first, keeps seat order on ties, and leaves the crew as it was", () => {
    const crew = [3, 12, -2, 12].map((score, i): CrewReveal => ({ ...base, id: `p${i}`, glory: { score, byCause: {} } }));
    expect(byGlory(crew).map((m) => m.id)).toEqual(["p1", "p3", "p0", "p2"]);
    expect(crew.map((m) => m.id)).toEqual(["p0", "p1", "p2", "p3"]);
  });
});

describe("PostGameRow (#749)", () => {
  const early = (props: { faction?: "mush" | null; upvote?: UpvoteSpot | null; commentary?: string | null } = {}) =>
    renderToStaticMarkup(<PostGameRow character="chun" you={false} faction={props.faction ?? null} commentary={props.commentary ?? null} fmt={fmt} upvote={props.upvote ?? null} />);

  it("before the end shows the character and commentary only: no player name, glory, cause or faction", () => {
    const html = early({ commentary: "gg" });
    expect(html).toContain("Zhong Chun");
    expect(html).toContain("gg");
    for (const absent of ["end-crew-player", "end-crew-glory", "end-crew-death", "end-crew-role", "end-upvote-total"]) expect(html).not.toContain(absent);
  });

  it("shows no player name until a replay's names have loaded, then a hidden or deleted one (#968)", () => {
    const { name: _name, ...unnamed } = base;
    const html = render(unnamed);
    expect(html).toContain("Zhong Chun");
    expect(html).not.toContain("end-crew-player");
    expect(render({ ...base, name: null })).toContain('<span class="end-crew-player">Name hidden</span>');
    expect(render({ ...base, name: null, deleted: true })).toContain('<span class="end-crew-player">[deleted]</span>');
  });

  it("before the end shows Mush where the view already says so", () => {
    expect(early({ faction: "mush" })).toContain('<span class="end-crew-role mush">Mush</span>');
  });

  it("once ended: player name, then character, then faction in the header, and glory on the portrait", () => {
    const html = render({ ...base, role: "mush", glory: { score: 12, byCause: {} } });
    const head = html.match(/<div class="end-row-head">(.*?)<\/div>/)?.[1] ?? "";
    expect(head.indexOf("someone")).toBeGreaterThanOrEqual(0);
    expect(head.indexOf("someone")).toBeLessThan(head.indexOf("Chun"));
    expect(head.indexOf("Chun")).toBeLessThan(head.indexOf("end-crew-role mush"));
    expect(html).toMatch(/class="inspect-figure end-row-figure">.*class="end-crew-glory"><img src="[^"]*mush_triumph[^"]*"/);
    expect(html).toContain("Glory: 12");
  });

  it("the upvote spot: a toggle star, the viewer's own choice read-only, or a total", () => {
    const off = early({ upvote: { kind: "toggle", upvoted: false } });
    expect(off).toContain('aria-pressed="false"');
    expect(off).toContain("end-upvote-icon off");
    expect(early({ upvote: { kind: "toggle", upvoted: true } })).toContain('aria-pressed="true"');
    const mine = early({ upvote: { kind: "mine", upvoted: true } });
    expect(mine).not.toContain("<button");
    expect(mine).toContain('aria-label="You upvoted Zhong Chun"');
    expect(early({ upvote: { kind: "total", count: 3 } })).toContain("3 upvotes");
  });
});

describe("PostGameRow cause of death (#416)", () => {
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

describe("PostGameRow title history (#751)", () => {
  it("renders a tooltip trigger for titles with recorded dates, and plain text for pre-#751 titles", () => {
    const withHistory = render({
      ...base,
      titles: [
        { id: "commander", held: [{ from: { day: 1, cycle: 1 }, to: { day: 2, cycle: 3 } }] },
        { id: "comms_officer", held: [] },
      ],
    });
    expect(withHistory).toMatch(/<button[^>]*class="end-crew-title"/);
    expect(withHistory).toContain("Commander");
    expect(withHistory).toContain("Comms Officer");
    // Only Commander has recorded history, so only one trigger button is rendered.
    expect(withHistory.match(/class="end-crew-title"/g)).toHaveLength(1);
  });

  it("formats still-held and lost title spans with day and cycle", () => {
    const t = i18n.t;
    expect(formatTitleSpan(t, { from: { day: 1, cycle: 1 } }, fmt)).toBe("Held from Day 1, Cycle 1");
    expect(formatTitleSpan(t, { from: { day: 1, cycle: 1 }, to: { day: 2, cycle: 4 } }, fmt)).toBe(
      "Held from Day 1, Cycle 1 to Day 2, Cycle 4",
    );
  });
});
