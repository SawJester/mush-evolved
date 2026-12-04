// Remark plugin for chat Markdown (#592): splits `text` nodes into text and `safelink` nodes for allowlisted bare URLs,
// which Markdown.tsx draws as a link. The server already removed every other URL; this checks the same allowlist again
// because some Markdown (private notes) is never moderated. `[label](url)` links are `link` nodes, not text, so they
// are never turned into links here, and Markdown.tsx unwraps them to their label. A safelink has no children, so the
// emote plugin (which runs after) leaves its text alone.

import { linkPieces } from "@mush2/shared";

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
    const pieces = linkPieces(child.value ?? "");
    if (pieces.every((p) => !("href" in p))) return [child];
    return pieces.map((p) =>
      "href" in p ? { type: "safelink", data: { hName: "safelink", hProperties: { href: p.href, label: p.text } } } : { type: "text", value: p.text },
    );
  });
}

export function remarkSafeLinks() {
  return (tree: MdNode) => visit(tree);
}
