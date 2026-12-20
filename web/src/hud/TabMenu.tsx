// The iTrackie tab's ⋯ menu, at the right of its title row: Mark all read (#400) and Export as PDF (#701). An open
// private channel has its own (`ChannelMenu`) instead. Renders nothing when it would be empty.

import { Menu } from "@base-ui/react/menu";
import { useTranslation } from "react-i18next";

export function TabMenu({ tabName, onMarkRead, onExport }: {
  /** The tab's (or open thread's) name, for the spoken label of Mark all read. */
  tabName: string;
  /** Absent while there is nothing unread on the tab. */
  onMarkRead?: (() => void) | undefined;
  /** Absent where there is no one channel with messages to export (a list, Search, a replay). */
  onExport?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  if (!onMarkRead && !onExport) return null;
  return (
    <Menu.Root>
      <Menu.Trigger className="tab-menu-button icon-regular" aria-label={t(($) => $.itrackie.tabMenu)}>
        ⋯
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="end" className="message-menu-positioner">
          <Menu.Popup className="menu-popup">
            {onMarkRead && (
              <Menu.Item nativeButton render={<button type="button" />} aria-label={t(($) => $.itrackie.markReadIn, { name: tabName })} onClick={onMarkRead}>
                {t(($) => $.itrackie.markRead)}
              </Menu.Item>
            )}
            {onExport && (
              <Menu.Item nativeButton render={<button type="button" />} onClick={onExport}>
                {t(($) => $.itrackie.exportPdf)}
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
