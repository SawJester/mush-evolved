// Remark plugin for chat mentions (#637): splits `text` nodes on `@username` tokens into text and `mention` nodes,
// which Markdown.tsx draws with `<Mention>` (highlighting only crew members in this game, leaving others as plain
// text). Inline code, fenced code blocks, links, safelinks, redactions and emotes are their own node types, never
// `text`, so `@username` inside code or URLs stays untouched.

import { mentionPieces } from "@mush2/shared";

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
}

function visit(node: MdNode) {
  if (!node.children || node.type === "link") return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type !== "text") {
      visit(child);
      return [child];
    }
    const text = child.value ?? "";
    if (!text.includes("@")) return [child];
    const pieces = mentionPieces(text);
    if (pieces.every((p) => "text" in p)) return [child];
    return pieces.map((p) =>
      "mention" in p
        ? { type: "mention", data: { hName: "mention", hProperties: { username: p.mention, raw: p.raw } } }
        : { type: "text", value: p.text },
    );
  });
}

export function remarkMentions() {
  return (tree: MdNode) => visit(tree);
}
