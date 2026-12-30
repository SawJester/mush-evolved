// The Com center terminal's window, in three tabs: Overview (the link with Sol, drawn as a spectrogram, and NERON's
// update), Xyloph, and Signals (Signals.tsx: every merchant ship and rebel base that reached the Daedalus and its
// conversation, Comms Officer access only; docs/plans/archive/signals.md). The screen (`view.comms.terminal`) is read-only for
// anyone at the terminal; every button comes from view.actions.

import { Tabs } from "@base-ui/react/tabs";
import { Tooltip } from "@base-ui/react/tooltip";
import { type Action, type EquipmentView, type MinigameType, type PlayerView, REBEL_BASES, type RebelBaseId, type RebelStatuses, XYLOPH_IDS } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { REBEL_BASE_ICONS, XYLOPH_DONE, XYLOPH_TODO } from "../art/assets.ts";
import { RichText } from "../emotes/Emote.tsx";
import { useNames } from "../i18n/names.ts";
import { ActionButton } from "./ActionButton.tsx";
import { ActionLabel } from "./ActionLabel.tsx";
import { UnavailableButton } from "./CommandTerminal.tsx";
import { ProgressButton, ProgressWork } from "./ProgressWork.tsx";
import { gainHint } from "./RelayDetails.tsx";
import { Signals } from "./Signals.tsx";
import { SignalsBadge } from "./SignalsBadge.tsx";
import { TabBadge } from "./TabBadge.tsx";
import { CommsMinigames } from "./CommsMinigames.tsx";
import type { Submitted } from "../reliableSubmit.ts";
import { signalStrength, solDb, Spectrogram } from "./Spectrogram.tsx";
import { terminalLogin } from "./terminalUsername.ts";
import "./settings.css";
import { TerminalTabList } from "./TerminalTabList.tsx";

interface Props {
  terminal: EquipmentView;
  view: PlayerView;
  onAction: (action: Action) => void;
  /** Posts a contacted merchant's deals to the Comms feature (sharedTrades.ts). */
  onShareTrade?: ((signal: string) => void) | undefined;
  /** Schedules a Comms Officer minigame for tomorrow (minigames.ts, #742). */
  onScheduleMinigame?: ((minigame: MinigameType, word?: string) => Submitted) | undefined;
  /** Cancels the currently scheduled minigame (minigames.ts, #742). */
  onCancelMinigame?: (() => Submitted) | undefined;
  /** The tab and the signal's conversation it opens on (the design kit's Signals figures); the game opens on Overview. */
  initialTab?: CommsTab;
  initialSignal?: string;
}

type CommsTab = "overview" | "xyloph" | "signals" | "minigames";

