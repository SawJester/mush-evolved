// @vitest-environment jsdom
//
// Emotes in tooltips and descriptions (#525): skills, statuses, diseases, and tooltips render `:tokens:` through
// `<RichText>`, and every description catalog stays valid and consistent across en/fr/es.

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { emoteFor } from "../../src/emotes/emotes.ts";
import { Hint } from "../../src/hud/IconButton.tsx";
import { SkillPopover } from "../../src/hud/SkillPopover.tsx";
import { StatusIcon } from "../../src/hud/StatusIcons.tsx";
import i18n, { loadGameLocale } from "../../src/i18n/index.ts";
import en from "../../src/locales/en/game.json" with { type: "json" };
import es from "../../src/locales/es/game.json" with { type: "json" };
import fr from "../../src/locales/fr/game.json" with { type: "json" };

await loadGameLocale();

afterEach(cleanup);

const templateTokens = (text: string) => [...text.matchAll(/:([a-z0-9_]{2,32}):/g)].map((m) => m[1]!);

function emotesIn(root: ParentNode): string[] {
  return [...root.querySelectorAll<HTMLElement>("img[data-emote]")].map((img) => img.dataset["emote"]!);
}

describe("emotes in tooltips and descriptions", () => {
  it("renders emotes inside SkillPopover description and effects", async () => {
    await i18n.changeLanguage("en");
    const { getByRole } = render(
      <SkillPopover skill="observant" className="skill-slot" aria-label="Observant">
        <span>icon</span>
      </SkillPopover>,
    );
    fireEvent.click(getByRole("button", { name: "Observant" }));
    const popup = document.querySelector(".skill-card");
    expect(popup).not.toBeNull();
    // Both `skills.desc.observant` and `skills.effects.observant` mention `:ap:`.
    expect(emotesIn(popup!)).toEqual(["ap", "ap"]);
  });

  it("renders extra-resource emotes in SkillPopover effects", async () => {
    await i18n.changeLanguage("en");
    const { getByRole } = render(
      <SkillPopover skill="maintenance_agent" className="skill-slot" aria-label="Maintenance Agent">
        <span>icon</span>
      </SkillPopover>,
    );
    fireEvent.click(getByRole("button", { name: "Maintenance Agent" }));
    const popup = document.querySelector(".skill-card");
    expect(popup).not.toBeNull();
    expect(emotesIn(popup!)).toEqual(["eng_ap", "garden_ap", "cook_ap"]);
  });

  it("renders emotes inside StatusIcon for single-line and multi-line descriptions", async () => {
    await i18n.changeLanguage("en");
    const { getByRole, unmount } = render(
      <StatusIcon icon="x.png" name="Agoraphobia" description={i18n.t("status.desc.agoraphobia_disorder")} />,
    );
    fireEvent.click(getByRole("button", { name: "Agoraphobia" }));
    const multiPopup = document.querySelector(".status-card");
    expect(multiPopup).not.toBeNull();
    expect(emotesIn(multiPopup!)).toEqual(["morale", "ap", "ap", "mp"]);
    unmount();

    const single = render(<StatusIcon icon="x.png" name="Hungry" description={i18n.t("status.desc.hungry")} />);
    fireEvent.click(single.getByRole("button", { name: "Hungry" }));
    const singlePopup = document.querySelector(".status-card");
    expect(singlePopup).not.toBeNull();
    expect(emotesIn(singlePopup!)).toEqual(["hp"]);
  });

  it("renders emotes inside Hint string labels", async () => {
    await i18n.changeLanguage("en");
    render(
      <Hint label="Costs 2 :ap: and 1 :morale:" open>
        <button type="button">Do thing</button>
      </Hint>,
    );
    const popup = document.querySelector(".tooltip");
    expect(popup).not.toBeNull();
    expect(emotesIn(popup!)).toEqual(["ap", "morale"]);
  });

  it("uses only known emote tokens in description catalogs and keeps them consistent across locales", () => {
    const groups: [string, (c: typeof en) => Record<string, string>][] = [
      ["skills.desc", (c) => c.skills.desc],
      ["skills.effects", (c) => c.skills.effects],
      ["status.desc", (c) => c.status.desc],
      ["status.descOther", (c) => c.status.descOther],
      ["status.descCycles", (c) => c.status.descCycles],
      ["inspect.fruitBuffTips", (c) => c.inspect.fruitBuffTips],
      ["research.desc", (c) => c.research.desc],
      ["projects.desc", (c) => c.projects.desc],
      ["itemAttr", (c) => c.itemAttr],
    ];
    const idsFor = (text: string) => templateTokens(text).map((t) => emoteFor(t)!.id).sort();

    for (const [groupName, pick] of groups) {
      const enGroup = pick(en);
      const frGroup = pick(fr);
      const esGroup = pick(es);

      for (const [lang, group] of [
        ["en", enGroup],
        ["fr", frGroup],
        ["es", esGroup],
      ] as const) {
        for (const [key, text] of Object.entries(group)) {
          for (const token of templateTokens(text)) {
            expect(emoteFor(token), `${lang}.${groupName}.${key} has unknown emote :${token}:`).toBeDefined();
          }
        }
      }

      for (const [key, enText] of Object.entries(enGroup)) {
        const expected = idsFor(enText);
        if (key in frGroup) {
          expect(idsFor(frGroup[key]!), `fr.${groupName}.${key} emote mismatch with en`).toEqual(expected);
        }
        if (key in esGroup) {
          expect(idsFor(esGroup[key]!), `es.${groupName}.${key} emote mismatch with en`).toEqual(expected);
        }
      }
    }
  });
});
