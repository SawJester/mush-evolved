// The kit's icon button proposals: icon-only buttons built from the global Mush button sprites (styles/buttons.css),
// so they keep its bevel, hover and pressed art. Option 1 is a square button (layout only); option 2 joins several
// into one strip, with end caps only at the outer edges. Option 1b is the original's small rounded chat
// button, from the blank 9-slice images in Mush/derived/ui. Not used in the game yet: the styles live in mush2Kit.css.

import type { ReactNode } from "react";
import { BIN_ICON, CHECK_ICON, COLLAPSE_ICON, EXPAND_ICON, STAR_ICON } from "../art/assets.ts";
import { Hint } from "../hud/IconButton.tsx";
import { TerminalFrame } from "../hud/TerminalFrame.tsx";
import { noop, Section } from "./KitSection.tsx";

type Icon = { src: string; label: string };

const ICONS: Icon[] = [
  { src: STAR_ICON, label: "Favourite" },
  { src: BIN_ICON, label: "Delete" },
  { src: CHECK_ICON, label: "Done" },
];
const ZOOM: Icon[] = [
  { src: COLLAPSE_ICON, label: "Zoom out" },
  { src: EXPAND_ICON, label: "Zoom in" },
];

type Size = "small" | "large" | "chat" | "chat32";
const SIZE_CLASS: Record<Size, string> = {
  small: "m2k-icon-small",
  large: "m2k-icon-large",
  chat: "m2k-icon-chat",
  chat32: "m2k-icon-chat m2k-icon-chat32",
};

/** One icon-only sprite button; the label is its accessible name and tooltip. */
function SquareButton({ icon, size, armed, disabled }: { icon: Icon; size: Size; armed?: boolean; disabled?: boolean }) {
  return (
    <Hint label={icon.label}>
      <button
        type="button"
        className={`m2k-icon-button ${SIZE_CLASS[size]}`}
        aria-label={icon.label}
        data-armed={armed ? "" : undefined}
        disabled={disabled}
        onClick={noop}
      >
        <img src={icon.src} alt="" />
      </button>
    </Hint>
  );
}

/** Option 2: buttons joined into one strip (a group with a name). */
function Strip({ icons, size, name }: { icons: Icon[]; size: "small" | "large"; name: string }) {
  return (
    <div className={`m2k-icon-strip m2k-icon-${size}`} role="group" aria-label={name}>
      {icons.map((icon) => (
        <Hint key={icon.label} label={icon.label}>
          <button type="button" className="m2k-icon-button" aria-label={icon.label} onClick={noop}>
            <img src={icon.src} alt="" />
          </button>
        </Hint>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="m2k-icon-row">
      <span className="field-label">{label}</span>
      <div className="m2k-icon-row-items">{children}</div>
    </div>
  );
}

/** The same markup on either surface. */
function IconButtons() {
  return (
    <div className="m2k-icon-buttons">
      <Row label="Text button, for scale">
        <button type="button" onClick={noop}>
          Favourite
        </button>
        <button type="button" onClick={noop}>
          Delete
        </button>
      </Row>
      <Row label="1. Square, small (21px, 1x icon)">
        {ICONS.map((icon) => (
          <SquareButton key={icon.label} icon={icon} size="small" />
        ))}
      </Row>
      <Row label="1. Square, large (40px, 2x icon)">
        {ICONS.map((icon) => (
          <SquareButton key={icon.label} icon={icon} size="large" />
        ))}
      </Row>
      <Row label="1. States: armed, disabled">
        <SquareButton icon={ICONS[0]!} size="small" armed />
        <SquareButton icon={ICONS[1]!} size="small" disabled />
        <SquareButton icon={ICONS[0]!} size="large" armed />
        <SquareButton icon={ICONS[1]!} size="large" disabled />
      </Row>
      <Row label="1b. Chat button style, 24px (1x icon)">
        {ICONS.map((icon) => (
          <SquareButton key={icon.label} icon={icon} size="chat" />
        ))}
      </Row>
      <Row label="1b. Chat button style, 32px (1x icon)">
        {ICONS.map((icon) => (
          <SquareButton key={icon.label} icon={icon} size="chat32" />
        ))}
      </Row>
      <Row label="1b. States: armed, disabled; with a label">
        <SquareButton icon={ICONS[0]!} size="chat" armed />
        <SquareButton icon={ICONS[1]!} size="chat" disabled />
        <SquareButton icon={ICONS[0]!} size="chat32" armed />
        <SquareButton icon={ICONS[1]!} size="chat32" disabled />
        <button type="button" className="m2k-icon-chat m2k-icon-chat-text" onClick={noop}>
          <span>Favourite</span>
        </button>
      </Row>
      <Row label="2. Strip, small">
        <Strip icons={ZOOM} size="small" name="Zoom" />
        <Strip icons={ICONS} size="small" name="Message tools" />
      </Row>
      <Row label="2. Strip, large">
        <Strip icons={ZOOM} size="large" name="Zoom" />
        <Strip icons={ICONS} size="large" name="Message tools" />
      </Row>
    </div>
  );
}

export function IconButtonsSection() {
  return (
    <Section
      id="icon-buttons"
      heading="Icon buttons (proposal)"
      about={
        <>
          Icon-only buttons made from the global <code>button</code> sprites, so they keep the bevel, hover and pressed
          art. Option 1 is a square button: the same 5px caps with a short middle, sized by layout only. Option 1b is the original&apos;s small rounded button
          (the chat and mute buttons): blank 9-slice images in <code>Mush/derived/ui</code> (<code>npm run
          chat-button</code>) drawn with <code>border-image</code>, so the corners stay crisp at any size. Hover art is
          the original&apos;s; it has no pressed art, so the content drops 1px instead. Option 2 joins
          buttons into one strip: caps only on the outer ends, a 1px divider between buttons. Each button&apos;s label is
          its accessible name and a tooltip. Styles are in <code>designKit/mush2Kit.css</code> until one is chosen.
        </>
      }
    >
      <figure>
        <div className="m2k-dark-surface">
          <IconButtons />
        </div>
        <figcaption>Dark panel</figcaption>
      </figure>
      <figure>
        <div className="terminal-popup kit-panel m2k-terminal m2k-terminal-tall">
          <TerminalFrame name="Light card" type="COM_CENTER" login={{ user: "jkim", access: "granted" }} onClose={noop}>
            <IconButtons />
          </TerminalFrame>
        </div>
        <figcaption>Light card, as in a terminal</figcaption>
      </figure>
    </Section>
  );
}
