import { describe, expect, it } from "vitest";
import { moderateChat, moderateName, SLUR_FILTER, wordFilter } from "../src/moderation.ts";
import { SLURS, TEST_WORD } from "../src/slurList.ts";
import { MAX_CHAT_LENGTH, MAX_CHAT_LINES } from "../src/chat.ts";

describe("moderateChat", () => {
  it("collapses spaces and strips invisible characters", () => {
    expect(moderateChat("  hi​ \t there‮ ")).toEqual({ ok: true, text: "hi there" });
  });

  it("keeps line breaks, folds CRLF, trims line edges, and allows one blank line", () => {
    expect(moderateChat("# Plan \r\n\r\n\r\n\r\n- [ ]  one\n  - [x] two ")).toEqual({
      ok: true,
      text: "# Plan\n\n- [ ] one\n- [x] two",
    });
  });

  it("rejects too many lines", () => {
    expect(moderateChat(Array(MAX_CHAT_LINES + 1).fill("a").join("\n")).ok).toBe(false);
    expect(moderateChat(Array(MAX_CHAT_LINES).fill("a").join("\n")).ok).toBe(true);
  });

  it("rejects empty and over-long messages", () => {
    expect(moderateChat(" ​ ").ok).toBe(false);
    expect(moderateChat("x".repeat(MAX_CHAT_LENGTH + 1)).ok).toBe(false);
  });

  it("removes links", () => {
    expect(moderateChat("see https://evil.example/x and www.spam.test")).toEqual({
      ok: true,
      text: "see [link removed] and [link removed]",
    });
  });

  it("masks words passed in case-insensitively, whole words only", () => {
    const darn = wordFilter(["darn"]);
    expect(moderateChat("Darn it, DARN", darn)).toEqual({ ok: true, text: "**** it, ****" });
    expect(moderateChat("darned", darn)).toEqual({ ok: true, text: "darned" });
  });

  it("masks words that start or end with an accented letter, with or without the accent", () => {
    const words = wordFilter(["café", "étoile"]);
    expect(moderateChat("un café ici", words)).toEqual({ ok: true, text: "un **** ici" });
    expect(moderateChat("une étoile", words)).toEqual({ ok: true, text: "une ******" });
    expect(moderateChat("ÉTOILE! (cafe)", words)).toEqual({ ok: true, text: "******! (****)" });
    expect(moderateChat("décafé", words)).toEqual({ ok: true, text: "décafé" });
  });

  it("masks the made-up test word by default", () => {
    expect(moderateChat(`oh ${TEST_WORD}`)).toEqual({ ok: true, text: `oh ${"*".repeat(TEST_WORD.length)}` });
  });
});

// The list's own words come from slurList.ts, so this file doesn't spell them out.
describe("the slur list (#325)", () => {
  const masked = (s: string) => "*".repeat(s.length);
  const mask = (s: string) => SLUR_FILTER.mask(s);
  const LEET: Record<string, string> = { a: "4", e: "3", i: "1", o: "0" };
  // Letters that collapse to one when repeated (slurList.ts), so tripling one still matches.
  const COLLAPSES_TO_ONE = /[^begolst\P{L}]/u;

  it("masks every listed word in any case, inside a sentence", () => {
    for (const { word } of SLURS) {
      expect(mask(`you ${word}.`), word).toBe(`you ${masked(word)}.`);
      expect(mask(word.toUpperCase()), word).toBe(masked(word));
    }
  });

  it("masks plural, leetspeak and repeated-letter forms", () => {
    for (const { word } of SLURS) {
      expect(mask(`${word}s`).startsWith(masked(word)), `${word}s`).toBe(true);
      const leet = word.replace(/[aeio]/, (c) => LEET[c]!);
      expect(mask(leet), leet).toBe(masked(leet));
      const i = word.search(COLLAPSES_TO_ONE);
      const repeated = word.slice(0, i) + word[i]!.repeat(3) + word.slice(i + 1);
      expect(mask(repeated), repeated).toBe(masked(repeated));
    }
  });

  it("masks listed words written without their accents", () => {
    for (const { word } of SLURS.filter((e) => /[^\p{ASCII}]/u.test(e.word))) {
      const bare = word.normalize("NFD").replace(/\p{M}/gu, "");
      expect(mask(bare), bare).toBe(masked(bare));
    }
  });

  it.each(SLURS.flatMap((e) => e.whitelist ?? []))("leaves the whitelisted innocent word %j alone", (term) => {
    expect(mask(`a ${term} b`)).toBe(`a ${term} b`);
  });

  it("leaves swearing alone", () => {
    for (const s of ["shit, fuck this", "merde, putain", "mierda, joder", "bastard", "salope", "puta"]) expect(mask(s)).toBe(s);
  });

  it("leaves innocent words in en/fr/es alone, including near-misses of listed words", () => {
    const innocent = [
      "je suis en retard", // late
      "un retardateur", // a timer
      "el gato negro", // black
      "Kike y Paco",
      "un tapete rojo", // a rug
      "youpi !",
      "un fagot de bois",
      "el pedal del freno",
      "la trisomie 21",
      "le Níger",
      "elle est folle",
      "Scunthorpe",
      "my abonnement",
      "Ninja, niggle, Nigeria",
      "spasm, transit, mongoose",
    ];
    for (const s of innocent) expect(mask(s)).toBe(s);
  });
});

