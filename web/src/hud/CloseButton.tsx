// The modals' × (modal.css) for a room view panel that has no title bar: the trackers, the notes and the inventory,
// and for a notice toast (Toasts.tsx). Its label is in the site part of the locale, which every page has.

import { useTranslation } from "react-i18next";

export function CloseButton({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return <button type="button" className="dialog-header-close" aria-label={t(($) => $.common.close)} onClick={onClose} />;
}
