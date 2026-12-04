import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown.tsx";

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