describe("moderateChat allowlisted links (#592)", () => {
  const keep = (s: string) => moderateChat(s, undefined, undefined, { keepSafeLinks: true });

  it("keeps allowlisted links when asked, and removes the rest with their punctuation kept", () => {
    expect(keep("see https://en.emushpedia.com/wiki/Daedalus, not https://evil.example/x.")).toEqual({
      ok: true,
      text: "see https://en.emushpedia.com/wiki/Daedalus, not [link removed].",
    });
    expect(keep("http://en.wikipedia.org/ www.youtube.com/x https://en.emushpedia.com@evil.com/")).toEqual({
      ok: true,
      text: "[link removed] [link removed] [link removed]",
    });
  });

  it("removes every link by default, as in names", () => {
    expect(moderateChat("https://youtu.be/x.")).toEqual({ ok: true, text: "[link removed]." });
    expect(moderateName("me https://youtu.be/x")).toBe("me [link removed]");
  });
});

describe("fancy letters and spaced-out words (#640)", () => {
  const mask = (s: string) => SLUR_FILTER.mask(s);
  const stars = (n: number) => "*".repeat(n);

  it("masks math bold letters", () => {
    expect(mask("hey 𝐳𝐨𝐫𝐛𝐥𝐚𝐱𝐭!")).toBe(`hey ${stars(8)}!`);
  });

  it("masks circled letters", () => {
    expect(mask("ⓩⓞⓡⓑⓛⓐⓧⓣ")).toBe(stars(8));
    expect(mask("ⓏⓄⓇⒷⓁⒶⓍⓉ")).toBe(stars(8));
  });

  it("masks script letters", () => {
    expect(mask("𝓏ℴ𝓇𝒷𝓁𝒶𝓍𝓉")).toBe(stars(8));
  });

  it("masks spaced-out letters including the spaces between them", () => {
    expect(mask("z o r b l a x t")).toBe(stars(15));
    expect(mask("hey z o r b l a x t bye")).toBe(`hey ${stars(15)} bye`);
  });

  it("masks dotted and punctuated letters including the separators between them", () => {
    expect(mask("z.o.r.b.l.a.x.t")).toBe(stars(15));
    expect(mask("you z.o.r.b.l.a.x.t.")).toBe(`you ${stars(15)}.`);
    expect(mask("a z.o.r.b.l.a.x.t")).toBe(`a ${stars(15)}`);
    expect(mask("z-o-r-b-l-a-x-t")).toBe(stars(15));
  });

  it("masks fancy letters when also spaced or dotted", () => {
    expect(mask("𝐳 𝐨 𝐫 𝐛 𝐥 𝐚 𝐱 𝐭")).toBe(stars(15));
    expect(mask("ⓩ.ⓞ.ⓡ.ⓑ.ⓛ.ⓐ.ⓧ.ⓣ")).toBe(stars(15));
  });

  it("leaves unlisted fancy letters, superscripts and ligatures unchanged", () => {
    const text = "𝐱² + 1ˢᵗ ﬁnd ⓗⓔⓛⓛⓞ 𝓏ℴ𝓇𝒷";
    expect(mask(text)).toBe(text);
    expect(moderateChat(text)).toEqual({ ok: true, text });
  });

  it("leaves ordinary sentences with single-letter words alone", () => {
    for (const s of ["I a m", "a b c d", "I a m a player", "a.b.c.d", "x + y = z"]) {
      expect(mask(s), s).toBe(s);
    }
  });

  it("applies in moderateChat and moderateName", () => {
    expect(moderateChat("𝐳𝐨𝐫𝐛𝐥𝐚𝐱𝐭")).toEqual({ ok: true, text: stars(8) });
    expect(moderateChat("z o r b l a x t")).toEqual({ ok: true, text: stars(15) });
    expect(moderateName("ⓩⓞⓡⓑⓛⓐⓧⓣ")).toBe(stars(8));
    expect(moderateName("z.o.r.b.l.a.x.t")).toBe(stars(15));
  });
});

