import { Menu } from "@base-ui/react/menu";
import { useTranslation } from "react-i18next";
import { CYCLE_CLOCK_ICON, SHIP_RESOURCE_ICONS, TAB_ICONS } from "../art/assets.ts";
import { useLazyPopup } from "./lazyPopup.ts";
import { useReplayHud } from "./replayHud.tsx";

/** A replay's line or message to jump to from the menu (#371): `at` is its server time, if stamped. */
export interface MenuJump {
  kind: "log" | "chat";
  id: number;
  at: number | undefined;
}

export interface MessageMenuProps {
  onStartThread?: (() => void) | undefined;
  onReport?: (() => void) | undefined;
  onRetry?: (() => void) | undefined;
  onEdit?: (() => void) | undefined;
  /** In a replay, "Go to the moment this was written"; ignored live. */
  jump?: MenuJump | undefined;
}

/**
 * A message's "⋯" menu: start a thread (global chat), report, or, on a message that wasn't sent (#588), Retry and
 * Edit; in a replay, on every message and log line, the jump to the step that wrote it. Shown on hover or focus where there is a mouse, always on touch screens and on unsent messages
 * (styles/chat.css). Renders nothing when it would be empty. Every message has one, so the menu is mounted on first
 * use (lazyPopup.ts). Shared by `Thread` and `RoomLog`.
 */
export function MessageMenu({ onStartThread, onReport, onRetry, onEdit, jump }: MessageMenuProps) {
  const { t } = useTranslation();
  const lazy = useLazyPopup();
  const hud = useReplayHud();
  const onJump = hud && jump ? () => hud.jump(jump.kind, jump.id, jump.at) : undefined;
  if (!onStartThread && !onReport && !onRetry && !onEdit && !onJump) return null;
  if (!lazy.armed)
    return (
      <button type="button" className="message-menu-button icon-small" aria-label={t(($) => $.itrackie.messageMenu.open)} aria-haspopup="menu" {...lazy.standIn}>
        ⋯
      </button>
    );
  return (
    <Menu.Root>
      <Menu.Trigger ref={lazy.triggerRef} className="message-menu-button icon-small" aria-label={t(($) => $.itrackie.messageMenu.open)}>
        ⋯
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="end" className="message-menu-positioner">
          <Menu.Popup className="menu-popup">
            {onJump && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onJump}>
                <img className="menu-item-icon" src={CYCLE_CLOCK_ICON} alt="" />
                {t(($) => $.replay.jumpTo)}
              </Menu.Item>
            )}
            {onRetry && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onRetry}>
                {t(($) => $.itrackie.outbox.retry)}
              </Menu.Item>
            )}
            {onEdit && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onEdit}>
                {t(($) => $.itrackie.outbox.edit)}
              </Menu.Item>
            )}
            {onStartThread && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onStartThread}>
                <img className="menu-item-icon" src={TAB_ICONS.threads} alt="" />
                {t(($) => $.itrackie.threads.start)}
              </Menu.Item>
            )}
            {onReport && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onReport}>
                <img className="menu-item-icon" src={SHIP_RESOURCE_ICONS.alerts} alt="" />
                {t(($) => $.itrackie.messageMenu.report)}
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
