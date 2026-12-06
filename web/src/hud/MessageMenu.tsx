import { Menu } from "@base-ui/react/menu";
import { useTranslation } from "react-i18next";
import { SHIP_RESOURCE_ICONS, TAB_ICONS } from "../art/assets.ts";
import { useLazyPopup } from "./lazyPopup.ts";

/**
 * A message's "⋯" menu: start a thread (global chat), report, or, on a message that wasn't sent (#588), Retry and
 * Edit. Shown on hover or focus where there is a mouse, always on touch screens and on unsent messages
 * (styles/chat.css). Renders nothing when it would be empty. Every message has one, so the menu is mounted on first
 * use (lazyPopup.ts). Shared by `Thread` and `RoomLog`.
 */
export function MessageMenu({
  onStartThread,
  report = false,
  onRetry,
  onEdit,
}: {
  onStartThread?: (() => void) | undefined;
  report?: boolean;
  onRetry?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const lazy = useLazyPopup();
  if (!onStartThread && !report && !onRetry && !onEdit) return null;
  if (!lazy.armed)
    return (
      <button type="button" className="message-menu-button" aria-label={t("itrackie.messageMenu.open")} aria-haspopup="menu" {...lazy.standIn}>
        ⋯
      </button>
    );
  return (
    <Menu.Root>
      <Menu.Trigger ref={lazy.triggerRef} className="message-menu-button" aria-label={t("itrackie.messageMenu.open")}>
        ⋯
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="end" className="message-menu-positioner">
          <Menu.Popup className="menu-popup">
            {onRetry && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onRetry}>
                {t("itrackie.outbox.retry")}
              </Menu.Item>
            )}
            {onEdit && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onEdit}>
                {t("itrackie.outbox.edit")}
              </Menu.Item>
            )}
            {onStartThread && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onStartThread}>
                <img className="menu-item-icon" src={TAB_ICONS.threads} alt="" />
                {t("itrackie.threads.start")}
              </Menu.Item>
            )}
            {/* TODO(report): a placeholder; reporting isn't built yet, so it does nothing. */}
            {report && (
              <Menu.Item nativeButton render={<button type="button" />}>
                <img className="menu-item-icon" src={SHIP_RESOURCE_ICONS.alerts} alt="" />
                {t("itrackie.messageMenu.report")}
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