export function CommsCenter({ terminal, view, onAction, onShareTrade, onScheduleMinigame, onCancelMinigame, initialTab = "overview", initialSignal }: Props) {
  const { t } = useTranslation();
  const names = useNames();
  const [tab, setTab] = useState<CommsTab>(initialTab);
  const screen = view.comms.terminal;
  const find = (type: Action["type"]) => view.actions.find(({ action: a }) => a.type === type && "equipment" in a && a.equipment === terminal.id);
  const contactSol = find("contact_sol");
  const xyloph = find("contact_xyloph");
  const neron = find("update_neron");
  const officer = terminalLogin(terminal.type, view, terminal.id).access !== "limited";
  if (!screen) return null;
  const db = solDb(screen.solChance);
  return (
    <Tabs.Root className="settings-tabs" value={tab} onValueChange={(value) => setTab(value as CommsTab)}>
      <TerminalTabList className="progress-tab-list comms-tab-list badged-tab-list" aria-label={names.equipment(terminal.type)}>
        <Tabs.Tab className="settings-tab" value="overview">{t(($) => $.comms.overviewTitle)}</Tabs.Tab>
        <Tabs.Tab className="settings-tab" value="xyloph">
          {t(($) => $.comms.xylophTitle)}
          <XylophBadge left={screen.xylophLeft} />
        </Tabs.Tab>
        <Tabs.Tab className="settings-tab" value="signals">
          {t(($) => $.signals.title)}
          {screen.signals && <SignalsBadge signals={screen.signals} />}
        </Tabs.Tab>
        <Tabs.Tab className="settings-tab" value="minigames">{t(($) => $.minigames.tab)}</Tabs.Tab>
      </TerminalTabList>
      <Tabs.Panel value="overview">
        <div className="research-list">
          <section className="research-item comms-sol" aria-label={t(($) => $.actions.contactSol)}>
            {contactSol ? (
              <ActionButton className="big comms-sol-contact" view={view} option={contactSol} onAction={onAction}>
                <ActionLabel text={t(($) => $.actions.contactSol)} cost={contactSol.cost} chance={contactSol.chance} />
              </ActionButton>
            ) : (
              <UnavailableButton
                className="comms-sol-contact"
                reason={view.comms.linked ? t(($) => $.comms.solAlreadyLinked) : t(($) => $.comms.solUnavailable)}
                ap={view.config.contactSolAp}
              >
                {t(($) => $.actions.contactSol)}
              </UnavailableButton>
            )}
            <Spectrogram
              db={db}
              linked={view.comms.linked}
              status={view.comms.linked ? t(($) => $.comms.linked) : t(($) => $.comms.unlinked)}
              signal={t(($) => $.comms.solSignal, { db, strength: t(($) => $.comms.strength[signalStrength(db)]) })}
            />
            {!view.comms.linked ? <span className="sub">{t(($) => $.comms.linkNeeded)}</span> : !officer && <span className="sub">{t(($) => $.comms.officerOnly)}</span>}
          </section>

          <section className="research-item" aria-label={t(($) => $.comms.neronTitle)}>
            <div className="research-body">
              <strong>{t(($) => $.comms.neronVersion, { version: screen.neron.version })}</strong>
              <ProgressWork label={t(($) => $.comms.neronTitle)} percent={screen.neron.progress} complete={100}>
                {neron && (
                  <ProgressButton big view={view} option={neron} onAction={onAction} text={t(($) => $.comms.neronUpgrade)} target={screen.neron} hint={gainHint(t, screen.neron.gain, neron.chance)} />
                )}
              </ProgressWork>
              <span className="sub">{t(($) => $.comms.neronNote)}</span>
            </div>
          </section>
        </div>
      </Tabs.Panel>
      <Tabs.Panel value="xyloph">
        <div className="research-list">
          <section className="research-item" aria-label={t(($) => $.comms.xylophTitle)}>
            <div className="research-body">
              {xyloph ? (
                <ActionButton className="big xyloph-contact" view={view} option={xyloph} onAction={onAction}>
                  <ActionLabel text={t(($) => $.actions.contactXyloph)} cost={xyloph.cost} chance={xyloph.chance} />
                </ActionButton>
              ) : (
                <UnavailableButton
                  className="xyloph-contact"
                  reason={screen.xylophLeft === 0 ? t(($) => $.comms.xylophAllFound, { count: XYLOPH_IDS.length }) : !view.comms.linked ? t(($) => $.comms.xylophLinkNeeded) : !officer ? t(($) => $.comms.officerOnly) : t(($) => $.comms.xylophUnavailable)}
                  ap={view.config.xylophAp}
                >
                  {t(($) => $.actions.contactXyloph)}
                </UnavailableButton>
              )}
              <Tooltip.Provider delay={300}>
                <ul className="xyloph-grid" aria-label={t(($) => $.comms.xylophTitle)}>
                  {XYLOPH_IDS.map((id) => {
                    const found = screen.xylophFound.includes(id);
                    const text = found ? t(($) => $.comms.xyloph[id]) : t(($) => $.comms.xylophUndeciphered);
                    return (
                      <li key={id}>
                        <Tooltip.Root>
                          <Tooltip.Trigger className="xyloph-cell" aria-label={text} render={<button type="button" />}>
                            <img src={found ? XYLOPH_DONE : XYLOPH_TODO} alt="" />
                          </Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Positioner sideOffset={6}>
                              <Tooltip.Popup className="tooltip">{text}</Tooltip.Popup>
                            </Tooltip.Positioner>
                          </Tooltip.Portal>
                        </Tooltip.Root>
                      </li>
                    );
                  })}
                </ul>
              </Tooltip.Provider>
            </div>
          </section>
        </div>
      </Tabs.Panel>
      <Tabs.Panel value="signals" className="signals-panel">
        <section className="signals-section" aria-label={t(($) => $.signals.title)}>
          <Signals signals={screen.signals} nextRebel={screen.nextRebel} terminalId={terminal.id} view={view} onAction={onAction} onShareTrade={onShareTrade} initialOpen={initialSignal} />
        </section>
      </Tabs.Panel>
      <Tabs.Panel value="minigames">
        <CommsMinigames minigame={screen.minigame} onSchedule={onScheduleMinigame} onCancel={onCancelMinigame} />
      </Tabs.Panel>
    </Tabs.Root>
  );
}

/** How many Xyloph entries are left to find, in amber (owner, 2026-12-29), or a blue tick once all are found. */
function XylophBadge({ left }: { left: number }) {
  const { t } = useTranslation();
  if (left === 0) return <TabBadge tone="info" text="✓" label={t(($) => $.comms.xylophNoneLeft)} />;
  return <TabBadge tone="warning" text={left} label={t(($) => $.comms.xylophLeft, { count: left })} />;
}

/** The Comms tracker's sections, in order. */
const REBEL_SECTIONS = ["complete", "transmitting", "pending", "lost"] as const;

/**
 * The Com center's rebel bases as the Comms tracker (#674), in the Signals tab's rows: every base under its status
 * (`view.comms.rebels`, all the view has away from the terminal), one labelled section per status, empty ones left out.
 * Read-only; what the base gives is under its name.
 */
export function RebelBasesScreen({ rebels }: { rebels: RebelStatuses }) {
  const { t } = useTranslation();
  return (
    <section className="signal-groups rebel-bases" aria-label={t(($) => $.itrackie.rebelTracker)}>
      {REBEL_SECTIONS.map((status) => {
        const bases = REBEL_BASES.filter((id) => (rebels[id] ?? "pending") === status);
        if (bases.length === 0) return null;
        const heading = t(($) => $.comms.rebelStatus[status]);
        return (
          <section key={status} className="signal-group" aria-label={heading}>
            <h3 className="signal-group-heading">{heading}</h3>
            <ul className="signal-list">
              {bases.map((id) => (
                <RebelBaseRow key={id} base={id} status={status} />
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}

function RebelBaseRow({ base, status }: { base: RebelBaseId; status: (typeof REBEL_SECTIONS)[number] }) {
  const { t } = useTranslation();
  const label = useNames().rebelBase(base);
  const desc = t(($) => $.comms.rebels[base].effect, { defaultValue: "" }) || undefined;
  return (
    <li className="list-row signal-entry" data-status={status}>
      <img className="signal-icon" src={REBEL_BASE_ICONS[base]} alt="" />
      <span className="signal-entry-main">
        <strong className="signal-entry-name">{label}</strong>
        {desc && (
          <span className="sub signal-entry-caption">
            <RichText text={desc} />
          </span>
        )}
      </span>
    </li>
  );
}
