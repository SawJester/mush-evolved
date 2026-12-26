// The BIOS terminal's window: NERON's switches, CPU priority, crew lock and foodstuff destruction on the Settings tab, and a switch per
// finished ongoing project on the Projects tab (#539). The settings (`view.bios`) are read-only for anyone at the
// terminal; the buttons come from view.actions, which offer them only to the NERON Admin.

import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import {
  BIOS_OPTIONS,
  CPU_PRIORITIES,
  CREW_LOCKS,
  FOOD_DESTRUCTIONS,
  toggleableProjects,
  type Action,
  type ActionOption,
  type EquipmentView,
  type PlayerView,
} from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { ActionButton } from "./ActionButton.tsx";
import { terminalLogin } from "./terminalUsername.ts";
import "./settings.css";
import { TerminalTabList } from "./TerminalTabList.tsx";

interface Props {
  terminal: EquipmentView;
  view: PlayerView;
  onAction: (action: Action) => void;
}

/** A BIOS setting's title: hovering, focusing, or tapping opens its description in a tooltip card. */
function SettingTitle({ name, desc }: { name: string; desc: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger openOnHover delay={200} nativeButton={false} render={<strong />} className="has-tip">
        {name}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card">
            <strong>{name}</strong>
            <p>{desc}</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** A switch row: the setting's name (with its description card) and an on/off switch, live only when offered. */
function BiosSwitchRow({
  name,
  desc,
  on,
  offer,
  view,
  onAction,
}: {
  name: string;
  desc: string;
  on: boolean;
  offer: ActionOption | undefined;
  view: PlayerView;
  onAction: (action: Action) => void;
}) {
  return (
    <section className="research-item bios-toggle-row" aria-label={name}>
      <SettingTitle name={name} desc={desc} />
      {offer ? (
        <ActionButton view={view} option={offer} onAction={onAction} className="bios-switch" singlePress switchProps={{ checked: on, label: name }} />
      ) : (
        <button type="button" role="switch" aria-checked={on} aria-label={name} className="bios-switch" disabled />
      )}
    </section>
  );
}

/** A radio group for a multi-choice BIOS setting (CPU priority, crew lock, foodstuff destruction). */
function BiosRadioGroup({
  name,
  desc,
  choices,
  view,
  onAction,
}: {
  name: string;
  desc: string;
  choices: { value: string; label: string; selected: boolean; offer: ActionOption | undefined }[];
  view: PlayerView;
  onAction: (action: Action) => void;
}) {
  return (
    <section className="research-item" aria-label={name}>
      <div className="research-body">
        <SettingTitle name={name} desc={desc} />
      </div>
      <div className="bios-choices" role="radiogroup" aria-label={name}>
        {choices.map(({ value, label, selected, offer }) =>
          selected ? (
            <button key={value} type="button" role="radio" aria-checked="true" className="bios-radio">
              {label}
            </button>
          ) : offer ? (
            <ActionButton
              key={value}
              view={view}
              option={offer}
              onAction={onAction}
              className="bios-radio"
              singlePress
              radioProps={{ checked: false }}
            >
              {label}
            </ActionButton>
          ) : (
            <button key={value} type="button" role="radio" aria-checked="false" className="bios-radio" disabled>
              {label}
            </button>
          ),
        )}
      </div>
    </section>
  );
}

type BiosTab = "settings" | "projects";

export function BiosTerminal({ terminal, view, onAction }: Props) {
  const { t } = useTranslation();
  const names = useNames();
  const [tab, setTab] = useState<BiosTab>("settings");
  const settings = view.bios;
  if (!settings) return null;
  const find = (match: (a: Extract<Action, { type: "set_bios" }>) => boolean) =>
    view.actions.find(({ action: a }) => a.type === "set_bios" && a.equipment === terminal.id && match(a));
  const options = BIOS_OPTIONS.map((option) => ({ option, on: settings[option], offer: find((a) => a.option === option) }));
  const cpuChoices = CPU_PRIORITIES.filter((value) => value !== "none").map((value) => ({
    value,
    label: t(($) => $.bios.cpu_priority.values[value]),
    selected: settings.cpu_priority === value,
    offer: find((a) => a.option === "cpu_priority" && a.value === value),
  }));
  const lockChoices = CREW_LOCKS.map((value) => ({
    value,
    label: t(($) => $.bios.crew_lock.values[value]),
    selected: settings.crew_lock === value,
    offer: find((a) => a.option === "crew_lock" && a.value === value),
  }));
  const foodChoices = FOOD_DESTRUCTIONS.map((value) => ({
    value,
    label: t(($) => $.bios.food_destruction.values[value]),
    selected: settings.food_destruction === value,
    offer: find((a) => a.option === "food_destruction" && a.value === value),
  }));
  const projects = toggleableProjects(view).map((project) => ({
    project,
    on: !settings.disabledProjects.includes(project),
    offer: find((a) => a.option === "project" && a.project === project),
  }));
  const adminNote = terminalLogin(terminal.type, view, terminal.id).access === "limited" && <p>{t(($) => $.bios.adminOnly)}</p>;
  const frozenNote = view.biosFrozen > 0 && <p>{t(($) => $.bios.frozen, { count: view.biosFrozen })}</p>;
  return (
    <Tabs.Root className="settings-tabs" value={tab} onValueChange={(value) => setTab(value as BiosTab)}>
      <TerminalTabList className="progress-tab-list" aria-label={t(($) => $.bios.label)}>
        <Tabs.Tab className="settings-tab" value="settings">{t(($) => $.bios.tabSettings)}</Tabs.Tab>
        <Tabs.Tab className="settings-tab" value="projects">{t(($) => $.bios.tabProjects)}</Tabs.Tab>
      </TerminalTabList>
      <Tabs.Panel value="settings">
        <div className="research-list" role="group" aria-label={t(($) => $.bios.label)}>
          {adminNote}
          {frozenNote}
          <BiosRadioGroup name={t(($) => $.bios.cpu_priority.name)} desc={t(($) => $.bios.cpu_priority.desc)} choices={cpuChoices} view={view} onAction={onAction} />
          <BiosRadioGroup name={t(($) => $.bios.crew_lock.name)} desc={t(($) => $.bios.crew_lock.desc)} choices={lockChoices} view={view} onAction={onAction} />
          <BiosRadioGroup name={t(($) => $.bios.food_destruction.name)} desc={t(($) => $.bios.food_destruction.desc)} choices={foodChoices} view={view} onAction={onAction} />
          {options.map(({ option, on, offer }) => (
            <BiosSwitchRow
              key={option}
              name={t(($) => $.bios[option].name)}
              desc={t(($) => $.bios[option].desc)}
              on={on}
              offer={offer}
              view={view}
              onAction={onAction}
            />
          ))}
        </div>
      </Tabs.Panel>
      <Tabs.Panel value="projects">
        <div className="research-list" role="group" aria-label={t(($) => $.bios.tabProjects)}>
          {adminNote}
          {frozenNote}
          <p className="sub">{t(($) => $.bios.projectsHint)}</p>
          {projects.length === 0 && <p>{t(($) => $.bios.projectsEmpty)}</p>}
          {projects.map(({ project, on, offer }) => (
            <BiosSwitchRow
              key={project}
              name={names.project(project)}
              desc={t(($) => $.projects.desc[project], { defaultValue: "" })}
              on={on}
              offer={offer}
              view={view}
              onAction={onAction}
            />
          ))}
        </div>
      </Tabs.Panel>
    </Tabs.Root>
  );
}
