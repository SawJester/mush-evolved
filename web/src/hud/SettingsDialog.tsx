// The settings button and its dialog. Options apply immediately; there is no Save button.
// Uses the global Mush `button` style and the terminal frame (FramedDialog).

import { CHEATS, type Cheat, type RoleCheat } from "@mush2/shared";
import { AccountSettings } from "../account/AccountSettings.tsx";
import { Credits } from "./Credits.tsx";
import { FramedDialog } from "./FramedDialog.tsx";
import { Hint } from "./IconButton.tsx";
import { Dialog } from "@base-ui/react/dialog";
import { Tabs } from "@base-ui/react/tabs";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTINGS_ICON } from "../art/assets.ts";
import { parseVerbosity, setVerbosity, useVerbosity } from "../announce.ts";
import { parseFogDepth, setFogDepth, useFogDepth } from "../fogDepth.ts";
import { parseStarfieldSetting, setStarfieldSetting, STARFIELD_SETTINGS, useEffectiveStarfieldLevel, useReducedMotion, useStarfieldSetting } from "../graphics.ts";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.tsx";
import { resetDoublePressCount, setSinglePress, useDoublePressesDone, useSinglePress } from "../pressMode.ts";
import { setDamageFlash, useDamageFlashPref } from "../fx/prefs.ts";
import { LOG_POPUP_SETTINGS, parseLogPopups, setLogPopups, useLogPopups } from "../logPopups.ts";
import { setOverheadNames, useOverheadNames } from "../overheadNames.ts";
import { resetTips, setTipsOn, useTipPrefs } from "../tips.ts";
import { parseUiScale, setUiScale, UI_SCALES, useUiScale } from "../uiScale.ts";
import "./settings.css";
import "./terminal.css";
import { TerminalTabList } from "./TerminalTabList.tsx";

/** Cheats that explain themselves in a tooltip on their label. */
const CHEAT_HINTS: Partial<Record<Cheat, "fastExpeditions">> = {
  fastExpeditions: "fastExpeditions",
};

const ROLE_BUTTON_ORDER: readonly RoleCheat[] = ["human", "mush"];

