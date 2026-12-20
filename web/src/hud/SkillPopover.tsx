// A skill's popover (name, description and effects on hover, focus or tap) and its outlined pick card. The in-game
// skill slots (SkillSlots.tsx), the terminal's research needs and the lobby's character pane all use the popover; it
// lives apart from SkillSlots so the lobby doesn't pull in the in-game picker.

import { Popover } from "@base-ui/react/popover";
import { useTranslation } from "react-i18next";
import { skillStatus } from "@mush2/shared";
import { skillIcon } from "../art/assets.ts";
import { RichText } from "../emotes/Emote.tsx";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { useNames } from "../i18n/names.ts";
import { skillEffectLines } from "../i18n/skillText.ts";
import "./settings.css";
import "./terminal.css";

/**
 * A button whose popover shows a skill's name, description and effects, opened on hover, focus, or tap.
 * The in-game skill slots use it, and so does the lobby's character pane, so a skill reads the same in both.
 */
export function SkillPopover({
  skill,
  className,
  children,
  "aria-label": ariaLabel,
}: {
  skill: string;
  className: string;
  children: React.ReactNode;
  "aria-label"?: string;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const effects = skillEffectLines(t, skill);
  const description: string = t(dynamicKey(`skills.desc.${skill}`), { defaultValue: "" });
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} className={className} aria-label={ariaLabel}>
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card skill-card">
            <strong>{names.skill(skill)}</strong>
            {description && (
              <p>
                <RichText text={description} />
              </p>
            )}
            {effects.length > 0 && (
              <ul>
                {effects.map((line) => (
                  <li key={line}>
                    <RichText text={line} />
                  </li>
                ))}
              </ul>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** An outlined card: title, icon, description. With onSelect the whole card is the click target (a div, not a
 * button, so it keeps the card look instead of the Mush button sprites). */
export function SkillCard({ skill, onSelect }: { skill: string; onSelect?: () => void }) {
  const { t } = useTranslation();
  const names = useNames();
  const effects = skillEffectLines(t, skill);
  const status = skillStatus(skill);
  const interactive = onSelect
    ? {
        role: "button",
        tabIndex: 0,
        onClick: onSelect,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        },
      }
    : {};
  return (
    <div className="skill-pick-card" {...interactive}>
      <header>
        <img src={skillIcon(skill)} alt="" />
        <strong>{names.skill(skill)}</strong>
      </header>
      {status !== "full" && <span className={`skill-status skill-status-${status}`}>{t(($) => $.skills.status[status])}</span>}
      {effects.length > 0 && (
        <ul>
          {effects.map((line) => (
            <li key={line}>
              <RichText text={line} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
