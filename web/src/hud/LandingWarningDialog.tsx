// The landing warning (#832): asks a pilot to confirm an action that would leave them with less AP than landing costs.
// Going back sends nothing. The check is `landingWarning` in shared; useLandingGate.ts holds the action meanwhile.

import type { LandingWarning } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { ConfirmPanel } from "./ConfirmPanel.tsx";

export function LandingWarningDialog({ warning, onAnswer }: { warning: LandingWarning | null; onAnswer: (go: boolean) => void }) {
  const { t } = useTranslation();
  if (warning === null) return null;
  return (
    <ConfirmPanel
      open
      onOpenChange={(open) => !open && onAnswer(false)}
      heading={t(($) => $.landingWarning.title)}
      message={t(($) => $.landingWarning.message, { left: warning.left, landing: warning.landing, count: warning.cycles })}
      backLabel={t(($) => $.landingWarning.back)}
      yesLabel={t(($) => $.landingWarning.confirm)}
      yesStyle="warning"
      onYes={() => onAnswer(true)}
    />
  );
}
