import { describe, expect, it } from "vitest";
import { linkPieces, safeLinkHref, trimLink } from "../src/safeLinks.ts";

describe("safeLinkHref", () => {
  it("allows exact hosts, wildcard subdomains and the bare domain", () => {
    expect(safeLinkHref("https://youtu.be/abc")).toBe("https://youtu.be/abc");
    expect(safeLinkHref("https://fr.emushpedia.com/wiki/Daedalus")).toBe("https://fr.emushpedia.com/wiki/Daedalus");
    expect(safeLinkHref("https://wikipedia.org/")).toBe("https://wikipedia.org/");
    expect(safeLinkHref("https://EN.Wikipedia.org/wiki/Mush")).toBe("https://en.wikipedia.org/wiki/Mush");
  });

  it("rejects other hosts, lookalikes and suffix tricks", () => {
    expect(safeLinkHref("https://evil.example/")).toBeNull();
    expect(safeLinkHref("https://notwikipedia.org/")).toBeNull();
    expect(safeLinkHref("https://wikipedia.org.evil.example/")).toBeNull();
    expect(safeLinkHref("https://music.youtube.com/")).toBeNull();
    expect(safeLinkHref("https://github.com/")).toBeNull();
  });

  it("allows https only", () => {
    expect(safeLinkHref("http://en.wikipedia.org/")).toBeNull();
    expect(safeLinkHref("www.youtube.com/watch")).toBeNull();
    expect(safeLinkHref("javascript://en.wikipedia.org/%0aalert(1)")).toBeNull();
    expect(safeLinkHref("data:text/html,hi")).toBeNull();
    expect(safeLinkHref("ftp://en.wikipedia.org/")).toBeNull();
  });

  it("rejects user info and ports", () => {
    expect(safeLinkHref("https://en.emushpedia.com@evil.com/")).toBeNull();
    expect(safeLinkHref("https://user:pw@en.emushpedia.com/")).toBeNull();
    expect(safeLinkHref("https://en.emushpedia.com:8443/")).toBeNull();
  });

  it("matches path prefixes at segment boundaries, after resolving traversal", () => {
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved")).toBe("https://github.com/nearbear/mush-evolved");
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved/issues/592")).not.toBeNull();
    expect(safeLinkHref("https://github.com/NearBear/Mush-Evolved/issues")).not.toBeNull();
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved-fork")).toBeNull();
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved/../../other/repo")).toBeNull();
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved/%2e%2e/%2e%2e/other/repo")).toBeNull();
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved%2F..%2Fother")).toBeNull();
    expect(safeLinkHref("https://github.com/nearbear/mush-evolved\\..\\..\\other")).toBeNull();
  });

  it("allows the game's own wiki on each environment, and nothing else on workers.dev", () => {
    for (const env of ["", "-staging", "-test"]) {
      const site = `https://mush2-server${env}.nearbearnearbear.workers.dev`;
      expect(safeLinkHref(`${site}/wiki/en/characters/derek/`)).toBe(`${site}/wiki/en/characters/derek/`);
      expect(safeLinkHref(`${site}/`)).toBeNull();
      expect(safeLinkHref(`${site}/auth/discord`)).toBeNull();
      expect(safeLinkHref(`${site}/wiki/../auth/discord`)).toBeNull();
    }
    expect(safeLinkHref("https://evil.workers.dev/wiki/en/")).toBeNull();
    expect(safeLinkHref("https://evil.nearbearnearbear.workers.dev/wiki/en/")).toBeNull();
  });
});

describe("trimLink", () => {
  it("leaves sentence punctuation outside the link", () => {
    expect(trimLink("https://youtu.be/x.")).toEqual({ link: "https://youtu.be/x", trailing: "." });
    expect(trimLink("https://youtu.be/x?!")).toEqual({ link: "https://youtu.be/x", trailing: "?!" });
    expect(trimLink("https://youtu.be/x),")).toEqual({ link: "https://youtu.be/x", trailing: ")," });
    expect(trimLink("https://youtu.be/x]")).toEqual({ link: "https://youtu.be/x", trailing: "]" });
  });

  it("keeps a closing bracket the link opened", () => {
    const link = "https://en.wikipedia.org/wiki/Mush_(video_game)";
    expect(trimLink(link)).toEqual({ link, trailing: "" });
    expect(trimLink(`${link}).`)).toEqual({ link, trailing: ")." });
  });
});

describe("linkPieces", () => {
  it("splits text into plain runs and allowlisted links", () => {
    expect(linkPieces("see (https://youtu.be/x). and https://evil.example/y!")).toEqual([
      { text: "see (" },
      { text: "https://youtu.be/x", href: "https://youtu.be/x" },
      { text: "). and https://evil.example/y!" },
    ]);
  });
});
