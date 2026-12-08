// Remark plugin for chat Markdown (#641): turns the server's canonical moderation placeholders (`[link removed]`,
// `[contact removed]`) in text nodes into `redacted` nodes that Markdown.tsx translates into the player's UI language.

import { CONTACT_REMOVED, LINK_REMOVED } from "@mush2/shared";

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const REDACTED_RE = new RegExp(`(${escapeRe(LINK_REMOVED)}|${escapeRe(CONTACT_REMOVED)})`, "g");

function visit(node: MdNode) {
  if (!node.children || node.type === "link") return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type !== "text") {
      visit(child);
      return [child];
    }
    const text = child.value ?? "";
    const parts = text.split(REDACTED_RE);
    if (parts.length === 1) return [child];
    return parts.filter(Boolean).map((part): MdNode => {
      if (part === LINK_REMOVED || part === CONTACT_REMOVED) {
        const kind = part === CONTACT_REMOVED ? "contact" : "link";
        return { type: "redacted", data: { hName: "redacted", hProperties: { kind } } };
      }
      return { type: "text", value: part };
    });
  });
}

export function remarkRedactions() {
  return (tree: MdNode) => visit(tree);
}
