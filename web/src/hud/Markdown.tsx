// Chat message body: CommonMark plus GFM strikethrough and task lists, limited
// to text formatting. react-markdown builds React elements (never innerHTML)
// and ignores raw HTML. Images, tables, footnotes, autolinks and `[label](url)`
// links are left out on purpose: a remote image would let a message ping a
// server, and link text could disguise where it goes. Disallowed elements are
// unwrapped, so their text still shows. Bare URLs on the allowlist become links
// (remarkSafeLinks, #592). `:tokens:` outside code become emotes (remarkEmotes).

import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmTaskListItemFromMarkdown } from "mdast-util-gfm-task-list-item";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import { gfmTaskListItem } from "micromark-extension-gfm-task-list-item";
import { createContext, memo, useContext } from "react";
import { useTranslation } from "react-i18next";
import { EVERYONE, safeLinkHref } from "@mush2/shared";
import ReactMarkdown, { type Components } from "react-markdown";
import { Emote } from "../emotes/Emote.tsx";
import { remarkEmotes } from "../emotes/remarkEmotes.ts";
import { useMentions } from "./mentionsContext.tsx";
import { remarkMentions } from "./remarkMentions.ts";
import { remarkRedactions } from "./remarkRedactions.ts";
import { remarkSafeLinks } from "./remarkSafeLinks.ts";

const ALLOWED = [
  "p", "strong", "em", "del", "br", "code", "pre", "blockquote",
  "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "input", "hr", "emote", "safelink", "redacted", "mention",
];

function remarkChatGfm(this: { data(): object }) {
  const data = this.data() as { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] };
  (data.micromarkExtensions ??= []).push(gfmStrikethrough(), gfmTaskListItem());
  (data.fromMarkdownExtensions ??= []).push(gfmStrikethroughFromMarkdown(), gfmTaskListItemFromMarkdown());
}

const REMARK_PLUGINS = [remarkChatGfm, remarkSafeLinks, remarkRedactions, remarkEmotes, remarkMentions];

const INLINE_ALLOWED = ["strong", "em", "emote", "redacted"];

/**
 * Disables block syntax and non-emphasis inline syntax so single-line titles ("1. Plan", "- Hull", "#1",
 * "> quote", "---") stay literal while `**bold**`, `*italic*`, `_italic_`, and `***both***` still work.
 */
function remarkInlineOnly(this: { data(): object }) {
  const data = this.data() as { micromarkExtensions?: unknown[] };
  (data.micromarkExtensions ??= []).push({
    disable: {
      null: [
        "autolink",
        "blockQuote",
        "characterReference",
        "codeFenced",
        "codeIndented",
        "codeText",
        "definition",
        "hardBreakEscape",
        "headingAtx",
        "htmlFlow",
        "htmlText",
        "labelStartImage",
        "labelStartLink",
        "list",
        "setextUnderline",
        "thematicBreak",
      ],
    },
  });
}

const INLINE_PLUGINS = [remarkInlineOnly, remarkRedactions, remarkEmotes];

const INLINE_COMPONENTS: Components = {
  ...({
    emote: ({ token }: { token: string }) => <Emote token={token} />,
    redacted: ({ kind }: { kind: string }) => <Redacted kind={kind} />,
  } as Components),
};

/**
 * Single-line title formatting (thread and private channel names): bold, italics, `:emotes:`, and
 * translated moderation placeholders, with no block wrappers or block syntax.
 */
export const InlineMarkdown = memo(function InlineMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={INLINE_PLUGINS} allowedElements={INLINE_ALLOWED} unwrapDisallowed components={INLINE_COMPONENTS}>
      {text}
    </ReactMarkdown>
  );
});

/** Source line (0-based) of the list item being rendered. The checkbox element itself carries no position. */
const ItemLine = createContext(-1);

/**
 * `onToggle(line)` makes checkboxes clickable (0-based source line of the item); without it they are read-only.
 * `links={false}` shows allowlisted URLs as plain text (speech bubbles over the ship, which can't take a click).
 */
export function Markdown({ text, onToggle, links = true }: { text: string; onToggle?: (line: number) => void; links?: boolean }) {
  const components: Components = {
    li: ({ node, children, className }) => (
      <li className={className}>
        <ItemLine.Provider value={node?.position ? node.position.start.line - 1 : -1}>{children}</ItemLine.Provider>
      </li>
    ),
    input: ({ checked, type }) => (type === "checkbox" ? <Box checked={!!checked} onToggle={onToggle} /> : null),
    // An `emote` node from remarkEmotes (#519): drawn from local art by its token, never from a URL in the text.
    ...({
      emote: ({ token }: { token: string }) => <Emote token={token} />,
      safelink: ({ href, label }: { href: string; label: string }) => <SafeLink href={href} label={label} links={links} />,
      redacted: ({ kind }: { kind: string }) => <Redacted kind={kind} />,
      mention: ({ username, raw }: { username: string; raw: string }) => <Mention username={username} raw={raw} />,
    } as Components),
  };
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} allowedElements={ALLOWED} unwrapDisallowed components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}

function Box({ checked, onToggle }: { checked: boolean; onToggle?: (line: number) => void }) {
  const { t } = useTranslation();
  const line = useContext(ItemLine);
  return <input type="checkbox" checked={checked} disabled={!onToggle || line < 0} onChange={() => onToggle?.(line)} aria-label={t(($) => $.itrackie.checkbox)} />;
}

/** A moderation placeholder (#641), translated into the viewer's UI language. */
function Redacted({ kind }: { kind: string }) {
  const { t } = useTranslation();
  return <>{t(($) => (kind === "contact" ? $.itrackie.contactRemoved : $.itrackie.linkRemoved))}</>;
}

/** A `@username` mention (#637): highlighted only when `username` belongs to a crew member in this game, or is `@everyone` (#639). */
function Mention({ username, raw }: { username: string; raw: string }) {
  const { usernames, self } = useMentions();
  if (username === EVERYONE) return <span className="mention">{raw}</span>;
  if (!usernames.has(username)) return <>{raw}</>;
  return <span className={username === self ? "mention mention-self" : "mention"}>{raw}</span>;
}

/** An allowlisted URL (#592), checked once more here so nothing else can render as a link. */
function SafeLink({ href, label, links }: { href: string; label: string; links: boolean }) {
  const safe = links ? safeLinkHref(href) : null;
  if (!safe) return <>{label}</>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}
