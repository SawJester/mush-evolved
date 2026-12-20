// Expo Plan (owner, 2026-12-18; shared/src/expoPlan.ts): the action button on your own panel opens this, one per
// U-turn, Traitor or Rebel skill you hold. Tick any number of sectors (every sector a planet can have); Save sends the
// offered action with that list, and an empty list clears the plan. Saving is the dialog's confirm, so it takes one
// press (web/CLAUDE.md), as Tell joke does.

import { Dialog } from "@base-ui/react/dialog";
import { EXPO_PLAN_SKILLS, PLANET_TAG_IDS, type Action, type PlanetTag } from "@mush2/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { FramedDialog } from "./FramedDialog.tsx";
import { SectorIcon, useSectorName } from "./SectorIcon.tsx";
import { SubmitError } from "./SubmitError.tsx";
import { noticeFailure, useSubmitState, type Submitted } from "../reliableSubmit.ts";

export type ExpoPlan = Extract<Action, { type: "expo_plan" }>;

export function ExpoPlanDialog({
  offer,
  onClose,
  onAction,
}: {
  /** The offered Expo Plan being edited (its `sectors` are the plan as it stands), or null while closed. */
  offer: ExpoPlan | null;
  onClose: () => void;
  /** Sends the action; its answer to come keeps the dialog open until it lands (#590). */
  onAction: (action: Action) => Submitted;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const sectorName = useSectorName();
  const [picked, setPicked] = useState<readonly PlanetTag[]>([]);
  const open = offer !== null;
  const { pending, failure, run, clear } = useSubmitState();
  const inFlight = useRef<Submitted>(undefined);
  // Starts from the plan as it stands each time it opens.
  useEffect(() => {
    if (offer) setPicked(offer.sectors);
  }, [offer]);
  const close = () => {
    if (pending) noticeFailure(inFlight.current);
    clear();
    onClose();
  };
  const toggle = (tag: PlanetTag, on: boolean) => setPicked((now) => (on ? [...now, tag] : now.filter((x) => x !== tag)));
  const skill = offer ? names.skill(offer.skill) : "";

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && close()}>
      <FramedDialog heading={t(($) => $.expoPlan.title, { skill })} closeLabel={t(($) => $.expoPlan.cancel)}>
        <form
          className="rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!offer) return;
            // In the game's own order, whatever order they were ticked in.
            const submitted = onAction({ ...offer, sectors: PLANET_TAG_IDS.filter((tag) => picked.includes(tag)) });
            inFlight.current = submitted;
            run(submitted, close);
          }}
        >
          <p className="sub rename-hint">{t(($) => $.expoPlan.hint, { action: offer ? names.action(EXPO_PLAN_SKILLS[offer.skill]) : "" })}</p>
          <ul className="expo-plan-sectors" aria-label={t(($) => $.expoPlan.sectors)}>
            {PLANET_TAG_IDS.map((tag) => (
              <li key={tag}>
                <label>
                  <input type="checkbox" checked={picked.includes(tag)} onChange={(e) => toggle(tag, e.target.checked)} />
                  <SectorIcon sector={tag} />
                  <span>{sectorName(tag)}</span>
                </label>
              </li>
            ))}
          </ul>
          <SubmitError failure={failure} />
          <div className="skill-confirm-buttons">
            <button type="button" onClick={() => setPicked([])} disabled={picked.length === 0}>
              {t(($) => $.expoPlan.deselectAll)}
            </button>
            <button type="button" onClick={close}>
              {t(($) => $.expoPlan.cancel)}
            </button>
            <button type="submit" disabled={pending}>
              {t(($) => $.expoPlan.save)}
            </button>
          </div>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}
