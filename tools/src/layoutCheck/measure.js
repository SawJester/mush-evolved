// Runs in the page: `npm run layout-check` reads this file as text and calls the function with the exceptions
// (screens.ts). Plain JavaScript because `tools` has no DOM types. Returns every problem as { kind, element, detail }.
//
// All boxes are in window pixels (getBoundingClientRect), so CSS zoom and transforms are already counted.
(exceptions) => {
  /** How far past an edge, or into another control, still counts as touching: rounding and shared borders. */
  const SLACK = 1.5;
  /** Glyph boxes are taller than the letters in them, so this share of the font size may be cut above and below. */
  const TEXT_SLACK = 0.3;
  const CONTROLS = "button, a[href], input, select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=slider]";
  const root = document.documentElement;
  const problems = [];

  const short = (text, max = 40) => {
    const line = text.replace(/\s+/g, " ").trim();
    return line.length > max ? `${line.slice(0, max - 1)}…` : line;
  };
  const tag = (el) => {
    const classes = [...el.classList].slice(0, 3).map((c) => `.${c}`).join("");
    return `${el.localName}${el.id && !/[:«»_]/.test(el.id) ? `#${el.id}` : ""}${classes}`;
  };
  /** An element as text: itself, what it says, and the nearest ancestor with a class if it has none of its own. */
  const describe = (el) => {
    const parent = el.classList.length === 0 ? el.parentElement?.closest("[class]") : null;
    const says = short(el.getAttribute("aria-label") || el.innerText || el.getAttribute("placeholder") || el.querySelector?.("img[alt]")?.alt || "");
    return `${parent ? `${tag(parent)} ` : ""}${tag(el)}${says ? ` "${says}"` : ""}`;
  };
  const allowed = (kind, el, other) =>
    exceptions.some(
      (e) =>
        e.kind === kind &&
        ((el.matches(e.selector) && (!e.other || other?.matches(e.other))) || (other?.matches(e.selector) && (!e.other || el.matches(e.other)))),
    );

  const styles = new Map();
  const styleOf = (el) => {
    let style = styles.get(el);
    if (!style) styles.set(el, (style = getComputedStyle(el)));
    return style;
  };
  const clips = (value) => value === "hidden" || value === "clip";
  const scrolls = (value) => value === "auto" || value === "scroll";

  /** Whether a player can see and use it: drawn, not see-through, and not behind an open window (Base UI marks what is). */
  const shown = (el) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return false;
    return !el.closest("[inert], [data-base-ui-inert]");
  };

  /**
   * The ancestors whose overflow applies to `el`, nearest first: one between a positioned element and the ancestor it
   * is placed against doesn't clip it. The window comes last and isn't listed.
   */
  const containers = (el) => {
    const found = [];
    let { position } = styleOf(el);
    for (let up = el.parentElement; up && up !== root && up !== document.body; up = up.parentElement) {
      const style = styleOf(up);
      const holds = style.transform !== "none" || style.filter !== "none" || style.contain.includes("paint") || style.contain.includes("layout");
      if (position === "fixed" && !holds) continue;
      if (position === "absolute" && style.position === "static" && !holds) continue;
      found.push({ up, style });
      position = style.position;
    }
    return found;
  };

  /** Its box inside the borders. */
  const inner = (el, style) => {
    const r = el.getBoundingClientRect();
    const zoom = el.currentCSSZoom ?? 1;
    const border = (side) => Number.parseFloat(style[`border${side}Width`]) * zoom;
    return { left: r.left + border("Left"), right: r.right - border("Right"), top: r.top + border("Top"), bottom: r.bottom - border("Bottom") };
  };

  const page = { left: 0, top: 0, right: root.clientWidth, bottom: root.clientHeight };

  // 1. The page scrolls sideways, or would if its overflow weren't hidden.
  const past = root.scrollWidth - root.clientWidth;
  if (past > 0 && !allowed("sideways", root)) {
    let widest = null;
    for (const el of document.body.querySelectorAll("*")) {
      if (!shown(el) || containers(el).some(({ style }) => style.overflowX !== "visible")) continue;
      const { right } = el.getBoundingClientRect();
      if (right > page.right + 0.5 && (!widest || right > widest.right)) widest = { el, right };
    }
    problems.push({ kind: "sideways", element: widest ? describe(widest.el) : "the page", detail: `makes the page ${past}px wider than the screen` });
  }

  // 2. Text cut off with neither an ellipsis nor a scroll area to reach the rest.
  const pageScrollsDown = !clips(styleOf(root).overflowY) && !clips(styleOf(document.body).overflowY);
  const cut = (textNode) => {
    const el = textNode.parentElement;
    const range = document.createRange();
    range.selectNodeContents(textNode);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) return null;
    const box = {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)),
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    const zoom = el.currentCSSZoom ?? 1;
    const slackY = Math.max(SLACK, Number.parseFloat(styleOf(el).fontSize) * zoom * TEXT_SLACK);
    // A direction stops counting at the first scroll area or ellipsis: past it the text can be reached, or is marked cut.
    let x = true;
    let y = true;
    const edge = (limit) => {
      const over = [
        x && ["left", limit.left - box.left, SLACK],
        x && ["right", box.right - limit.right, SLACK],
        y && ["top", limit.top - box.top, slackY],
        y && ["bottom", box.bottom - limit.bottom, slackY],
      ].filter((side) => side && side[1] > side[2]);
      const worst = over.sort((a, b) => b[1] - a[1])[0];
      return worst && { side: worst[0], by: Math.round(worst[1]) };
    };
    for (const { up, style } of [{ up: el, style: styleOf(el) }, ...containers(el)]) {
      if (style.display === "inline" || style.display === "contents") continue;
      // Hidden on purpose for screen readers only (.sr-only): a clipped 1px box.
      const own = up.getBoundingClientRect();
      if (clips(style.overflowX) && own.width <= 2 && own.height <= 2) return null;
      if (scrolls(style.overflowX) || (clips(style.overflowX) && style.textOverflow === "ellipsis")) x = false;
      if (scrolls(style.overflowY) || (clips(style.overflowY) && style.webkitLineClamp !== "none")) y = false;
      const limit = inner(up, style);
      if (!clips(style.overflowX)) limit.left = -Infinity, (limit.right = Infinity);
      if (!clips(style.overflowY)) limit.top = -Infinity, (limit.bottom = Infinity);
      const over = edge(limit);
      if (over) return { ...over, by_what: up };
      if (!x && !y) return null;
    }
    if (pageScrollsDown) y = false;
    const over = edge(page);
    return over ? { ...over, by_what: null } : null;
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const reported = new Set();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    if (!node.data.trim() || !el || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TEXTAREA)$/.test(el.tagName) || reported.has(el) || !shown(el)) continue;
    const over = cut(node);
    if (!over || allowed("cut", el)) continue;
    reported.add(el);
    const by = over.by_what === null ? "the edge of the screen" : over.by_what === el ? "its own box" : describeBox(over.by_what);
    problems.push({ kind: "cut", element: describe(el), detail: `text cut off ${over.by}px at the ${over.side} by ${by}` });
  }
  function describeBox(el) {
    return tag(el);
  }

  // 3. Two controls drawn over each other.
  /** The parts of a control that show: a box per line of a wrapped link, cut down to what its containers and the window leave. */
  const visibleParts = (el) => {
    const limits = containers(el).map(({ up, style }) => ({ box: inner(up, style), x: style.overflowX !== "visible", y: style.overflowY !== "visible" }));
    limits.push({ box: page, x: true, y: true });
    // A link in running text is as tall as its glyph boxes, which reach into the lines above and below.
    const style = styleOf(el);
    const trim = style.display === "inline" ? Number.parseFloat(style.fontSize) * (el.currentCSSZoom ?? 1) * TEXT_SLACK : 0;
    return [...el.getClientRects()].flatMap((r) => {
      const part = { left: r.left, right: r.right, top: r.top + trim, bottom: r.bottom - trim };
      for (const { box, x, y } of limits) {
        if (x) (part.left = Math.max(part.left, box.left)), (part.right = Math.min(part.right, box.right));
        if (y) (part.top = Math.max(part.top, box.top)), (part.bottom = Math.min(part.bottom, box.bottom));
      }
      return part.right - part.left > SLACK && part.bottom - part.top > SLACK ? [part] : [];
    });
  };
  const opaque = (el) => {
    const { backgroundColor, backgroundImage } = styleOf(el);
    const alpha = /^rgba?\([^)]*?(?:[,/]\s*([\d.]+%?))?\)$/.exec(backgroundColor);
    const solid = /^rgba\(/.test(backgroundColor) ? Number.parseFloat(alpha?.[1] ?? "1") > 0.5 : backgroundColor !== "transparent";
    return solid || backgroundImage !== "none";
  };
  /**
   * Whether both controls show where they meet. Not when something else is over both, nor when the upper one sits on a
   * panel of its own that covers the lower one (an open window or menu over the page).
   */
  const bothShow = (a, b, x, y) => {
    const stack = document.elementsFromPoint(x, y);
    const at = (el) => stack.findIndex((hit) => hit === el || el.contains(hit));
    const [ia, ib] = [at(a), at(b)];
    if (ia < 0 || ib < 0) return false;
    const [upper, lower] = ia < ib ? [a, b] : [b, a];
    const own = (el) => upper.contains(el) || lower.contains(el) || el.contains(lower);
    return !stack.slice(0, Math.max(ia, ib)).some((el) => !own(el) && opaque(el));
  };

  const controls = [...document.querySelectorAll(CONTROLS)]
    .filter((el) => shown(el) && styleOf(el).pointerEvents !== "none")
    .map((el) => ({ el, parts: visibleParts(el) }))
    .filter(({ parts }) => parts.length > 0);
  for (const [i, a] of controls.entries()) {
    for (const b of controls.slice(i + 1)) {
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const hit = a.parts
        .flatMap((p) => b.parts.map((q) => ({ left: Math.max(p.left, q.left), right: Math.min(p.right, q.right), top: Math.max(p.top, q.top), bottom: Math.min(p.bottom, q.bottom) })))
        .find((r) => r.right - r.left > SLACK && r.bottom - r.top > SLACK && bothShow(a.el, b.el, (r.left + r.right) / 2, (r.top + r.bottom) / 2));
      if (!hit || allowed("overlap", a.el, b.el)) continue;
      problems.push({ kind: "overlap", element: describe(a.el), detail: `overlaps ${describe(b.el)} by ${Math.round(hit.right - hit.left)}x${Math.round(hit.bottom - hit.top)}px` });
    }
  }
  return problems;
}
