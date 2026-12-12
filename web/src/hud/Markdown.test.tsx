import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createInstance } from "i18next";
import { characterUsername } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../locales/en/game.json";
import es from "../locales/es/game.json";
import fr from "../locales/fr/game.json";
import { InlineMarkdown, Markdown } from "./Markdown.tsx";
import { MentionsProvider } from "./mentionsContext.tsx";

const anchors = (html: string) => html.match(/<a [^>]*>/g) ?? [];

describe("Markdown links (#592)", () => {
  it("links allowlisted bare URLs in a new tab, leaving punctuation outside", () => {
    const html = renderToStaticMarkup(<Markdown text={"See **https://en.wikipedia.org/wiki/Mush_(video_game)**."} />);
    expect(anchors(html)).toEqual(['<a href="https://en.wikipedia.org/wiki/Mush_(video_game)" target="_blank" rel="noopener noreferrer">']);
    expect(html).toContain("Mush_(video_game)</a></strong>.");
  });

  it("never links other URLs, label links or autolinks, even in unmoderated text like private notes", () => {
    const text = "https://evil.example/x http://en.wikipedia.org/ [wiki](https://en.wikipedia.org/) [x](javascript:alert(1)) <https://youtu.be/x> https://en.emushpedia.com@evil.com/";
    const html = renderToStaticMarkup(<Markdown text={text} />);
    expect(anchors(html)).toEqual([]);
    expect(html).toContain("wiki");
    expect(html).not.toContain("javascript");
  });

  it("shows allowlisted URLs as plain text when links are off (speech bubbles)", () => {
    const html = renderToStaticMarkup(<Markdown text="https://youtu.be/x" links={false} />);
    expect(anchors(html)).toEqual([]);
    expect(html).toContain("https://youtu.be/x");
  });

  it("leaves emote tokens in a link's text alone", () => {
    const html = renderToStaticMarkup(<Markdown text="https://youtu.be/:ap:" />);
    expect(html).not.toContain("<img");
  });
});

describe("Markdown moderation placeholders (#641)", () => {
  const renderIn = async (lng: "en" | "fr" | "es", text: string) => {
    const i18n = createInstance();
    await i18n.init({
      lng,
      resources: { en: { translation: en }, fr: { translation: fr }, es: { translation: es } },
      interpolation: { escapeValue: false },
    });
    return renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <Markdown text={text} />
      </I18nextProvider>,
    );
  };

  it("translates [link removed] and [contact removed] in en, fr and es, leaving inline code alone", async () => {
    const sample = "see [link removed] and [contact removed], literally `[contact removed]`";
    expect(await renderIn("en", sample)).toContain("see [link removed] and [contact removed], literally <code>[contact removed]</code>");
    expect(await renderIn("fr", sample)).toContain(
      `see ${fr.itrackie.linkRemoved} and ${fr.itrackie.contactRemoved}, literally <code>[contact removed]</code>`,
    );
    expect(await renderIn("es", sample)).toContain(
      `see ${es.itrackie.linkRemoved} and ${es.itrackie.contactRemoved}, literally <code>[contact removed]</code>`,
    );
  });
});

describe("Markdown mentions (#637)", () => {
  const crewView = {
    you: { character: "jinsu" as const },
    players: [{ character: "frieda" as const }, { character: "chun" as const }],
  };
  const renderMentions = (text: string) =>
    renderToStaticMarkup(
      <MentionsProvider view={crewView}>
        <Markdown text={text} />
      </MentionsProvider>,
    );

  it("highlights crew @usernames, distinguishes self, and leaves non-crew plain", () => {
    const selfUser = characterUsername("jinsu");
    const crewUser = characterUsername("frieda");
    const absentUser = characterUsername("paola");
    const html = renderMentions(`Hey @${crewUser}, **@${selfUser.toUpperCase()}**, and @${absentUser}!`);
    expect(html).toContain(`<span class="mention">@${crewUser}</span>`);
    expect(html).toContain(`<strong><span class="mention mention-self">@${selfUser.toUpperCase()}</span></strong>`);
    expect(html).toContain(`and @${absentUser}!`);
    expect(html).not.toContain(`class="mention">@${absentUser}`);
  });

  it("highlights @everyone in any case, but not inside code (#639)", () => {
    const html = renderMentions("@Everyone look, not `@everyone`");
    expect(html).toContain('<span class="mention">@Everyone</span>');
    expect(html).toContain("<code>@everyone</code>");
  });

  it("skips mentions inside inline code, fenced code blocks, and links", () => {
    const selfUser = characterUsername("jinsu");
    const crewUser = characterUsername("frieda");
    const html = renderMentions(`\`@${crewUser}\` and\n\n\`\`\`\n@${selfUser}\n\`\`\`\n\nhttps://en.wikipedia.org/wiki/@${crewUser}`);
    expect(html).not.toContain('class="mention"');
    expect(html).toContain(`<code>@${crewUser}</code>`);
  });
});

describe("InlineMarkdown (thread and channel titles)", () => {
  it("renders bold, italics, combined emphasis, and emotes with no block wrapper", () => {
    const html = renderToStaticMarkup(<InlineMarkdown text="**Urgent** *hull* _check_ ***now*** :ap:" />);
    expect(html).toContain("<strong>Urgent</strong>");
    expect(html).toContain("<em>hull</em>");
    expect(html).toContain("<em>check</em>");
    expect(html).toContain("<em><strong>now</strong></em>");
    expect(html).toContain('data-emote="ap"');
    expect(html).not.toMatch(/<(div|p)\b/);
  });

  it("keeps block syntax and non-emphasis markdown literal", () => {
    expect(renderToStaticMarkup(<InlineMarkdown text="1. First plan" />)).toBe("1. First plan");
    expect(renderToStaticMarkup(<InlineMarkdown text="- Fix hull" />)).toBe("- Fix hull");
    expect(renderToStaticMarkup(<InlineMarkdown text="# Priority" />)).toBe("# Priority");
    expect(renderToStaticMarkup(<InlineMarkdown text="> Quote" />)).toBe("&gt; Quote");
    expect(renderToStaticMarkup(<InlineMarkdown text="---" />)).toBe("---");
    expect(renderToStaticMarkup(<InlineMarkdown text="`code` [a](https://example.com)" />)).toBe("`code` [a](https://example.com)");
  });

  it("leaves intraword underscores plain", () => {
    expect(renderToStaticMarkup(<InlineMarkdown text="bay_alpha_2" />)).toBe("bay_alpha_2");
  });
});
