// The window opened by accessing a terminal. Blank for now except the research lab, which lists the researches, NERON's
// core, which lists the NERON projects in the same list, the Astro terminal, which lists your planets, PILGRED, which
// shows its repair, the Command terminal, which shows the heading and lets the Commander steer (ShipNavigation.tsx) and go home once PILGRED works, the Com
// center (CommsCenter.tsx), and NERON's BIOS (BiosTerminal.tsx).
// A turret opens no window: it takes over the room view (TurretCockpit.tsx).
// Open/closed is UI state held by GameView; the server only validates the access action.

import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { SubmitError } from "./SubmitError.tsx";
import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import React, { memo, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { RichText } from "../emotes/Emote.tsx";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import {
  DEFAULT_CONFIG,
  hasSkill,
  MAX_SHARED_PILGRED_TEXT_LENGTH,
  PILGRED_COMPLETE,
  PILGRED_SKILLS,
  PROJECT_COMPLETE,
  PROJECT_IDS,
  PROJECTS,
  projectSkills,
  projectStatus,
  RESEARCH_COMPLETE,
  ANY_CONSUMABLE,
  RESEARCH_IDS,
  RESEARCH_REQUIRES,
  SUPER_CALC_EQUIPMENT,
  type ResearchNeed,
  researchNeedOrder,
  researchStatus,
  type ResearchId,
  type Action,
  type ActionOption,
  type EquipmentView,
  type MinigameType,
  type PlanetTag,
  type PlayerView,
  type RelayTargetView,
  type SharedPlantRow,
  type SkillId,
  type Target,
} from "@mush2/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { CHECK_ICON, COLLAPSE_ICON, EXPAND_ICON, itemIcon, PILGRED_CARD, PROJECT_CARDS, RESEARCH_CARDS, skillIcon, UNCHECK_ICON } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { useMobile } from "../useMobile.ts";
import { ActionLabel } from "./ActionLabel.tsx";
import { useDialogBack } from "./backButton.ts";
import { DoublePressButton } from "./DoublePress.tsx";
import { ActionButton } from "./ActionButton.tsx";
import { ConsumeEffects } from "./ConsumeEffects.tsx";
import { InventoryPanel } from "./InventoryPanel.tsx";
import { InventoryToggle } from "./InventoryOverlay.tsx";
import { measureBand } from "./RoomOverlay.tsx";
import { gainHint, hasContributions, openSessionShare, RelayDetails, RelayLines } from "./RelayDetails.tsx";
import { useSharedBy } from "./trackers.ts";
import { BiosTerminal } from "./BiosTerminal.tsx";
import { CommsCenter } from "./CommsCenter.tsx";
import { TerminalCollapsible } from "./TerminalCollapsible.tsx";
import { TerminalFrame } from "./TerminalFrame.tsx";
import { useLazyPopup } from "./lazyPopup.ts";
import { terminalLogin } from "./terminalUsername.ts";
import { TipCard } from "./TipCard.tsx";
import { PlanetList } from "./PlanetList.tsx";
import { ProgressButton, ProgressWork, TallProgressBar } from "./ProgressWork.tsx";
import { SkillIcon } from "./SkillIcon.tsx";
import { SkillPopover } from "./SkillPopover.tsx";
import { PlantTerminal } from "./PlantTerminal.tsx";
import { CommandTerminal } from "./CommandTerminal.tsx";
import "./settings.css";
import "./terminal.css";
import "./projectTiles.css";
import { TerminalTabList } from "./TerminalTabList.tsx";
import { sameTarget } from "./targets.ts";
import { sameViewExceptSpots } from "./viewCompare.ts";

interface Props {
  terminal: EquipmentView | null;
  view: PlayerView;
  onAction: (action: Action) => void;
  onClose: () => void;
  /** The inventory opened from the terminal: what is selected, and selecting a tile (as in the room view's). */
  selected?: Target;
  onSelect?: (target: Target | null) => void;
  /** Shares a planet in the Astrophysics feature, from the Astro terminal. */
  onSharePlanet?: (planet: string, sectors: (PlanetTag | null)[], text: string) => Submitted;
  /** Shares the greenhouse plant status in the Botany feature, from the Hydroponics center. */
  onSharePlants?: (plants: SharedPlantRow[], text: string) => Submitted;
  /** Shares PILGRED's repair progress in the PILGRED feature, from the PILGRED terminal. */
  onSharePilgred?: (percent: number, text: string) => Submitted;
  /** Posts the offered NERON projects' progress to the NERON feature, from NERON's core. */
  onShareProjects?: () => void;
  /** Posts a contacted merchant's deals to the Comms feature, from the Com center. */
  onShareTrade?: (signal: string) => void;
  /** Schedules a Comms Officer minigame for tomorrow, from the Com center (#742). */
  onScheduleMinigame?: (minigame: MinigameType, word?: string) => Submitted;
  /** Cancels the currently scheduled minigame, from the Com center (#742). */
  onCancelMinigame?: () => Submitted;
}

export const TerminalDialog = memo(function TerminalDialog({ terminal, view, onAction, onClose, selected, onSelect, onSharePlanet, onSharePlants, onSharePilgred, onShareProjects, onShareTrade, onScheduleMinigame, onCancelMinigame }: Props) {
  const { t } = useTranslation();
  const names = useNames();
  const mobile = useMobile();
  const titleId = useId();
  const inventoryId = useId();
  // The inventory stays usable from a terminal (owner, 2026-11-25): its sack is on the title row on a phone, and over
  // the backdrop where the room view has it on desktop; it opens over the terminal's body. Shut for each terminal.
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [openFor, setOpenFor] = useState(terminal?.id);
  if (openFor !== terminal?.id) {
    setOpenFor(terminal?.id);
    setInventoryOpen(false);
  }
  const sackRef = useRef<HTMLButtonElement>(null);
  const closeInventory = () => {
    setInventoryOpen(false);
    sackRef.current?.focus({ preventScroll: true });
  };
  // The phone's back button, as Escape: the inventory first, then the terminal (its inner screens add their own step).
  useDialogBack(terminal ? onClose : null);
  useDialogBack(terminal && inventoryOpen ? closeInventory : null);
  const inventoryRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (inventoryOpen) inventoryRef.current?.focus({ preventScroll: true });
  }, [inventoryOpen]);
  const sackSpot = useRoomSackSpot(terminal !== null && !mobile && view.you.alive);
  const canInventory = view.you.alive && selected !== undefined && onSelect !== undefined;
  // Where the room view's inventory would open, so this one opens the same size in the same place (owner, 2026-11-27);
  // over the terminal's body only when the room view isn't on screen (a phone's other tabs).
  const inventorySpot = useRoomInventorySpot(terminal !== null && canInventory && inventoryOpen);
  // A press on the terminal outside the inventory (and its sack) shuts the inventory and leaves the terminal open.
  useEffect(() => {
    if (!inventoryOpen) return;
    const onPress = (e: PointerEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      if (!target || inventoryRef.current?.contains(target) || sackRef.current?.contains(target)) return;
      if (target instanceof Element ? target.closest(".terminal-popup") : target.parentElement?.closest(".terminal-popup")) setInventoryOpen(false);
    };
    document.addEventListener("pointerdown", onPress);
    return () => document.removeEventListener("pointerdown", onPress);
  }, [inventoryOpen]);
  const inventory = canInventory && inventoryOpen && (
    <section
      ref={inventoryRef}
      id={inventoryId}
      tabIndex={-1}
      className={inventorySpot ? "panel inventory-popup terminal-inventory" : "panel inventory-popup"}
      style={inventorySpot}
      aria-label={t(($) => $.inventory.button)}
    >
      <InventoryPanel view={view} selected={selected} onAction={onAction} onSelect={onSelect} />
    </section>
  );
  const sack = canInventory && (
    <InventoryToggle
      ref={sackRef}
      view={view}
      open={inventoryOpen}
      glow={!inventoryOpen && selected.kind === "item"}
      controls={inventoryOpen ? inventoryId : undefined}
      onClick={() => setInventoryOpen((o) => !o)}
    />
  );
  return (
    <Dialog.Root
      open={terminal !== null}
      onOpenChange={(open, details) => {
        if (open) return;
        // Escape shuts the inventory first, then the terminal.
        if (inventoryOpen && details.reason === "escape-key") {
          closeInventory();
          return;
        }
        onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="modal-backdrop" />
        <Dialog.Popup className="modal-popup terminal-popup kit-panel" aria-labelledby={titleId}>
          {terminal && (
            <TerminalFrame
              key={terminal.id}
              name={names.equipment(terminal.type)}
              type={terminal.type}
              login={terminalLogin(terminal.type, view, terminal.id)}
              onClose={onClose}
              titleId={titleId}
              actions={mobile ? sack : undefined}
              overlay={inventory && !inventorySpot ? inventory : undefined}
            >
              <TerminalBody terminal={terminal} view={view} onAction={onAction} onSharePlanet={onSharePlanet} onSharePlants={onSharePlants} onSharePilgred={onSharePilgred} onShareProjects={onShareProjects} onShareTrade={onShareTrade} onScheduleMinigame={onScheduleMinigame} onCancelMinigame={onCancelMinigame} />
            </TerminalFrame>
          )}
          {/* The room's tip card is behind the backdrop, so GameView leaves it out while this one shows. */}
          {terminal && view.you.alive && <TipCard view={view} terminal={terminal.type} />}
          {inventorySpot && inventory}
          {!mobile && sack && sackSpot && (
            <div className="terminal-sack" style={sackSpot}>
              {sack}
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}, (a, b) => {
  if (a.terminal === null && b.terminal === null) return true;
  return (
    a.terminal === b.terminal &&
    a.onAction === b.onAction &&
    a.onClose === b.onClose &&
    a.onSelect === b.onSelect &&
    a.onSharePlanet === b.onSharePlanet &&
    a.onSharePlants === b.onSharePlants &&
    a.onSharePilgred === b.onSharePilgred &&
    a.onShareProjects === b.onShareProjects &&
    a.onShareTrade === b.onShareTrade &&
    a.onScheduleMinigame === b.onScheduleMinigame &&
    a.onCancelMinigame === b.onCancelMinigame &&
    (a.selected === b.selected || (a.selected !== undefined && b.selected !== undefined && sameTarget(a.selected, b.selected))) &&
    sameViewExceptSpots(a.view, b.view)
  );
});

/**
 * Desktop: where the room view's sack is on screen, so the terminal can draw its own over the backdrop at the same spot.
 * The page doesn't scroll under a modal, so it moves only when the window resizes.
 */
function useRoomSackSpot(active: boolean): CSSProperties | undefined {
  const [spot, setSpot] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    if (!active) return;
    const measure = () => {
      const sack = document.querySelector(".room-view .inventory-toggle");
      const box = sack && sack.getClientRects().length > 0 ? sack.getBoundingClientRect() : null;
      setSpot((old) => (box ? (old?.left === box.left && old.top === box.top ? old : { left: box.left, top: box.top }) : undefined));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [active]);
  return active ? spot : undefined;
}

/**
 * Where the room view's inventory panel would be on screen (measureBand), as a fixed position, or undefined when the
 * room view isn't shown. The page doesn't scroll under a modal, so it moves only when the window resizes.
 */
function useRoomInventorySpot(active: boolean): CSSProperties | undefined {
  const [spot, setSpot] = useState<{ top: number; bottom: number; left: number; right: number }>();
  useLayoutEffect(() => {
    if (!active) return;
    const measure = () => {
      const room = document.querySelector(".room-view");
      const band = room && measureBand(room);
      if (!room || !band) return setSpot(undefined);
      const box = room.getBoundingClientRect();
      const page = document.documentElement;
      const next = { top: box.top + band.top, bottom: page.clientHeight - box.bottom + band.bottom, left: box.left, right: page.clientWidth - box.right };
      setSpot((old) => (old && old.top === next.top && old.bottom === next.bottom && old.left === next.left && old.right === next.right ? old : next));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [active]);
  if (!active || !spot) return undefined;
  // The room view's own 0.5rem side margins (inventory.css), kept in rem so they follow the UI scale.
  return { top: spot.top, bottom: spot.bottom, left: `calc(${spot.left}px + 0.5rem)`, right: `calc(${spot.right}px + 0.5rem)` };
}

type ListProps = Omit<Props, "onClose"> & { terminal: EquipmentView };
/** A list that is also a tracker (#674): with no terminal it is read-only, offering nothing (no tabs, buttons or checklists). */
type ScreenProps = Omit<ListProps, "terminal"> & { terminal: EquipmentView | null };

const noAction = () => {};

/** The research lab's list as the Research tracker (#674): read-only, in sections, progress only where the view has it. */
export function ResearchScreen({ view }: { view: PlayerView }) {
  if (view.finalTrackers) return <FinalResearchScreen research={view.finalTrackers.research} marks={view.config.researchAssayMarks} />;
  return <ResearchList terminal={null} view={view} onAction={noAction} />;
}

/** NERON's core's list as the NERON projects tracker (#674): every implemented project, read-only, in sections. */
export function ProjectScreen({ view }: { view: PlayerView }) {
  if (view.finalTrackers) return <FinalProjectScreen projects={view.finalTrackers.projects} discarded={view.finalTrackers.discardedProjects} />;
  return <ProjectList terminal={null} view={view} onAction={noAction} />;
}

/** What a terminal shows inside its frame, by type (blank for the rest). Exported for the design kit. */
export function TerminalBody({ terminal, view, onAction, onSharePlanet, onSharePlants, onSharePilgred, onShareProjects, onShareTrade, onScheduleMinigame, onCancelMinigame }: ListProps) {
  return (
    <>
      {terminal.type === "RESEARCH_LAB" && <ResearchList terminal={terminal} view={view} onAction={onAction} />}
      {terminal.type === "NERON_CORE" && <ProjectList terminal={terminal} view={view} onAction={onAction} onShareProjects={onShareProjects} />}
      {terminal.type === "ASTRO_MODULE" && <PlanetList terminal={terminal} view={view} onAction={onAction} onShare={onSharePlanet} />}
      {terminal.type === "PLANT_CONTROLLER" && <PlantTerminal terminal={terminal} view={view} onShare={onSharePlants} />}
      {terminal.type === "DRUG_DISP" && <DrugDispenser terminal={terminal} view={view} onAction={onAction} />}
      {terminal.type === "PILGRED" && <PilgredRepair terminal={terminal} view={view} onAction={onAction} onSharePilgred={onSharePilgred} />}
      {terminal.type === "COM_CENTER" && <CommsCenter terminal={terminal} view={view} onAction={onAction} onShareTrade={onShareTrade} onScheduleMinigame={onScheduleMinigame} onCancelMinigame={onCancelMinigame} />}
      {terminal.type === "NERON_BIOS_TERM" && <BiosTerminal terminal={terminal} view={view} onAction={onAction} />}
      {terminal.type === SUPER_CALC_EQUIPMENT && <SuperCalc terminal={terminal} view={view} onAction={onAction} />}
      {terminal.type === "PILOT_MODULE" && <CommandTerminal key={terminal.id} terminal={terminal} view={view} onAction={onAction} />}
    </>
  );
}

/**
 * The Super Calculator (#478): Compute Eden's coordinates, one big button while the view offers it (disabled, with why,
 * while fragments are short or you are dirty), then a line saying they are computed.
 */
function SuperCalc({ terminal, view, onAction }: ListProps) {
  const { t } = useTranslation();
  const option = view.actions.find(({ action: a }) => a.type === "compute_eden" && a.equipment === terminal.id);
  if (view.edenComputed) return <p>{t(($) => $.superCalc.computed)}</p>;
  if (!option) return null;
  return (
    <ActionButton className="big" view={view} option={option} onAction={onAction}>
      <ActionLabel text={t(($) => $.actions.computeEden)} cost={option.cost} chance={option.chance} />
    </ActionButton>
  );
}

/**
 * The research lab: under the tab line, a collapsed beginner's primer on research (owner, 2026-11-25), then, for a Mush offered a spoil, one toggle
 * that turns every Progress button into that research's spoil, showing 0% (client-only; it starts off each time the
 * terminal opens).
 */
function ResearchList({ terminal, view, onAction }: ScreenProps) {
  const { t } = useTranslation();
  const names = useNames();
  const [spoiling, setSpoiling] = useState(false);
  const spoilFor = (id: string) => view.actions.find(({ action: a }) => a.type === "spoil_research" && a.equipment === terminal?.id && a.research === id);
  const canSpoil = !!terminal && view.actions.some(({ action: a }) => a.type === "spoil_research" && a.equipment === terminal.id);
  const spoilOn = spoiling && canSpoil;
  return (
    <ProgressList
      {...researchStatics(t, names, view.config.researchAssayMarks)}
      // Only the lab knows what has been started; elsewhere the rest are just not complete. A pending sample is a start.
      trackerSection={terminal ? undefined : (id, percent) => {
        const target = view.relay.research[id];
        if (!target) return "unfinished";
        return percent > 0 || (target.pending ?? 0) > 0 ? "started" : "notStarted";
      }}
      intro={
        <>
          <ResearchBasics />
          {canSpoil && (
            <div className="research-toolbar">
              <button type="button" className="research-spoil-toggle" aria-pressed={spoilOn} onClick={() => setSpoiling(!spoilOn)}>
                <img src={spoilOn ? CHECK_ICON : UNCHECK_ICON} alt="" />
                {t(($) => $.research.spoil)}
              </button>
            </div>
          )}
        </>
      }
      progress={view.research}
      relay={view.relay.research}
      needs={(id) => {
        const req = RESEARCH_REQUIRES[id as ResearchId];
        // Nothing to bring: one ticked line. An unimplemented one's needs aren't known.
        if (!req) return researchStatus(id) === "none" ? null : { items: [{ label: t(($) => $.research.needNothing), met: true }] };
        const met = view.researchNeeds?.[id] ?? [];
        const label = (need: ResearchNeed) =>
          need === "chun"
            ? t(($) => $.research.needChun)
            : need === "postSelection"
              ? t(($) => $.research.needPostSelection)
              : need === "deadMush"
                ? t(($) => $.research.needDeadMush)
                : need.item === ANY_CONSUMABLE
                  ? t(($) => $.research.anyConsumable)
                  : names.item(need.item);
        return { items: researchNeedOrder(req).map((need, i) => ({ label: label(need), met: met[i] ?? false })) };
      }}
      option={(id) => (terminal ? view.actions.find(({ action: a }) => a.type === "research" && a.equipment === terminal.id && a.research === id) : undefined)}
      work={(id, option) => {
        // With the toggle on, Progress sends a Mush's own spoil, a sample sure to fail its assay, so 0% (docs/plans/archive/research-sabotage.md).
        // Off, the odds the sample survives its assay.
        if (!spoilOn) return { option, chance: 1 - view.config.researchSpoilChance };
        const spoil = spoilFor(id);
        return spoil ? { option: spoil, chance: 0 } : null;
      }}
      more={(id) => {
        // Saboteur's Contaminate, beside Progress when the view offers it.
        const option = terminal && view.actions.find(({ action: a }) => a.type === "contaminate" && a.equipment === terminal.id && a.research === id);
        return option ? [{ option, label: t(($) => $.research.contaminate), hint: gainHint(t, undefined, option.chance) }] : [];
      }}
      view={view}
      onAction={onAction}
    />
  );
}

function ProjectList({ terminal, view, onAction, onShareProjects }: ScreenProps) {
  const { t } = useTranslation();
  const names = useNames();
  const discarded = new Set(view.discardedProjects);
  // The terminal lists what it knows of (done, offered, discarded); the tracker, away from it, every project, in
  // sections.
  // Away from the core, the tracker shows the latest share's percentages (#674) where the view has no live progress,
  // or the ship's real progress once the game has ended (FinalProjectScreen, #767).
  const sharedProgress = !terminal ? Object.fromEntries((view.sharedProjects?.cards ?? []).map((c) => [c.project, c.percent])) : {};
  // On offer, as far as the view knows: live at the core, otherwise the latest share's cards still in play.
  const onOffer = (id: string) => (id in view.relay.projects ? !view.relay.projects[id]!.cheat || (view.projects[id] ?? 0) > 0 : id in sharedProgress);
  // With no project known to be on offer (nothing shared, or that batch is over), one of the rest may well be under way.
  const offerKnown = PROJECT_IDS.some((id) => onOffer(id) && !discarded.has(id) && (view.projects[id] ?? 0) < PROJECT_COMPLETE);
  // The ship's open session, if any: its project is the only one that can be worked on, so the others on offer are hidden.
  const session = terminal ? Object.keys(view.relay.projects).find((id) => view.relay.projects[id]!.sessions?.some((s) => s.status === "open")) : undefined;
  const listed = (id: string) => id in view.relay.projects && (session === undefined || id === session);
  const sharedBy = useSharedBy(terminal ? null : view.sharedProjects, view);
  const ids = !terminal ? PROJECT_IDS : PROJECT_IDS.filter((id) => (view.projects[id] ?? 0) >= PROJECT_COMPLETE || listed(id) || discarded.has(id));
  // Shown whenever a project is on offer, at the end of the Active tab; disabled with the reason when you
  // can't share (no iTrackie).
  const share = terminal && onShareProjects && Object.keys(view.relay.projects).length > 0 && (
    <div className="project-share-actions">
      {view.canShareProjects ? (
        // Posts straight to NERON chat (no form), so a double press keeps a stray click from posting.
        <DoublePressButton className="big" onPress={onShareProjects}>{t(($) => $.projects.share)}</DoublePressButton>
      ) : (
        <Popover.Root>
          <Popover.Trigger openOnHover delay={200} className="action-disabled big" aria-disabled="true" render={<button type="button" />}>
            {t(($) => $.projects.share)}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6}>
              <Popover.Popup className="tooltip">{t(($) => $.errors.projects_share_forbidden)}</Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );
  return (
    <ProgressList
      {...projectStatics(t, names)}
      trackerSection={terminal ? undefined : (id) => (onOffer(id) ? "active" : offerKnown ? "notStarted" : "unfinished")}
      intro={sharedBy ? <p className="sub shared-by">{t(($) => $.trackers.projectsSharedBy, { by: sharedBy })}</p> : undefined}
      footer={share}
      ids={ids}
      progress={{ ...sharedProgress, ...view.projects }}
      relay={terminal ? view.relay.projects : {}} // The tracker shows no session details, even beside a core (#831).
      columns={session === undefined} // A session's one project is a row, like a research.
      cheat={(id) => id !== session && (view.relay.projects[id]?.cheat ?? false)}
      discarded={(id) => discarded.has(id)}
      needs={(id) => {
        const skills = PROJECTS.find((p) => p.id === id)?.skills ?? [];
        // Only the worker's own skills speed up their work (relay.ts), so yours are the ones checked.
        return skills.length ? { items: skills.map((skill) => ({ label: names.skill(skill), met: hasSkill(view.you, skill), skill })) } : null;
      }}
      option={(id) => (terminal ? view.actions.find(({ action: a }) => (a.type === "project" || a.type === "start_project_session") && a.equipment === terminal.id && a.project === id) : undefined)}
      view={view}
      onAction={onAction}
    />
  );
}

/** The research list's fixed props, shared by the lab, the tracker and the final tracker. */
function researchStatics(t: TFunction, names: ReturnType<typeof useNames>, marks: readonly number[]) {
  return {
    label: t(($) => $.research.title),
    ids: RESEARCH_IDS,
    complete: RESEARCH_COMPLETE,
    marks,
    cards: RESEARCH_CARDS,
    lightCards: true,
    name: names.research,
    desc: (id: string) => t(dynamicKey(`research.desc.${id}`), { defaultValue: "" }) || undefined,
    flavor: (id: string) => t(dynamicKey(`research.flavor.${id}`), { defaultValue: "" }) || undefined,
    unimplemented: (id: string) => researchStatus(id) === "none",
    sectionLabels: {
      started: t(($) => $.trackers.sections.research.started),
      done: t(($) => $.trackers.sections.research.done),
      notStarted: t(($) => $.trackers.sections.research.notStarted),
      unfinished: t(($) => $.trackers.sections.research.unfinished),
    },
  };
}

/** The project list's fixed props, shared by NERON's core, the tracker and the final tracker. */
function projectStatics(t: TFunction, names: ReturnType<typeof useNames>) {
  return {
    label: t(($) => $.projects.title),
    complete: PROJECT_COMPLETE,
    cards: PROJECT_CARDS,
    name: names.project,
    desc: (id: string) => t(dynamicKey(`projects.desc.${id}`), { defaultValue: "" }) || undefined,
    flavor: (id: string) => t(dynamicKey(`projects.flavor.${id}`), { defaultValue: "" }) || undefined,
    tipList: (id: string) => projectSkillsTip(t, names, id),
    unimplemented: (id: string) => projectStatus(id) === "none",
    unimplementedLabel: t(($) => $.projects.unimplemented),
    discardedLabel: t(($) => $.projects.discarded),
    sectionLabels: {
      active: t(($) => $.trackers.sections.projects.active),
      done: t(($) => $.trackers.sections.projects.done),
      notStarted: t(($) => $.trackers.sections.projects.notStarted),
      unfinished: t(($) => $.trackers.sections.projects.unfinished),
      discarded: t(($) => $.trackers.sections.projects.discarded),
    },
  };
}

/** The collapsed beginner's primer on research, at the top of the research list. */
function ResearchBasics() {
  const { t } = useTranslation();
  return (
    <TerminalCollapsible heading={t(($) => $.research.basics)}>
      <p>{t(($) => $.research.basicsWhat)}</p>
      <p>{t(($) => $.research.basicsWork)}</p>
      <p>{t(($) => $.research.basicsTeam)}</p>
      <p>{t(($) => $.research.basicsNeeds)}</p>
    </TerminalCollapsible>
  );
}

const noOption = () => undefined;

/** The Research tracker once the game has ended (#767): every research's real progress. Also the finished game page's (#792). */
export function FinalResearchScreen({ research, marks = DEFAULT_CONFIG.research.assayMarks }: { research: Record<string, number>; marks?: readonly number[] }) {
  const { t } = useTranslation();
  const names = useNames();
  return <ProgressList {...researchStatics(t, names, marks)} trackerSection={(_, percent) => (percent > 0 ? "started" : "notStarted")} intro={<ResearchBasics />} progress={research} relay={{}} option={noOption} view={null} onAction={noAction} />;
}

/** The NERON projects tracker once the game has ended (#767): the real progress of the projects it lists. Also the finished game page's (#792). */
export function FinalProjectScreen({ projects, discarded }: { projects: Record<string, number>; discarded: readonly string[] }) {
  const { t } = useTranslation();
  const names = useNames();
  return (
    <ProgressList
      {...projectStatics(t, names)}
      trackerSection={(id) => (id in projects ? "active" : "notStarted")}
      discarded={(id) => discarded.includes(id)}
      intro={<p className="sub shared-by">{t(($) => $.trackers.finalReport)}</p>}
      ids={PROJECT_IDS}
      progress={projects}
      relay={{}}
      option={noOption}
      view={null}
      onAction={noAction}
    />
  );
}

/**
 * PILGRED's repair, top to bottom: the progress bar (sent only to people at the terminal), when the view offers it the
 * repair as one big button (as Return to Sol), its card as a project tile's, relay tokens, and the share button.
 */
function PilgredRepair({ terminal, view, onAction, onSharePilgred }: ListProps) {
  const { t } = useTranslation();
  const [sharing, setSharing] = useState(false);
  const refocusShare = useRef(false);
  const percent = view.pilgred ?? 0;
  const option = view.actions.find(({ action: a }) => a.type === "repair_pilgred" && a.equipment === terminal.id);

  if (sharing && onSharePilgred) {
    return (
      <SharePilgredForm
        initialPercent={percent}
        onPost={onSharePilgred}
        onPosted={() => setSharing(false)}
        onBack={() => {
          refocusShare.current = true;
          setSharing(false);
        }}
      />
    );
  }

  const held = view.relay.pilgred?.banked !== undefined;
  const banked = view.relay.pilgred?.banked ?? 0;
  return (
    <div className="pilgred-repair" role="group" aria-label={t(($) => $.pilgred.label)}>
      <ProgressWork
        label={t(($) => $.pilgred.label)}
        percent={percent}
        complete={PILGRED_COMPLETE}
        stripes={banked}
        pending={banked > 0 ? t(($) => $.pilgred.withBanked, { percent, banked }) : undefined}
        marks={view.config.pilgredStageMarks}
      >
        {option && (
          <ProgressButton
            big
            view={view}
            option={option}
            onAction={onAction}
            text={t(($) => $.actions.repairPilgred)}
            target={view.relay.pilgred ?? undefined}
            hint={[t(($) => $.relay.help), view.relay.pilgred?.penalized && t(($) => $.relay.gainPenalized)].filter(Boolean).join(" ")}
          />
        )}
      </ProgressWork>
      {held && <p className="relay-line">{banked > 0 ? t(($) => $.pilgred.heldBanked, { percent, banked }) : t(($) => $.pilgred.held, { percent })}</p>}
      <PilgredCard you={view.you} />
      <div className="pilgred-relay">
        <RelayDetails target={view.relay.pilgred ?? undefined} view={view} />
      </div>
      {onSharePilgred && view.canSharePilgred && (
        <div className="pilgred-share-actions">
          <button
            type="button"
            ref={(el) => {
              if (el && refocusShare.current) {
                refocusShare.current = false;
                el.focus();
              }
            }}
            onClick={() => setSharing(true)}
          >
            {t(($) => $.pilgred.share)}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * The PILGRED terminal's repair screen as the PILGRED tracker (#674): the latest shared status (`view.sharedPilgred`),
 * which may be a lie, never the live progress; once ended (`view.finalTrackers`, #767), the real repair percent
 * instead. Read-only.
 */
export function SharedPilgredScreen({ view }: { view: PlayerView }) {
  return view.finalTrackers ? <FinalPilgredScreen percent={view.finalTrackers.pilgred} you={view.you} marks={view.config.pilgredStageMarks} /> : <LiveSharedPilgredScreen view={view} />;
}

/** The PILGRED tracker once the game has ended (#767): the real repair percent. Also the finished game page's (#792). */
export function FinalPilgredScreen({ percent, you, marks = DEFAULT_CONFIG.pilgred.stageMarks }: { percent: number; you?: PlayerView["you"]; marks?: readonly number[] }) {
  const { t } = useTranslation();
  return <PilgredScreenFrame byLine={t(($) => $.trackers.finalReport)} percent={percent} you={you} marks={marks} />;
}

function LiveSharedPilgredScreen({ view }: { view: PlayerView }) {
  const { t } = useTranslation();
  const shared = view.sharedPilgred;
  const byLine = useSharedBy(shared, view);
  if (!shared) return <p className="sub">{t(($) => $.trackers.nothingShared)}</p>;
  return <PilgredScreenFrame byLine={byLine} percent={shared.percent} note={shared.text} you={view.you} marks={view.config.pilgredStageMarks} />;
}

function PilgredScreenFrame({ byLine, percent, note, you, marks }: { byLine: string; percent: number; marks: readonly number[]; note?: string | undefined; you: PlayerView["you"] | undefined }) {
  const { t } = useTranslation();
  return (
    <div className="pilgred-repair" role="group" aria-label={t(($) => $.pilgred.label)}>
      <p className="sub shared-by">{byLine}</p>
      <ProgressWork label={t(($) => $.pilgred.label)} percent={percent} complete={PILGRED_COMPLETE} marks={marks} />
      <PilgredCard you={you} />
      {note && <p className="shared-note">{note}</p>}
    </div>
  );
}

/** Editable share form inside the PILGRED terminal window (mirrors SharePlantsForm). */
function SharePilgredForm({
  initialPercent,
  onPost,
  onPosted,
  onBack,
}: {
  initialPercent: number;
  /** Stays, with what was entered, until the server acks the share (#589); `onPosted` then. */
  onPost: (percent: number, text: string) => Submitted;
  onPosted: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const posting = useSubmitState();
  const headingId = useId();
  const [percent, setPercent] = useState(initialPercent);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  useDialogBack(onBack);

  return (
    <form
      className="share-planet-form share-pilgred-form"
      aria-labelledby={headingId}
      onSubmit={(e) => {
        e.preventDefault();
        if (!posting.pending) posting.run(onPost(percent, text), onPosted);
      }}
    >
      <h3 id={headingId}>{t(($) => $.pilgred.shareTitle)}</h3>
      <p className="sub">{t(($) => $.pilgred.shareHint)}</p>
      <label className="share-pilgred-percent">
        <span>{t(($) => $.pilgred.percentLabel)}</span>
        <input
          ref={inputRef}
          type="number"
          min={0}
          max={PILGRED_COMPLETE}
          value={percent}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            const clamped = Number.isFinite(parsed) ? Math.max(0, Math.min(PILGRED_COMPLETE, parsed)) : 0;
            setPercent(clamped);
          }}
        />
      </label>
      <TallProgressBar label={t(($) => $.pilgred.label)} percent={percent} complete={PILGRED_COMPLETE} />
      <p className="sub share-planet-disclaimer">{t(($) => $.pilgred.shareDisclaimer)}</p>
      <label className="share-planet-text">
        <span>{t(($) => $.pilgred.noteLabel)}</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_SHARED_PILGRED_TEXT_LENGTH}
          rows={3}
          placeholder={t(($) => $.pilgred.notePlaceholder)}
        />
      </label>
      <span className="sub share-planet-count" aria-hidden="true">
        {text.length}/{MAX_SHARED_PILGRED_TEXT_LENGTH}
      </span>
      <SubmitError failure={posting.failure} />
      <div className="share-planet-buttons">
        <button type="button" onClick={onBack}>
          {t(($) => $.astro.back)}
        </button>
        <button type="submit" disabled={posting.pending}>
          {t(($) => $.pilgred.sharePost)}
        </button>
      </div>
    </form>
  );
}

/** The Drug Dispenser: the drugs the view offers you (the first N of its list; the server picks them), as a list like the projects, each with its icon and what consuming it does (or why you can't tell). */
function DrugDispenser({ terminal, view, onAction }: ListProps) {
  const { t } = useTranslation();
  const names = useNames();
  const options = view.actions.flatMap((option) => (option.action.type === "dispense_drug" && option.action.equipment === terminal.id ? [{ drug: option.action.drug, option }] : []));
  return (
    <div className="drug-dispenser" role="group" aria-label={t(($) => $.drugDispenser.label)}>
      {options.length === 0 ? (
        <p>{t(($) => $.drugDispenser.none)}</p>
      ) : (
        <ul className="drug-list" aria-label={t(($) => $.drugDispenser.label)}>
          {options.map(({ drug, option }) => {
            const icon = itemIcon(drug);
            return (
              <li key={drug} className="drug-row">
                {icon && <img className="drug-icon" src={icon} alt="" />}
                <div className="drug-details">
                  <strong>{names.item(drug)}</strong>
                  <ConsumeEffects type={drug} view={view} />
                </div>
                <ActionButton view={view} option={option} onAction={onAction}>
                  <ActionLabel text={t(($) => $.drugDispenser.take, { item: names.item(drug) })} cost={option.cost} chance={option.chance} />
                </ActionButton>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A project tooltip's list of the skills that speed up work on it (none for an unknown id). */
export function projectSkillsTip(t: TFunction, names: ReturnType<typeof useNames>, project: string): TipList | undefined {
  return skillsTip(t, names, projectSkills(project));
}

function skillsTip(t: TFunction, names: ReturnType<typeof useNames>, skills: readonly SkillId[]): TipList | undefined {
  return skills.length ? { label: t(($) => $.projects.tipSkills), items: skills.map((skill) => ({ label: names.skill(skill), icon: skillIcon(skill) })) } : undefined;
}

/** A titled list at the bottom of an entry's tooltip (EntryTip), each item with its icon if it has one. */
export interface TipList {
  label: string;
  items: readonly { label: string; icon?: string }[];
}

interface Checklist {
  /** With `skill` (a project's skills), the entry is just the skill's icon, lit up when met, its name and description in the skill popover. */
  items: { label: string; met: boolean; skill?: string }[];
}

/**
 * The Research and NERON trackers' sections, in order (owner, 2026-12-26). `active` is on offer, whatever its percent
 * (projects only); `started` has progress (research only); `unfinished` is for entries the viewer can't tell are started.
 */
const TRACKER_SECTIONS = ["active", "started", "done", "notStarted", "unfinished", "discarded"] as const;
type TrackerSection = (typeof TRACKER_SECTIONS)[number];

interface ProgressListProps {
  label: string;
  /** Shown at the top of every tab's panel, scrolling with the list (research: basics and the spoil toggle). */
  intro?: React.ReactNode;
  /** Shown at the end of the Active tab's panel, scrolling with the list (NERON projects: Share status). */
  footer?: React.ReactNode;
  ids: readonly string[];
  progress: Record<string, number>;
  /** Each target's relay pool, from the view (only in its room). */
  relay: Record<string, RelayTargetView>;
  complete: number;
  /** Where the bar splits into segments (research: its assay marks, evenly spaced or not). */
  marks?: readonly number[];
  cards: Record<string, string>;
  /** The cards are light cyan with dark text, as the original's research cards are, instead of the projects' blue. */
  lightCards?: boolean;
  name: (id: string) => string;
  /** What the entry does, if it has a description: beside a row's card, and in the tooltip of its name and card. */
  desc?: (id: string) => string | undefined;
  /** Flavor text shown under the description, if the entry has some (research: the original game's blurb). */
  flavor?: (id: string) => string | undefined;
  /** A list at the bottom of the entry's tooltip (projects: the skills that speed it up). */
  tipList?: (id: string) => TipList | undefined;
  /** Entries the rules don't implement, moved out of the other tabs into a last Unimplemented tab, shown only on desktop. */
  unimplemented?: (id: string) => boolean;
  /** That tab's name, when the research one doesn't fit (French and Spanish agree it with the noun). */
  unimplementedLabel?: string;
  /** Entries that will never be available again (projects the view lists as discarded), in a Discarded tab after Done. */
  discarded?: (id: string) => boolean;
  discardedLabel?: string;
  /** Entries you can work on only through a cheat, in a Cheat tab of their own (projects). */
  cheat?: (id: string) => boolean;
  /** At the terminal, the Active tab's entries are tiles in a three-column grid, like a shared project's card in chat, instead of rows (projects). */
  columns?: boolean;
  /** A checklist under an item: for research what must be in the lab before it can be worked on, for projects the skills that speed it up (the button itself comes from `view.actions`). */
  needs?: (id: string) => Checklist | null;
  /** The view's offer to work on this entry, if any. */
  option: (id: string) => ActionOption | undefined;
  /**
   * What the work button sends and the success chance it always shows (research: Progress, or the spoil while the toggle
   * is on, at 0%; null hides the button). Without it the button sends `option` and shows its chance only when it can fail.
   */
  work?: (id: string, option: ActionOption) => { option: ActionOption; chance: number } | null;
  /** Other buttons beside the work button, from the view's offers (research: Contaminate), with their tooltip text. */
  more?: (id: string) => { option: ActionOption; label: string; hint?: string | undefined }[];
  /** Null only read-only with no relay (the final trackers, which may have no view: the finished game page, #792). */
  view: PlayerView | null;
  onAction: (action: Action) => void;
  /**
   * Makes it the tracker (#674): read-only, with no tabs, buttons or unimplemented entries, one labelled section after
   * another (`TRACKER_SECTIONS`). Says which an entry belongs to, when it is neither complete nor discarded.
   */
  trackerSection?: ((id: string, percent: number) => Exclude<TrackerSection, "done" | "discarded">) | undefined;
  /** The tracker's section headings, for the sections the list can have. */
  sectionLabels?: Partial<Record<TrackerSection, string>>;
}

/**
 * Wraps an entry's name or card: hovering (or tapping) the trigger shows what the entry does, then its flavor text (the
 * original game's blurb, in italics) if it has one, then `list` as a titled list with each item's icon (projects: the skills
 * that speed it up). Each tracker row has one or two, so the popover is mounted on first use (lazyPopup.ts).
 */
export function EntryTip({ name, desc, flavor, list, trigger, children }: { name: string; desc?: string; flavor?: string; list?: TipList | undefined; trigger: React.ReactElement; children?: React.ReactNode }) {
  const lazy = useLazyPopup({ native: false });
  if (!desc) return React.cloneElement(trigger, undefined, children);
  if (!lazy.armed) {
    const own = (trigger.props as { className?: string }).className;
    const props = { ...lazy.standIn, className: own ? `${own} has-tip` : "has-tip" };
    return React.cloneElement(trigger as React.ReactElement<typeof props>, props, children);
  }
  return (
    <Popover.Root>
      <Popover.Trigger ref={lazy.triggerRef} openOnHover delay={200} nativeButton={false} render={trigger} className="has-tip">
        {children}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className={flavor ? "tooltip resource-card entry-card" : "tooltip resource-card"}>
            <strong>{name}</strong>
            <p>
              <RichText text={desc} />
            </p>
            {flavor && <p className="entry-flavor">{flavor}</p>}
            {list && list.items.length > 0 && (
              <>
                <p className="entry-list-label">{list.label}</p>
                <ul className="entry-list">
                  {list.items.map(({ label, icon }) => (
                    <li key={label}>
                      {icon && <img src={icon} alt="" />}
                      {label}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * A project's or research's card, or PILGRED's (projectTiles.css; `light`: research's cyan one): the name in its top band, the art's picture, and in its bottom band
 * the skills that speed the work up, lit for the ones you have. The name and picture open `tip`.
 */
function ProjectCard({ art, tip, skills, light = false }: { art: string | undefined; tip: { name: string; desc?: string; flavor?: string; list?: TipList | undefined }; skills: Checklist | null | undefined; light?: boolean }) {
  return (
    <div className={light ? "project-card light" : "project-card"}>
      <div className="project-card-title">
        <EntryTip {...tip} trigger={<span />}>
          {tip.name}
        </EntryTip>
      </div>
      <EntryTip {...tip} trigger={<span className="project-card-art" />}>
        {art && <img src={art} alt={tip.name} />}
      </EntryTip>
      {/* Kept when empty, so the card has its bottom band. */}
      <div className="project-card-skills research-needs">{skills && <NeedsList needs={skills} />}</div>
    </div>
  );
}

/** PILGRED's card; its skills are left out without a `you` (a finished game's page). */
function PilgredCard({ you }: { you: PlayerView["you"] | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const tip = { name: t(($) => $.pilgred.name), desc: t(($) => $.pilgred.desc), list: skillsTip(t, names, PILGRED_SKILLS) };
  const skills = you && { items: PILGRED_SKILLS.map((skill) => ({ label: names.skill(skill), met: hasSkill(you, skill), skill })) };
  return <ProjectCard art={PILGRED_CARD} tip={tip} skills={skills} />;
}

/** An entry's checklist: a research's needs as text, a project's skills as icons that open their description. */
function NeedsList({ needs }: { needs: Checklist }) {
  const { t } = useTranslation();
  return (
    <ul>
      {needs.items.map(({ label, met, skill }) => {
        const state = met ? t(($) => $.research.met) : t(($) => $.research.unmet);
        return skill ? (
          <li key={label}>
            <SkillPopover skill={skill} className="research-need-skill" aria-label={`${label}, ${state}`}>
              <SkillIcon skill={skill} lit={met} alt="" />
            </SkillPopover>
          </li>
        ) : (
          <li key={label} className={met ? "research-need-met" : undefined}>
            <img src={met ? CHECK_ICON : UNCHECK_ICON} alt={state} />
            {label}
          </li>
        );
      })}
    </ul>
  );
}

/** Brings a panel into view as it opens: on a short screen it would open below the fold. (jsdom has no scrollIntoView.) */
const scrollToPanel = (panel: HTMLElement | null) => panel?.scrollIntoView?.({ block: "nearest" });

type ProgressTab = "active" | "blocked" | "done" | "discarded" | "cheat" | "unimplemented";
const PROGRESS_TABS: readonly ProgressTab[] = ["active", "blocked", "done", "discarded", "cheat", "unimplemented"];

/**
 * Every research or project with its progress (only in its room until complete), its relay tokens and, when the view offers it, a button to work on it, in three
 * tabs: Active (in progress, then available), Blocked (not offered by the view, so for research the lab misses a need)
 * and Done, then (projects) Discarded, the ones that will never be available again, and Cheat, the ones only a cheat lets you work on, plus (desktop only) a last
 * Unimplemented tab holding the entries the rules don't implement, which then appear in no other tab; on the phone
 * layout they are hidden. Within a tab the order is the list's own. Empty tabs other than Active are left out.
 */
function ProgressList({ label, intro, footer, ids, progress, relay, complete, marks, cards, lightCards = false, name, desc, flavor, tipList, unimplemented, unimplementedLabel, discarded, discardedLabel, cheat, columns = false, needs, option: optionFor, work, more, view, onAction, trackerSection, sectionLabels }: ProgressListProps) {
  const { t } = useTranslation();
  const names = useNames();
  const mobile = useMobile();
  const [tab, setTab] = useState<ProgressTab>("active");
  // The tile whose contributions are open under the tiles: one at a time.
  const [inspected, setInspected] = useState<string | null>(null);
  const inspectId = useId();
  const allRows = ids.map((id) => ({ id, percent: progress[id] ?? 0, option: optionFor(id), discarded: discarded?.(id) ?? false, cheat: cheat?.(id) ?? false }));
  const rows = unimplemented ? allRows.filter((r) => !unimplemented(r.id)) : allRows;
  const open = rows.filter((r) => !r.discarded);
  // The striped part of the bar and what it says: research's pending samples come on top of its percent, while a
  // project's open session is already part of it (#831).
  const striped = (id: string, percent: number): { solid: number; stripes: number; text: string | undefined } => {
    const session = openSessionShare(relay[id]);
    if (session > 0) return { solid: percent - session, stripes: session, text: t(($) => $.projects.withSession, { percent, session }) };
    const pending = relay[id]?.pending ?? 0;
    return { solid: percent, stripes: pending, text: pending ? t(($) => $.research.withPending, { percent, pending }) : undefined };
  };
  const startedFirst = (list: typeof rows) => [...list.filter((r) => r.percent > 0), ...list.filter((r) => r.percent === 0)];
  const groups: Record<ProgressTab, typeof rows> = {
    active: startedFirst(open.filter((r) => r.percent < complete && r.option && !r.cheat)),
    blocked: open.filter((r) => r.percent < complete && !r.option && !r.cheat),
    done: open.filter((r) => r.percent >= complete),
    discarded: rows.filter((r) => r.discarded),
    cheat: startedFirst(open.filter((r) => r.percent < complete && r.cheat)),
    unimplemented: unimplemented && !mobile ? allRows.filter((r) => unimplemented(r.id)) : [],
  };
  const shown = PROGRESS_TABS.filter((key) => key === "active" || groups[key].length > 0);
  const current = shown.includes(tab) ? tab : "active";
  const tabLabel = (key: ProgressTab) =>
    key === "discarded" ? (discardedLabel ?? "") : (key === "unimplemented" && unimplementedLabel) || t(($) => $.research.tabs[key]);
  if (trackerSection) {
    const sectionOf = (r: (typeof rows)[number]): TrackerSection => (r.percent >= complete ? "done" : r.discarded ? "discarded" : trackerSection(r.id, r.percent));
    return (
      <>
        {intro && <div className="progress-intro">{intro}</div>}
        <section className="signal-groups" aria-label={label}>
          {TRACKER_SECTIONS.map((section) => {
            const list = rows.filter((r) => sectionOf(r) === section);
            const heading = sectionLabels?.[section] ?? "";
            return list.length === 0 ? null : (
              <section key={section} className="signal-group" aria-label={heading}>
                <h3 className="signal-group-heading">{heading}</h3>
                {renderRows(list, heading, section)}
              </section>
            );
          })}
        </section>
      </>
    );
  }
  return (
    <Tabs.Root className="settings-tabs" value={current} onValueChange={(value) => setTab(value as ProgressTab)}>
      <TerminalTabList className={unimplemented ? "progress-tab-list unimplemented-tab-list" : "progress-tab-list"} aria-label={label}>
        {shown.map((key) => (
          <Tabs.Tab key={key} className="settings-tab" value={key}>
            {tabLabel(key)}
          </Tabs.Tab>
        ))}
      </TerminalTabList>
      {shown.map((key) => (
        <Tabs.Panel key={key} value={key}>
          {intro && <div className="progress-intro">{intro}</div>}
          {groups[key].length === 0 ? <p>{t(($) => $.research.none)}</p> : columns && key === "active" ? renderTiles(groups[key], tabLabel(key)) : renderRows(groups[key], tabLabel(key))}
          {key === "active" && footer}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );

  /**
   * The Active tab's entries as tiles (projectTiles.css): a card with the name in its top band, the art's picture, and the
   * skills that speed it up in its bottom band; then the bar with the percent as a badge, the Start session button, whether
   * your session on it is paused, and a plus button that opens its contributions in a panel under all the tiles,
   * where the chips have the window's whole width.
   */
  function renderTiles(list: typeof rows, listLabel: string) {
    const openTarget = list.some((r) => r.id === inspected) && inspected ? relay[inspected] : undefined;
    return (
      <>
      <ul className="project-tiles" aria-label={listLabel}>
        {list.map(({ id, percent, option }) => {
          const card = cards[id.toLowerCase()];
          const target = relay[id];
          const skills = needs?.(id);
          const { solid, stripes, text: stripesText } = striped(id, percent);
          const tip = { name: name(id), desc: desc?.(id), flavor: flavor?.(id), list: tipList?.(id) };
          return (
            <li key={id} className="project-tile">
              <ProjectCard art={card} tip={tip} skills={skills} />
              {/* Striped for the open session's share (#831). */}
              <TallProgressBar label={name(id)} percent={percent} complete={complete} solid={solid} stripes={stripes} pending={stripesText} />
              {option && view && startButton(option)}
              {target && (
                <div className="project-tile-lines">
                  <RelayLines target={target} />
                </div>
              )}
              {view && hasContributions(target) && (
                <button
                  type="button"
                  className="terminal-collapsible-trigger project-tile-inspect"
                  aria-label={t(($) => $.relay.contributionsTo, { project: name(id) })}
                  aria-expanded={inspected === id}
                  aria-controls={inspected === id ? inspectId : undefined}
                  onClick={() => setInspected(inspected === id ? null : id)}
                >
                  <img className="terminal-collapsible-icon" src={inspected === id ? COLLAPSE_ICON : EXPAND_ICON} alt="" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {view && inspected && hasContributions(openTarget) && (
        <section key={inspected} ref={scrollToPanel} id={inspectId} className="project-contributions" aria-label={t(($) => $.relay.contributionsTo, { project: name(inspected) })}>
          <strong>{t(($) => $.relay.contributionsTo, { project: name(inspected) })}</strong>
          <RelayDetails target={openTarget} view={view} chipsOnly />
        </section>
      )}
      </>
    );
  }

  /** Start session, on a project with none open (owner, 2026-12-26). */
  function startButton(option: ActionOption) {
    return (
      view && (
        <ActionButton key={option.action.type} view={view} option={option} onAction={onAction}>
          <ActionLabel text={names.action(option.action.type)} cost={option.cost} chance={option.chance} />
        </ActionButton>
      )
    );
  }

  /** The work button's tooltip: what it adds, its odds and whether your repeat penalty applies. */
  function workHint(id: string, chance: number) {
    const target = relay[id];
    return gainHint(t, target?.gain, chance, target?.penalized && t(($) => $.relay.gainPenalized));
  }

  /** `section`: the tracker's, whose heading says the state, so its rows show a bar only for progress and no state text. */
  function renderRows(list: typeof rows, listLabel: string, section?: TrackerSection) {
    const inProgress = section === "active" || section === "started";
    return (
            <ul className="research-list card-rows" aria-label={listLabel}>
              {list.map(({ id, percent, option, discarded: gone }) => {
                const card = cards[id.toLowerCase()];
                // The Unimplemented tab mixes them all, so each row takes its look from its own state.
                const kind = gone ? "discarded" : percent >= complete ? "done" : option || inProgress ? "active" : "blocked";
                const finished = kind === "done" || kind === "discarded";
                const needed = !finished && !section ? needs?.(id) : null;
                // A project's skills go in its card's bottom band, as on the Active tab's tiles.
                const inCard = needed?.items.some((item) => item.skill) ?? false;
                const extras = !finished ? (more?.(id) ?? []) : [];
                const effect = desc?.(id);
                const tip = { name: name(id), desc: effect, flavor: flavor?.(id), list: tipList?.(id) };
                const button = option && (work ? work(id, option) : { option, chance: option.chance });
                // A spoil adds nothing real, so only the true work button shows its gain; a spoil keeps its text instead.
                const gainOf = button?.option === option ? relay[id] : undefined;
                const workButton = button && view && (button.option.action.type === "start_project_session" ? startButton(button.option) : (
                  <ProgressButton
                    key={button.option.action.type}
                    view={view}
                    option={button.option}
                    onAction={onAction}
                    text={t(($) => $.research.work)}
                    hideText={!!gainOf}
                    target={gainOf}
                    chance={button.chance}
                    showChance={!!work}
                    hint={gainOf ? workHint(id, button.option.chance) : gainHint(t, undefined, button.option.chance)}
                  />
                ));
                const { solid, stripes, text: stripesText } = striped(id, percent);
                // The tracker's rows show a bar only for progress, a finished entry's none.
                const showBar = !finished && (!section || inProgress);
                return (
                  <li key={id} className={`research-item research-item-${kind}`}>
                    {/* The tracker keeps the original art at 1x (owner, 2026-12-26), too small to hold the name, which goes beside it. */}
                    {!section ? (
                      <ProjectCard art={card} tip={tip} skills={inCard ? needed : null} light={lightCards} />
                    ) : (
                      card && <EntryTip {...tip} trigger={<img className="research-card" src={card} alt="" />} />
                    )}
                    {/* Beside the card: what the entry does, then its tokens. */}
                    <div className="research-body">
                      {section && (
                        <EntryTip {...tip} trigger={<strong className="research-title" />}>
                          {name(id)}
                        </EntryTip>
                      )}
                      {effect && (
                        <p className="sub research-caption">
                          <RichText text={effect} />
                        </p>
                      )}
                      {view && <RelayDetails target={relay[id]} view={view} />}
                    </div>
                    {/* Research: solid for verified progress, striped for pending samples not yet assayed (docs/plans/archive/research-sabotage.md). Projects: striped for the open session's share (#831). */}
                    {showBar && <TallProgressBar label={name(id)} percent={percent} complete={complete} solid={solid} stripes={stripes} pending={stripesText} marks={marks} />}
                    {/* At the bottom: what the entry needs on the left, its buttons on the right. */}
                    {((needed && !inCard) || (!finished && (workButton || extras.length > 0))) && (
                      <div className="research-footer">
                        {needed && !inCard && (
                          <div className="research-needs">
                            <NeedsList needs={needed} />
                          </div>
                        )}
                        {!finished && (workButton || extras.length > 0) && (
                          <span className="research-actions">
                            {view && extras.map(({ option: extra, label: text, hint }) => (
                              <ActionButton key={extra.action.type} view={view} option={extra} onAction={onAction} hint={hint}>
                                <ActionLabel text={text} cost={extra.cost} chance={extra.chance} />
                              </ActionButton>
                            ))}
                            {workButton}
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
    );
  }
}