export function SettingsDialog({
  cheatsAllowed,
  activeCheats,
  onCheat,
  onRoleCheat,
  onCheatRoom,
  onLeaveShip,
  onOpenPostGame,
  leaveShip,
  onLeave,
  open,
  onOpenChange,
  hideTrigger = false,
  mainMenu = true,
}: {
  /** The server's dev flag. Without it the Cheats tab is not drawn at all. */
  cheatsAllowed: boolean;
  activeCheats: readonly Cheat[];
  onCheat: (cheat: Cheat, on: boolean) => void;
  onRoleCheat: (role: RoleCheat) => void;
  /** Go to the cheat room (#170). Absent on a ship without one, and while you're in it. */
  onCheatRoom?: (() => void) | undefined;
  /**
   * Leave ship: the server frees the account and closes the socket, which sends the client to the lobby. During
   * pre-selection anyone may (#529), behind a confirmation, leaving the body unclaimed; afterwards the dead may (they
   * stay aboard for the graveyard until then), and the living only as a cheat. Absent in a read-only view (a replay,
   * #727): no Leave ship anywhere.
   */
  onLeaveShip?: (() => void) | undefined;
  /**
   * Opens the early post-game page (#632) when dead in multiplayer, replacing the inline Leave ship confirmation.
   * Single player omits this and keeps the inline confirmation.
   */
  onOpenPostGame?: (() => void) | undefined;
  /** Whether the General tab offers Leave ship, and which confirmation: in pre-selection, or dead after it. Null without `onLeaveShip`. */
  leaveShip: "preselection" | "dead" | null;
  /** Back to the lobby. The seat stays this account's: the lobby boards it back onto the same ship. */
  onLeave: () => void;
  /** Controlled mode, for opening the dialog from another control (the phone menu). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Leave out the gear button when something else opens the dialog. */
  hideTrigger?: boolean;
  /** The Main menu button in the title bar; phones have it in the top bar's menu instead. */
  mainMenu?: boolean;
}) {
  const { t } = useTranslation();
  const fogDepth = useFogDepth();
  const uiScale = useUiScale();
  const starfield = useStarfieldSetting();
  const effectiveStarfield = useEffectiveStarfieldLevel();
  const reducedMotion = useReducedMotion();
  const verbosity = useVerbosity();
  const tips = useTipPrefs();
  const singlePress = useSinglePress();
  const damageFlash = useDamageFlashPref();
  const overheadNames = useOverheadNames();
  const logPopups = useLogPopups();
  const pressesDone = useDoublePressesDone();
  const allOn = CHEATS.every((c) => activeCheats.includes(c));
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {!hideTrigger && (
        <Hint label={t(($) => $.settings.open)}>
          <Dialog.Trigger className="icon-regular" aria-label={t(($) => $.settings.open)}>
            <img src={SETTINGS_ICON} alt="" />
          </Dialog.Trigger>
        </Hint>
      )}
      <FramedDialog
        heading={t(($) => $.settings.title)}
        closeLabel={t(($) => $.settings.close)}
        actions={mainMenu && <button type="button" className="settings-main-menu" onClick={onLeave}>{t(($) => $.topBar.mainMenu)}</button>}
      >
        <Tabs.Root className="settings-tabs" defaultValue={cheatsAllowed ? "cheats" : "general"}>
          <TerminalTabList>
            <Tabs.Tab className="settings-tab" value="general">{t(($) => $.settings.tabs.general)}</Tabs.Tab>
            <Tabs.Tab className="settings-tab" value="appearance">{t(($) => $.settings.tabs.appearance)}</Tabs.Tab>
            <Tabs.Tab className="settings-tab" value="account">{t(($) => $.settings.tabs.account)}</Tabs.Tab>
            {cheatsAllowed && <Tabs.Tab className="settings-tab" value="cheats">{t(($) => $.settings.tabs.cheats)}</Tabs.Tab>}
          </TerminalTabList>
          <Tabs.Panel className="settings-panel" value="general">
        <div className="settings-row">
          <span>{t(($) => $.language.label)}</span>
          <LanguageSwitcher inline />
        </div>
        <label className="settings-row">
          <span>{t(($) => $.settings.announce.label)}</span>
          <select value={verbosity} onChange={(e) => setVerbosity(parseVerbosity(e.target.value))}>
            <option value="all">{t(($) => $.settings.announce.all)}</option>
            <option value="mentions">{t(($) => $.settings.announce.mentions)}</option>
            <option value="off">{t(($) => $.settings.announce.off)}</option>
          </select>
        </label>
        <div className="settings-row">
          <label>
            <input type="checkbox" checked={singlePress} onChange={(e) => setSinglePress(e.target.checked)} /> {t(($) => $.settings.singlePress.label)}
          </label>
        </div>
        <div className="settings-row">
          <label>
            <input type="checkbox" checked={tips.on} onChange={(e) => setTipsOn(e.target.checked)} /> {t(($) => $.settings.tips.show)}
          </label>
          {/* Also restarts the count behind the "press twice" tip (pressMode.ts), so it can show again. */}
          <button
            type="button"
            onClick={() => {
              resetTips();
              resetDoublePressCount();
            }}
            disabled={tips.muted.length === 0 && tips.snoozed.length === 0 && pressesDone === 0}
          >
            {t(($) => $.settings.tips.reset)}
          </button>
        </div>
            {leaveShip === "dead" && onOpenPostGame ? (
              <Dialog.Close render={<button type="button" />} onClick={onOpenPostGame}>
                {t(($) => $.settings.leaveShip.button)}
              </Dialog.Close>
            ) : (
              leaveShip && onLeaveShip && <LeaveShip onLeaveShip={onLeaveShip} dead={leaveShip === "dead"} />
            )}
            <Credits as="p" className="settings-credits" />
          </Tabs.Panel>
          <Tabs.Panel className="settings-panel" value="appearance">
        <label className="settings-row">
          <span>{t(($) => $.settings.uiScale.label)}</span>
          <select value={uiScale} onChange={(e) => setUiScale(parseUiScale(e.target.value))}>
            {UI_SCALES.map((s) => (
              <option key={s} value={s}>{t(($) => $.settings.uiScale[s])}</option>
            ))}
          </select>
        </label>
        <label className="settings-row">
          <span>{t(($) => $.settings.fogDepth.label)}</span>
          <select value={fogDepth} onChange={(e) => setFogDepth(parseFogDepth(e.target.value))}>
            <option value="1">{t(($) => $.settings.fogDepth.one)}</option>
            <option value="2">{t(($) => $.settings.fogDepth.two)}</option>
            <option value="all">{t(($) => $.settings.fogDepth.all)}</option>
          </select>
        </label>
        <div className="settings-group">
          <label className="settings-row">
            <span>{t(($) => $.settings.starfield.label)}</span>
            <select value={starfield} onChange={(e) => setStarfieldSetting(parseStarfieldSetting(e.target.value))}>
              {STARFIELD_SETTINGS.map((s) => (
                <option key={s} value={s}>{t(($) => $.settings.starfield[s])}</option>
              ))}
            </select>
          </label>
          {reducedMotion ? (
            <p className="sub settings-note">{t(($) => $.settings.starfield.reducedMotion)}</p>
          ) : starfield === "auto" ? (
            <p className="sub settings-note">{t(($) => $.settings.starfield.autoUsing, { level: t(($) => $.settings.starfield[effectiveStarfield]) })}</p>
          ) : null}
        </div>
        <div className="settings-row">
          <label>
            <input type="checkbox" checked={overheadNames} onChange={(e) => setOverheadNames(e.target.checked)} /> {t(($) => $.settings.overheadNames.label)}
          </label>
        </div>
        <label className="settings-row">
          <span>{t(($) => $.settings.logPopups.label)}</span>
          <select value={logPopups} onChange={(e) => setLogPopups(parseLogPopups(e.target.value))}>
            {LOG_POPUP_SETTINGS.map((s) => (
              <option key={s} value={s}>{t(($) => $.settings.logPopups[s])}</option>
            ))}
          </select>
        </label>
        {/* Off, or with reduced motion on, nobody hit in combat flashes red (#708). */}
        <div className="settings-row">
          <label>
            <input type="checkbox" checked={damageFlash} onChange={(e) => setDamageFlash(e.target.checked)} /> {t(($) => $.settings.damageFlash.label)}
          </label>
        </div>
          </Tabs.Panel>
          <Tabs.Panel className="settings-panel" value="account">
            <AccountSettings onLeave={onLeave} />
          </Tabs.Panel>
          {cheatsAllowed && (
            <Tabs.Panel className="settings-panel" value="cheats">
          <fieldset className="settings-cheats">
            <div className="settings-cheat-grid">
            {CHEATS.map((cheat) => {
              const box = (
                <label key={cheat} className="settings-cheat">
                  <input type="checkbox" checked={activeCheats.includes(cheat)} onChange={(e) => onCheat(cheat, e.target.checked)} />
                  {t(($) => $.settings.cheats[cheat])}
                </label>
              );
              const hint = CHEAT_HINTS[cheat];
              return hint ? <Hint key={cheat} label={t(($) => $.settings.cheatHints[hint])}>{box}</Hint> : box;
            })}
            </div>
            <button type="button" onClick={() => {
                for (const c of CHEATS) if (activeCheats.includes(c) === allOn) onCheat(c, !allOn);
              }}>
              {t(($) => (allOn ? $.settings.cheats.disableAll : $.settings.cheats.enableAll))}
            </button>
            <div className="settings-cheat-row">
              {ROLE_BUTTON_ORDER.map((role) => (
                <button key={role} type="button" onClick={() => onRoleCheat(role)}>
                  {t(($) => $.settings.cheats.role[role])}
                </button>
              ))}
            </div>
            {onCheatRoom && <button type="button" onClick={onCheatRoom}>{t(($) => $.settings.cheats.goToCheatRoom)}</button>}
            {/* During pre-selection, or once dead, the General tab's Leave ship is the real one. */}
            {!leaveShip && onLeaveShip && <button type="button" onClick={onLeaveShip}>{t(($) => $.settings.cheats.leaveShip)}</button>}
          </fieldset>
            </Tabs.Panel>
          )}
        </Tabs.Root>
      </FramedDialog>
    </Dialog.Root>
  );
}

/** Leave ship during pre-selection (#529), with an inline confirmation: the body stays aboard for the next player. */
function LeaveShip({ onLeaveShip, dead }: { onLeaveShip: () => void; dead: boolean }) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)}>
        {t(($) => $.settings.leaveShip.button)}
      </button>
    );
  }
  return (
    <div className="settings-leave" role="group" aria-label={t(($) => $.settings.leaveShip.button)}>
      <p>{t(($) => (dead ? $.settings.leaveShip.confirmDead : $.settings.leaveShip.confirm))}</p>
      <div className="settings-leave-buttons">
        <button type="button" onClick={onLeaveShip}>{t(($) => $.settings.leaveShip.yes)}</button>
        <button type="button" onClick={() => setConfirming(false)}>{t(($) => $.settings.leaveShip.no)}</button>
      </div>
    </div>
  );
}
