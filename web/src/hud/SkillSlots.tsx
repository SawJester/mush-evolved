// The three skill slots, then the book slot, overlaid on the top-right of a character portrait. Skills are public
// to everyone in the room; someone else's empty slots are left out. On your own portrait an empty slot is an amber socket with a gold plus that opens the picker; picks are
// permanent. The book slot is filled only by reading a skill book (an item action), so it never has a plus.
// Which skills can be picked comes from view.actions, never computed here.
// A Mush looking at their own portrait, or another living Mush in their room, gets a toggle left of the top slot that swaps the
// stack for the four Mush skill slots. It only changes what is drawn (to save space); both sets stay picked.
// The picker is a FramedDialog, like the settings window. Choosing a skill swaps the list for a confirmation of that
// one skill in the same window; Back, Escape or a click outside returns to the list.

import { Dialog } from "@base-ui/react/dialog";
import { useDialogBack } from "./backButton.ts";
import { FramedDialog } from "./FramedDialog.tsx";
import { Hint } from "./IconButton.tsx";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isMushSkill, legalIn, MUSH_SKILL_SLOTS, SKILL_SLOTS, type Action, type PlayerView } from "@mush2/shared";
import { GOLD_PLUS_ICON, MUSH_ICON, skillIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { SkillCard, SkillPopover } from "./SkillPopover.tsx";
import "./settings.css";
import "./terminal.css";

export function SkillSlots({
  view,
  skills,
  bookSkill,
  mushSkills,
  isYou,
  onAction,
}: {
  /** Only your own slots read it (the skills on offer); others' are read-only and may have none (#792). */
  view?: PlayerView | undefined;
  skills: readonly string[];
  bookSkill?: string;
  mushSkills?: readonly string[];
  isYou: boolean;
  onAction: (action: Action) => void;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [showMush, setShowMush] = useState(false);
  const canToggle = mushSkills !== undefined;
  const mush = canToggle && showMush;
  const offered = isYou && view
    ? legalIn(view)
        .flatMap((a) => (a.type === "pick_skill" && isMushSkill(a.skill) === mush ? [a.skill] : []))
        .sort((a, b) => String(names.skill(a)).localeCompare(String(names.skill(b)), i18n.language))
    : [];
  const slots = mush ? mushSkills : skills;
  // The phone's back button on the confirmation goes back to the list; on the list, FramedDialog's own step closes it.
  useDialogBack(open && pending ? () => setPending(null) : null);

  return (
    <div className={mush ? "skill-slots skill-slots-mush" : "skill-slots"}>
      {canToggle && (
        <Hint label={t(($) => (mush ? $.skills.showHuman : $.skills.showMush))}>
          <button
            type="button"
            className="skill-slot skill-toggle"
            aria-pressed={mush}
            aria-label={t(($) => $.skills.mushToggle)}
            onClick={() => setShowMush(!mush)}
          >
            <img src={MUSH_ICON} alt="" />
          </button>
        </Hint>
      )}
      <ul>
        {Array.from({ length: mush ? MUSH_SKILL_SLOTS : SKILL_SLOTS }, (_, i) => {
          const skill = slots[i];
          // Someone else's empty slots aren't drawn, so they don't cover the portrait.
          if (!skill && !isYou) return null;
          return (
            <li key={i}>
              {skill ? (
                <SkillSlot skill={skill} />
              ) : (
                <Hint label={t(($) => (mush ? $.skills.pickMush : $.skills.pick))}>
                  <button
                    type="button"
                    className="skill-slot skill-slot-open"
                    disabled={offered.length === 0}
                    aria-label={mush ? t(($) => $.skills.mushSlot, { n: i + 1 }) : t(($) => $.skills.slot, { n: i + 1 })}
                    onClick={() => setOpen(true)}
                  >
                    <img src={GOLD_PLUS_ICON} alt="" />
                  </button>
                </Hint>
              )}
            </li>
          );
        })}
        {!mush && (bookSkill || isYou) && (
          <li className="skill-slot-book">
            {bookSkill ? (
              <SkillSlot skill={bookSkill} />
            ) : (
              <Hint label={t(($) => $.skills.bookSlotHint)}>
                <span className="skill-slot skill-slot-empty" role="img" aria-label={t(($) => $.skills.bookSlot)} />
              </Hint>
            )}
          </li>
        )}
      </ul>
      {isYou && (
        <Dialog.Root
          open={open}
          onOpenChange={(o, details) => {
            // While confirming, Escape or a click outside steps back to the list instead of closing the picker.
            if (!o && pending && details.reason !== "close-press") {
              details.cancel();
              setPending(null);
              return;
            }
            setOpen(o);
            if (!o) setPending(null);
          }}
        >
          <FramedDialog className="skill-picker" heading={t(($) => (mush ? $.skills.mushTitle : $.skills.title))} closeLabel={t(($) => $.skills.close)}>
            {pending ? (
              <div className="skill-confirm">
                <SkillCard skill={pending} />
                <p className="confirm-message">{t(($) => $.skills.confirm, { skill: names.skill(pending) })}</p>
                <p className="skill-warning">{t(($) => $.skills.warning)}</p>
                <div className="skill-confirm-buttons">
                  <button type="button" onClick={() => setPending(null)}>
                    {t(($) => $.skills.back)}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onAction({ type: "pick_skill", skill: pending });
                      setOpen(false);
                      setPending(null);
                    }}
                  >
                    {t(($) => $.skills.confirmYes)}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="skill-warning">{t(($) => $.skills.warning)}</p>
                <ul className="skill-list">
                  {offered.map((skill) => (
                    <li key={skill}>
                      <SkillCard skill={skill} onSelect={() => setPending(skill)} />
                    </li>
                  ))}
                </ul>
              </>
            )}
          </FramedDialog>
        </Dialog.Root>
      )}
    </div>
  );
}

/** A filled slot. The name and description open in a popover on hover, focus, or tap (touch has no hover). */
function SkillSlot({ skill }: { skill: string }) {
  const names = useNames();
  return (
    <SkillPopover skill={skill} className="skill-slot" aria-label={names.skill(skill)}>
      <img src={skillIcon(skill)} alt="" />
    </SkillPopover>
  );
}
