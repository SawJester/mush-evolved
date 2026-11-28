import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "../hud/Markdown.tsx";
import { RichText } from "./Emote.tsx";

describe("emote renderers", () => {
  it("draws tokens in plain text as images and leaves the rest as text", () => {
    const html = renderToStaticMarkup(<RichText text="3 :pa: at 12:30:45 :nope:" />);
    expect(html.match(/<img[^>]*>/g)).toHaveLength(1);
    expect(html).toContain('data-emote="pa"');
    expect(html).toContain("at 12:30:45 :nope:");
  });

  it("draws tokens in chat Markdown, but not in code", () => {
    const html = renderToStaticMarkup(<Markdown text={"**:ap:** and :mp:\n\n`:ap:`\n\n```\n:mp:\n```"} />);
    expect(html.match(/<img[^>]*class="emote"[^>]*>/g)).toHaveLength(2);
    expect(html).toContain("<strong><img");
    expect(html).toContain("<code>:ap:</code>");
    expect(html).toContain(":mp:\n</code></pre>");
  });

  it("never takes an image URL from the text", () => {
    const html = renderToStaticMarkup(<Markdown text={"![x](https://example.com/a.png) :ap:"} />);
    expect(html).not.toContain("example.com");
  });
});
