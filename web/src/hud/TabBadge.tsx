// A badge across the top edge of a terminal's tab, placed and coloured like the iTrackie's tab badges (settings.css). The
// tab row needs the class `badged-tab-list`, which leaves room above the tabs for it.

/** `info` is blue, `warning` the iTrackie's amber, `alert` its red. */
export type TabBadgeTone = "info" | "warning" | "alert";

interface Props {
  tone: TabBadgeTone;
  text: string | number;
  /** What the badge means, added to the tab's accessible name as hidden text. */
  label: string;
}

export function TabBadge({ tone, text, label }: Props) {
  return (
    <>
      <span className={`tab-badge ${tone}`} aria-hidden="true">
        {text}
      </span>
      {/* The space, outside the span (a name trims each element's own), keeps it a separate word in the tab's name. */}{" "}
      <span className="sr-only">{label}</span>
    </>
  );
}
