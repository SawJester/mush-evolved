// Phone layout only: a slim bar over the bottom of the room view, always shown, for whatever
// was tapped in the room (a person, equipment, or a door), or yourself by default, so you can act without
// leaving the room view. Examine is never shown here (it lives in the Inspect panel behind More). Legality comes from the view, like the Inspect panel.

import { memo, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { BROKEN_ICON, TAB_ICONS } from "../art/assets.ts";
import { actionItemType, actionVisibility, ITEM_TYPES, isRenameableType, SUPERKUBE, type Action, type ActionOption, type ItemId, type PlayerView, type RoomId, type Target } from "@mush2/shared";
import { ActionLabel } from "./ActionLabel.tsx";
import { ActionButton } from "./ActionButton.tsx";
import { collapsePickers, CrewPickerDialog, isPickerAction, type PickerAction } from "./CrewPickerDialog.tsx";
import { collapseThrowOut, ThrowOutDialog } from "./ThrowOutDialog.tsx";
import { collapseCoup, CoupDialog } from "./CoupDialog.tsx";
import { collapseWatch, WatchDialog } from "./WatchDialog.tsx";
import { RenameItemDialog } from "./RenameItemDialog.tsx";
import type { Submitted } from "../reliableSubmit.ts";
import { AnnounceButton, announceSourceOf } from "./GeneralAnnouncement.tsx";
import { canOpenMinigameOn, MinigameButton, type MinigameHandlers } from "./MinigamePanel.tsx";
import { TellJokeDialog, type TellJoke } from "./TellJokeDialog.tsx";
import { WritePostItDialog, type WritePostIt } from "./WritePostItDialog.tsx";
import { ExpoPlanDialog, type ExpoPlan } from "./ExpoPlanDialog.tsx";
import { DoublePressButton } from "./DoublePress.tsx";
import { SuperkubeOpener, type SendKube, type SpawnBot } from "./Superkube.tsx";
import { useKeepFocus } from "./useKeepFocus.ts";
import { attackWeapon, graftFruit, optionsOn, resolveTarget, retoldJoke, sameTarget } from "./targets.ts";
import { sameSet, sameViewExceptSpots } from "./viewCompare.ts";

export const PeekBar = memo(function PeekBar({
  view,
  target,
  reachable,
  onAction,
  onMove,
  onMore,
  onKube,
  onSpawnBot,
  onRenameItem,
  onAnnounce,
  minigameHandlers,
}: {
  view: PlayerView;
  /** Already resolved by the caller; yourself when nothing else is selected, so the bar never goes away. */
  target: Target;
  reachable: Set<RoomId>;
  /** Does an action; a free-text dialog's returns its answer to come (#590). */
  onAction: (action: Action) => Submitted;
  onMove: (to: RoomId) => void;
  onMore: () => void;
  /** Sends a Superkube option (#170); given only while cheats are allowed. */
  onKube?: SendKube | undefined;
  /** The Superkube's Crew tab; given only on a dev server in pre-selection. */
  onSpawnBot?: SpawnBot | undefined;
  /** Renames an owned item (friendly NPC, plant, or customized blaster). */
  onRenameItem?: ((item: ItemId, name: string) => Submitted) | undefined;
  /** Posts a general announcement (#393, #581), from your iTrackie or Megaphone. Absent in a read-only view (a replay). */
  onAnnounce?: ((text: string, source: "itrackie" | "megaphone") => Submitted) | undefined;
  /** Sends minigame actions from the iTrackie panel (#745). Absent in a read-only view. */
  minigameHandlers?: MinigameHandlers | undefined;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const labelFor = ({ action, cost, chance }: ActionOption): ReactNode => {
    const weapon = attackWeapon(view, action);
    const fruit = graftFruit(view, action);
    const joke = retoldJoke(view, action);
    const text = joke !== undefined
      ? t(($) => $.actions.retellJokeOf, { joke })
      : weapon
      ? t(($) => $.actions.attackWith, { weapon: names.itemOf(weapon) })
      : fruit
        ? t(($) => $.actions.graftWith, { fruit: names.itemOf(fruit) })
      : action.type === "build" && "recipe" in action
        ? t(($) => $.actions.buildThing, { thing: names.built(action.recipe) })
      : action.type === "apprenticeship"
        ? t(($) => $.actions.apprenticeshipOf, { skill: names.skill(action.skill) })
      : action.type === "expo_plan"
        ? t(($) => $.actions.expoPlanOf, { skill: names.skill(action.skill) })
        : action.type === "upgrade_drone"
          ? t(($) => $.actions.upgradeDroneWith, { upgrade: names.droneUpgrade(action.upgrade) })
          : names.action(action.type);
    return <ActionLabel text={text} cost={cost} chance={chance} visibility={actionVisibility(action.type, view, actionItemType([...view.inventory, ...view.roomItems], action))} />;
  };
  const [throwingOut, setThrowingOut] = useState(false);
  const [couping, setCouping] = useState(false);
  const [choosingCamera, setChoosingCamera] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [picking, setPicking] = useState<PickerAction | null>(null);
  const [joking, setJoking] = useState<TellJoke | null>(null);
  const [writing, setWriting] = useState<WritePostIt | null>(null);
  const [planning, setPlanning] = useState<ExpoPlan | null>(null);
  const resolved = resolveTarget(view, target);
  if (!resolved) return null;
  if (resolved.kind === "door") {
    const { door } = resolved;
    const canGo = reachable.has(door.to);
    const options = optionsOn(view, target).filter((o) => o.action.type !== "examine");
    return (
      <Bar
        heading={t(($) => $.peek.doorTo, { room: names.room(door.to) })}
        broken={door.broken}
        sub={door.broken || canGo ? undefined : t(($) => $.peek.noAccess)}
        onMore={onMore}
      >
        {canGo && <DoublePressButton onPress={() => onMove(door.to)}>{t(($) => $.common.go)}</DoublePressButton>}
        {options.map((o) => (
          <ActionButton key={JSON.stringify(o.action)} view={view} option={o} onAction={onAction}>
            {labelFor(o)}
          </ActionButton>
        ))}
      </Bar>
    );
  }
  // The phone layout shows given names only, so the surname stays out of the bar.
  const name =
    resolved.kind === "player"
      ? names.characterGiven(resolved.person.character)
      : resolved.kind === "equipment"
        ? names.equipmentOf(resolved.equipment)
        : resolved.kind === "hostile"
          ? names.hostileName(resolved.hostile.kind, resolved.hostile.name)
          : names.itemOf(resolved.item);
  const isBot = resolved.kind === "player" && resolved.person.isBot;
  const { options: afterThrowOut, throwOut } = collapseThrowOut(
    optionsOn(view, target).filter((o) => o.action.type !== "examine"),
  );
  const { options: afterCoup, coups } = collapseCoup(afterThrowOut);
  const { options: afterWatch, watch } = collapseWatch(afterCoup);
  const { options: peekOptions, picks } = collapsePickers(afterWatch);
  const canRename =
    onRenameItem !== undefined &&
    resolved.kind === "item" &&
    resolved.item.owner === view.you.id &&
    isRenameableType(resolved.item.type) &&
    view.phase === "playing" &&
    view.you.alive &&
    !view.statuses.includes("coma");
  const announceSource = onAnnounce !== undefined && resolved.kind === "item" ? announceSourceOf(view, resolved.item) : null;
  const announce = announceSource && onAnnounce ? (text: string) => onAnnounce(text, announceSource) : undefined;
  const canOpenMinigame = resolved.kind === "item" && canOpenMinigameOn(view, resolved.item);
  return (
    <>
      <Bar
        heading={name}
        sub={
          resolved.kind === "item" && ITEM_TYPES[resolved.item.type]?.notImplemented
            ? t(($) => $.itemAttr.notImplemented)
            : resolved.kind === "item" && resolved.item.customName
              ? resolved.item.customName
              : resolved.kind === "hostile"
                ? t(($) => $.hostiles.hp, { hp: resolved.hostile.hp, max: resolved.hostile.maxHp })
                : undefined
        }
        isBot={isBot}
        broken={resolved.kind === "equipment" ? resolved.equipment.broken : resolved.kind === "item" ? resolved.item.broken === true : false}
        onMore={onMore}
      >
        {onKube && resolved.kind === "equipment" && resolved.equipment.type === SUPERKUBE && <SuperkubeOpener view={view} onKube={onKube} onSpawnBot={onSpawnBot} />}
        {announce && <AnnounceButton onAnnounce={announce} hasAnnouncement={view.announcement !== null} />}
        {canOpenMinigame && <MinigameButton view={view} handlers={minigameHandlers} />}
        {canRename && (
          <button type="button" onClick={() => setRenaming(true)}>
            {t(($) => $.rename.button)}
          </button>
        )}
        {peekOptions.map((o) => (
          <ActionButton
            key={JSON.stringify(o.action)}
            view={view}
            option={o}
            onAction={
              o.action.type === "throw_out"
                ? () => setThrowingOut(true)
              : o.action.type === "coup"
                ? () => setCouping(true)
              : o.action.type === "watch"
                ? () => setChoosingCamera(true)
              : o.action.type === "tell_joke"
                ? () => setJoking(o.action as TellJoke)
              : o.action.type === "write_post_it"
                ? () => setWriting(o.action as WritePostIt)
              : o.action.type === "expo_plan"
                ? () => setPlanning(o.action as ExpoPlan)
                : isPickerAction(o.action.type)
                  ? () => setPicking(o.action.type as PickerAction)
                  : onAction
            }
          >
            {labelFor(o)}
          </ActionButton>
        ))}
      </Bar>
      <ThrowOutDialog
        open={throwingOut}
        targetName={name}
        options={throwOut}
        onClose={() => setThrowingOut(false)}
        onAction={onAction}
      />
      <WatchDialog open={choosingCamera} view={view} options={watch} onClose={() => setChoosingCamera(false)} onAction={onAction} />
      <CoupDialog
        open={couping}
        view={view}
        options={coups}
        onClose={() => setCouping(false)}
        onAction={onAction}
      />
      {canRename && resolved.kind === "item" && (
        <RenameItemDialog
          open={renaming}
          itemName={name}
          currentName={resolved.item.customName}
          onClose={() => setRenaming(false)}
          onRename={(newName) => onRenameItem(resolved.item.id, newName)}
        />
      )}
      <CrewPickerDialog
        kind={picking}
        view={view}
        picks={picks}
        onClose={() => setPicking(null)}
        onAction={onAction}
      />
      <TellJokeDialog offer={joking} listenerName={name} onClose={() => setJoking(null)} onAction={onAction} />
      <WritePostItDialog offer={writing} onClose={() => setWriting(null)} onAction={onAction} />
      <ExpoPlanDialog offer={planning} onClose={() => setPlanning(null)} onAction={onAction} />
    </>
  );
}, (a, b) =>
  sameTarget(a.target, b.target) &&
  sameSet(a.reachable, b.reachable) &&
  a.onAction === b.onAction &&
  a.onMove === b.onMove &&
  a.onMore === b.onMore &&
  a.onKube === b.onKube &&
  a.onSpawnBot === b.onSpawnBot &&
  a.onRenameItem === b.onRenameItem &&
  a.onAnnounce === b.onAnnounce &&
  a.minigameHandlers === b.minigameHandlers &&
  sameViewExceptSpots(a.view, b.view));

function Bar({
  heading,
  sub,
  isBot = false,
  broken = false,
  onMore,
  children,
}: {
  heading: string;
  sub?: string | undefined;
  isBot?: boolean;
  /** Shown as the broken icon, not text, to leave the row to the actions; its alt text says it. */
  broken?: boolean;
  /** More is always shown after the actions, however many of them fit; it opens them all in Inspect. */
  onMore: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [actions, clipped] = useOneRow();
  const root = useRef<HTMLDivElement>(null);
  useKeepFocus(root);
  // The name isn't shown (the selection is outlined in the room instead, to leave the actions the room); screen readers get it
  // from the bar's label. The AI tag, the broken icon and a short note (no access) still show, as they change what you can do.
  return (
    <div className="peek-bar" ref={root} tabIndex={-1} role="region" aria-label={t(($) => $.peek.selectionOf, { name: heading })}>
      {(isBot || broken || sub) && (
        <div className="peek-note">
          {isBot && <span className="tag">{t(($) => $.common.ai)}</span>}
          {broken && <img className="peek-broken" src={BROKEN_ICON} alt={t(($) => $.roomList.broken)} />}
          {sub && <span className="sub">{sub}</span>}
        </div>
      )}
      <div className="peek-actions" ref={actions}>
        {children}
      </div>
      {/* The badge counts the actions clipped off the row; informational (blue), not an alert. */}
      <button
        type="button"
        className="peek-more icon-regular"
        onClick={onMore}
        aria-label={clipped > 0 ? t(($) => $.peek.moreHidden, { count: clipped }) : t(($) => $.peek.more)}
      >
        <img src={TAB_ICONS.inspect} alt="" />
        {clipped > 0 && (
          <span className="peek-more-badge" aria-hidden="true">
            {clipped}
          </span>
        )}
      </button>
    </div>
  );
}

/**
 * The actions get one row; CSS clips the ones that wrap past it (More still reaches them).
 * This makes the clipped ones inert too, so keyboards and screen readers skip them, and returns how many were clipped
 * (More's badge).
 */
function useOneRow() {
  const ref = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(0);
  // No deps: the buttons change with the selection and the view, so recheck after every render.
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row) return;
    const mark = () => {
      const buttons = [...row.children] as HTMLElement[];
      const top = buttons[0]?.offsetTop ?? 0;
      let n = 0;
      for (const b of buttons) {
        b.inert = b.offsetTop > top;
        if (b.inert) n++;
      }
      // Bails out when unchanged, so the effect's rerun after this render settles.
      setClipped(n);
    };
    mark();
    const observer = new ResizeObserver(mark);
    observer.observe(row);
    // A button widens once its font and icons load, which can push it (or the next one) off the row.
    for (const b of row.children) observer.observe(b);
    return () => observer.disconnect();
  });
  return [ref, clipped] as const;
}