describe("contact details and bare domains (#641)", () => {
  const keep = (s: string) => moderateChat(s, undefined, undefined, { keepSafeLinks: true });

  it("removes bare domains with common TLDs, keeping trailing punctuation", () => {
    expect(moderateChat("see example.com.")).toEqual({ ok: true, text: "see [link removed]." });
    expect(keep("see example.com, or (sub.example.co.uk)")).toEqual({
      ok: true,
      text: "see [link removed], or ([link removed])",
    });
  });

  it("removes bare domains with paths", () => {
    expect(moderateChat("join discord.gg/abc!")).toEqual({ ok: true, text: "join [link removed]!" });
    expect(keep("dm t.me/someone?ref=1")).toEqual({ ok: true, text: "dm [link removed]" });
  });

  it("replaces email addresses with [contact removed]", () => {
    expect(moderateChat("write a@b.co.")).toEqual({ ok: true, text: "write [contact removed]." });
    expect(moderateChat("reach alice.fr+mush@sub.example.org or user@www.example.com")).toEqual({
      ok: true,
      text: "reach [contact removed] or [contact removed]",
    });
  });

  it.each([
    ["555-123-4567", "call [contact removed].", "call 555-123-4567."],
    ["(555) 123-4567", "num [contact removed]", "num (555) 123-4567"],
    ["+1 (555) 123-4567", "[contact removed]", "+1 (555) 123-4567"],
    ["+33 6 12 34 56 78", "mon tel [contact removed]", "mon tel +33 6 12 34 56 78"],
    ["+33 (0)6 12 34 56 78", "[contact removed]", "+33 (0)6 12 34 56 78"],
    ["06.12.34.56.78", "[contact removed]", "06.12.34.56.78"],
    ["+34 612 345 678", "llámame al [contact removed]", "llámame al +34 612 345 678"],
    ["12345678", "[contact removed]", "12345678"],
    ["1234-5678", "([contact removed])", "(1234-5678)"],
  ])("replaces phone number format %s with [contact removed]", (_label, expected, input) => {
    expect(moderateChat(input)).toEqual({ ok: true, text: expected });
  });

  it("keeps allowlisted https links intact even when their path contains 8+ digits", () => {
    const url = "https://www.youtube.com/watch?v=1234567890";
    expect(keep(`watch ${url} now`)).toEqual({ ok: true, text: `watch ${url} now` });
  });

  it.each([
    "e.g. check oxygen",
    "open file.txt please",
    "ask Mr.Smith in the lab",
    "room 2.5 is cold",
    "Done.No problem, Wait.It works",
    "I have 12 AP and 6 MP left",
    "day 3 cycle 5, coords 12, -4",
    "hull is at 3/12 and date 12/04/2026",
    "7 digits 1234567 or 123 4567 pass",
    "ping @name, my insta is foo",
  ])("passes false positive unchanged: %s", (text) => {
    expect(moderateChat(text)).toEqual({ ok: true, text });
  });
});
