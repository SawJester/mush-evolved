// Remark plugin for chat Markdown (#519): splits `text` nodes into text and `emote` nodes, which become an `<emote>`
// element that Markdown.tsx draws with <Emote>. Inline code and code blocks are their own node types, never `text`,
// so tokens there stay as typed: code is the one way to escape an emote.

import { emotePieces } from "./Emote.tsx";

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, string> };
}

function visit(node: MdNode) {
  if (!node.children) return;
  node.children = node.children.flatMap((child): MdNode[] => {
    if (child.type !== "text") {
      visit(child);
      return [child];
    }
    const pieces = emotePieces(child.value ?? "");
    if (pieces.every((p) => "text" in p)) return [child];
    return pieces.map((p) =>
      "token" in p ? { type: "emote", data: { hName: "emote", hProperties: { token: p.token } } } : { type: "text", value: p.text },
    );
  });
}

export function remarkEmotes() {
  return (tree: MdNode) => visit(tree);
}
