// Left panel: whatever is selected (a person, room equipment, or an item),
// with the actions the server allows on it. Falls back to your own character. The asset credits close the panel.

import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import type { CSSProperties, ReactNode } from "react";
import { actionItemType, BLUEPRINTS, EXPO_PLAN_SKILL_IDS, EXPO_PLAN_SKILLS, expoPlanStatus, actionVisibility, CHARACTERS, ITEM_TYPES, isRenameableType, PROJECT_COMPLETE, PUBLIC, characterName, SUPER_CALC_EQUIPMENT, SUPERKUBE, type Action, type ActionOption, type CharacterId, type EquipmentView, type ItemId, type PlayerView, type ShipLayout, type Target } from "@mush2/shared";
import { BROKEN_ICON, bustIcon, CHARGES_ICON, characterImage, SHIELD_ICON, WARNING_ICON, WIKI_ICON, hostileSprite } from "../art/assets.ts";
import { atlasUrl } from "../iso/shipLayout.ts";
import { useDevicePixelRatio } from "../iso/devicePixels.ts";
import { isIntegerDpr } from "../hudPixels.ts";
import { useMobile } from "../useMobile.ts";
import { equipmentByTileKey, roomAsBuilt } from "../iso/equipmentTiles.ts";
import { frameRect } from "../iso/placement.ts";
import { ItemFace } from "./ItemFace.tsx";
import { ItemAttrIcons, thingMarkIcons, type ThingMarkIcon } from "./ItemAttrIcons.tsx";
import { PlantStates } from "./PlantStates.tsx";
import { ConsumeEffects, ItemTooltipLabel } from "./ConsumeEffects.tsx";
import { ItemIcon } from "./ItemIcon.tsx";
import { useSectorName } from "./SectorIcon.tsx";
import { Hint } from "./IconButton.tsx";
import { RichText } from "../emotes/Emote.tsx";
import { DocumentReader } from "./DocumentDialog.tsx";
import { SuperkubeOpener, type SendKube, type SpawnBot } from "./Superkube.tsx";
import { ActionLabel } from "./ActionLabel.tsx";
import { CharacterFigure } from "./CharacterFigure.tsx";
import { SkillSlots } from "./SkillSlots.tsx";
import { markPills, StatusIcon, StatusIcons, visibilityPills } from "./StatusIcons.tsx";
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
import { useKeepFocus } from "./useKeepFocus.ts";
import { RoleIcon, useReplayHud } from "./replayHud.tsx";
import { useReportActions } from "./ReportDialog.tsx";
import { RevealedStats } from "./RevealedStats.tsx";
import { attackWeapon, graftFruit, optionsOn, resolveTarget, retoldJoke, sameTarget, wikiPageOf, type Resolved } from "./targets.ts";
import { sameViewExceptSpots } from "./viewCompare.ts";

export const InspectPanel = memo(function InspectPanel({
  view,
  layout,
  target,
  onAction,
  onDeselect,
  onKube,
  onSpawnBot,
  onRenameItem,
  onAnnounce,
  minigameHandlers,
  onSelect,
  observer = false,
}: {
  view: PlayerView;
  /** Watching a room, not a seat (#652): hides personal carried row when inspecting non-player targets. */
  observer?: boolean | undefined;
  /** For equipment sprites; without it equipment shows as text only. */
  layout?: ShipLayout;
  /** Already resolved against the view by the caller. */
  target: Target;
  /** Does an action; a free-text dialog's returns its answer to come (#590). */
  onAction: (action: Action) => Submitted;
  /** Clears the selection; given only while something is selected (it may be yourself, whose close button is hidden). */
  onDeselect?: () => void;
  /** Sends a Superkube option (#170); given only while cheats are allowed, so only then does the Superkube open. */
  onKube?: SendKube | undefined;
  /** The Superkube's Crew tab; given only on a dev server in pre-selection. */
  onSpawnBot?: SpawnBot | undefined;
  /** Renames an owned item (friendly NPC, plant, or customized blaster). */
  onRenameItem?: ((item: ItemId, name: string) => Submitted) | undefined;
  /** Posts a general announcement (#393, #581), from your iTrackie or Megaphone. Absent in a read-only view (a replay). */
  onAnnounce?: ((text: string, source: "itrackie" | "megaphone") => Submitted) | undefined;
  /** Sends minigame actions from the iTrackie panel (#745). Absent in a read-only view. */
  minigameHandlers?: MinigameHandlers | undefined;
  /** Selects a carried item from the inventory row; without it the row is display-only. */
  onSelect?: ((target: Target) => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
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
  const reportActions = useReportActions();
  const resolved = resolveTarget(view, target);
  const canReportPlayer = reportActions !== null && resolved?.kind === "player" && !resolved.person.isBot && reportActions.canReportPlayer(resolved.person.id);
  const { options: afterThrowOut, throwOut } = collapseThrowOut(optionsOn(view, target));
  const { options: afterCoup, coups } = collapseCoup(afterThrowOut);
  const { options: afterWatch, watch } = collapseWatch(afterCoup);
  const { options, picks } = collapsePickers(afterWatch);
  // A printed document's Read (#394) is client-only, so it is not one of the options, but it sits with them.
  const doc = resolved?.kind === "item" ? resolved.item.document : undefined;
  // The Superkube's Open (#170) is a cheat, not an action, so it isn't one of the options either.
  const kube = onKube && resolved?.kind === "equipment" && resolved.equipment.type === SUPERKUBE ? onKube : undefined;
  const canRename =
    onRenameItem !== undefined &&
    resolved?.kind === "item" &&
    resolved.item.owner === view.you.id &&
    isRenameableType(resolved.item.type) &&
    view.phase === "playing" &&
    view.you.alive &&
    !view.statuses.includes("coma");
  // Announce sits on your iTrackie (Comms Officer) or Megaphone, before its actions (so above Factory reset), like Rename (owner, 2026-11-28, #581).
  const announceSource = onAnnounce !== undefined ? announceSourceOf(view, resolved?.kind === "item" ? resolved.item : undefined) : null;
  const announce = announceSource && onAnnounce ? (text: string) => onAnnounce(text, announceSource) : undefined;
  const canOpenMinigame = resolved?.kind === "item" && canOpenMinigameOn(view, resolved.item);
  const root = useRef<HTMLElement>(null);
  useKeepFocus(root);
  // In a replay's all-seeing mode (#371), someone else's carried items replace yours in the carried row.
  const revealed = useReplayHud()?.reveal;
  const carrying = resolved?.kind === "player" && resolved.person.id !== view.you.id ? revealed?.seats[resolved.person.id] : undefined;
  const roleSeat = resolved?.kind === "player" ? revealed?.seats[resolved.person.id] : undefined;
  const showsYou = !observer && resolved?.kind === "player" && resolved.person.id === view.you.id;
  const targetName =
    resolved?.kind === "player"
      ? names.character(resolved.person.character)
      : resolved?.kind === "equipment"
        ? names.equipmentOf(resolved.equipment)
        : resolved?.kind === "door"
          ? t(($) => $.peek.doorTo, { room: names.room(resolved.door.to) })
          : resolved?.kind === "hostile"
            ? names.hostileName(resolved.hostile.kind, resolved.hostile.name)
            : resolved
            ? names.itemOf(resolved.item)
            : undefined;
  const wikiPage = resolved && wikiPageOf(resolved, i18n.resolvedLanguage ?? "en");
  // The line that sits under the name in the details; on phones it follows the name in the header row instead.
  const targetSub =
    resolved?.kind === "hostile"
      ? t(($) => $.hostiles.sub)
      : resolved?.kind === "item"
        ? itemSubtitle(resolved.item, names)
        : undefined;

  return (
    <aside className="panel inspect" ref={root} tabIndex={-1}>
      <div className="panel-head">
        <h2>{t(($) => $.nav.inspect)}</h2>
      </div>
      {/* The target's name over everything, with a close button that deselects (none while your own character is shown). */}
      <div className="inspect-head">
        <span className="inspect-head-name">
          {roleSeat && <RoleIcon seat={roleSeat} />}
          <strong>{targetName}</strong>
          {targetSub && <span className="sub inspect-head-sub">{targetSub}</span>}
        </span>
        {/* The target's wiki page, right after the name; a new tab, so the game stays open. */}
        {wikiPage && targetName && (
          <Hint label={t(($) => $.inspect.wiki, { name: targetName })}>
            <a className="inspect-head-icon" href={wikiPage} target="_blank" rel="noopener noreferrer" aria-label={t(($) => $.inspect.wiki, { name: targetName })}>
              <img src={WIKI_ICON} alt="" />
            </a>
          </Hint>
        )}
        {/* Report sits after a (human) player's name and wiki link, not with the actions. */}
        {canReportPlayer && resolved?.kind === "player" && (
          <Hint label={t(($) => $.report.reportPlayer)}>
            <button
              type="button"
              className="inspect-head-icon"
              aria-label={t(($) => $.report.reportPlayer)}
              onClick={() =>
                reportActions.reportPlayer({
                  target: resolved.person.id,
                  targetBy: "body",
                  label: names.character(resolved.person.character),
                  maxCycle: view.cycle,
                  cyclesPerDay: view.config.cyclesPerDay,
                })
              }
            >
              <img src={WARNING_ICON} alt="" />
            </button>
          </Hint>
        )}
        {onDeselect && !showsYou && (
          <button type="button" className="dialog-header-close" aria-label={t(($) => $.inspect.deselect)} onClick={onDeselect} />
        )}
      </div>
      {/* The target's art stays put; everything under it (or beside it, on phones) is one scroll port that takes the
          height left over, so a tall target or a long list can never push into the carried row. */}
      <div className="inspect-body">
      {resolved && (
        <div className="inspect-target">
          <Details part="art" view={view} layout={layout} resolved={resolved} onAction={onAction} observer={observer} />
        </div>
      )}
      <div className="inspect-scroll">
      {resolved && (
        <div className="inspect-info">
          <Details part="info" view={view} layout={layout} resolved={resolved} onAction={onAction} observer={observer} />
        </div>
      )}
      {(options.length > 0 || doc || kube || canRename || announce || canOpenMinigame) && (
        <div className="inspect-actions" role="group" aria-label={targetName}>
          {doc && <DocumentReader document={doc} />}
          {kube && <SuperkubeOpener view={view} onKube={kube} onSpawnBot={onSpawnBot} />}
          {announce && <AnnounceButton onAnnounce={announce} hasAnnouncement={view.announcement !== null} />}
          {canOpenMinigame && <MinigameButton view={view} handlers={minigameHandlers} />}
          {canRename && (
            <button type="button" onClick={() => setRenaming(true)}>
              {t(($) => $.rename.button)}
            </button>
          )}
          {options.map((o) => (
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
        </div>
      )}
      </div>
      {targetName && (
        <ThrowOutDialog
          open={throwingOut}
          targetName={targetName}
          options={throwOut}
          onClose={() => setThrowingOut(false)}
          onAction={onAction}
        />
      )}
      <WatchDialog open={choosingCamera} view={view} options={watch} onClose={() => setChoosingCamera(false)} onAction={onAction} />
      <CoupDialog
        open={couping}
        view={view}
        options={coups}
        onClose={() => setCouping(false)}
        onAction={onAction}
      />
      {canRename && resolved?.kind === "item" && targetName && (
        <RenameItemDialog
          open={renaming}
          itemName={targetName}
          currentName={resolved.item.customName}
          onClose={() => setRenaming(false)}
          onRename={(name) => onRenameItem(resolved.item.id, name)}
        />
      )}
      <CrewPickerDialog
        kind={picking}
        view={view}
        picks={picks}
        onClose={() => setPicking(null)}
        onAction={onAction}
      />
      <TellJokeDialog offer={joking} listenerName={targetName ?? ""} onClose={() => setJoking(null)} onAction={onAction} />
      <WritePostItDialog offer={writing} onClose={() => setWriting(null)} onAction={onAction} />
      <ExpoPlanDialog offer={planning} onClose={() => setPlanning(null)} onAction={onAction} />
      </div>
      {carrying ? (
        <CarriedRow view={{ ...view, inventory: carrying.inventory, inventorySlots: carrying.inventorySlots }} target={target} />
      ) : !observer ? (
        <CarriedRow view={view} target={target} onSelect={onSelect} />
      ) : null}
    </aside>
  );
}, (a, b) =>
  a.observer === b.observer &&
  a.layout === b.layout &&
  sameTarget(a.target, b.target) &&
  a.onAction === b.onAction &&
  a.onDeselect === b.onDeselect &&
  a.onKube === b.onKube &&
  a.onSpawnBot === b.onSpawnBot &&
  a.onRenameItem === b.onRenameItem &&
  a.onAnnounce === b.onAnnounce &&
  a.minigameHandlers === b.minigameHandlers &&
  a.onSelect === b.onSelect &&
  sameViewExceptSpots(a.view, b.view));

/** One half of the target: its art (portrait, sprite, item face), pinned at the top, or the text and stats that go in the scroll port. */
function Details({ part, view, layout, resolved, onAction, observer = false }: { part: "art" | "info"; view: PlayerView; layout?: ShipLayout; resolved: Resolved; onAction: (action: Action) => void; observer?: boolean | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const sectorName = useSectorName();
  const hud = useReplayHud();
  switch (resolved.kind) {
    case "player": {
      const { person } = resolved;
      // All-seeing (#371): the body's hidden side, as its own player saw it, in the panels a player sees for themselves.
      const seat = hud?.reveal?.seats[person.id];
      const character = CHARACTERS.find((c) => c.id === person.character);
      const art = characterImage(person.character);
      const isYou = person.id === view.you.id;
      const displayName = characterName(person.character);
      const whoName = (id: string | undefined): string | undefined => {
        if (!id) return undefined;
        const match = id === view.you.id ? view.you : view.players.find((o) => o.id === id);
        return match ? characterName(match.character) : undefined;
      };
      const protectingName = whoName(isYou ? view.you.protecting : person.protecting);
      const protectedByName = whoName(isYou ? view.you.protectedBy : person.protectedBy);
      if (part === "info") return seat ? <RevealedStats seat={seat} /> : null;
      const you = seat?.you ?? (isYou ? view.you : undefined);
      const shownStatuses = seat ? seat.statuses : isYou ? view.statuses : person.statuses;
      return (
        <CharacterFigure art={art} alt={character ? displayName : ""} fallback={<img className="inspect-portrait" src={bustIcon(person.character)} alt="" />}>
            <SkillSlots
              view={view}
              skills={person.skills}
              bookSkill={person.bookSkill}
              mushSkills={seat ? (seat.you.role === "mush" ? seat.you.mushSkills : undefined) : isYou ? (view.you.role === "mush" ? view.you.mushSkills : undefined) : person.mushSkills}
              isYou={isYou}
              onAction={onAction}
            />
            <StatusIcons
              statuses={shownStatuses}
              contamination={seat ? undefined : "contamination" in person ? person.contamination : undefined}
              protecting={protectingName}
              protectedBy={protectedByName}
              calmed={seat ? seat.calmedStatuses : isYou ? view.calmedStatuses : []}
              satiety={you?.satiety}
              counts={seat ? seat.statusCounts : isYou ? view.statusCounts : undefined}
              descParams={you ? expoPlanParams(you, names, sectorName) : undefined}
              ofOther={!isYou}
            />
        </CharacterFigure>
      );
    }
    case "equipment": {
      if (part === "art") return <EquipmentSprite view={view} layout={layout} equipment={resolved.equipment} />;
      const description = names.equipmentDescription(resolved.equipment.type);
      return (
        <>
          <div className="inspect-name">
            {description && (
              <p className="sub inspect-description">
                <RichText text={description} />
              </p>
            )}
            {resolved.equipment.broken && (
              <div className="inspect-broken">
                <img src={BROKEN_ICON} alt="" /> {t(($) => $.roomList.broken)}
              </div>
            )}
            <ThingMarks jelly={resolved.equipment.jelly} shield={resolved.equipment.shield} armor={resolved.equipment.armor} maxArmor={resolved.equipment.maxArmor} charges={resolved.equipment.charges} />
            {resolved.equipment.out && <div>{t(($) => (resolved.equipment.type === "ICARUS_COMMAND" ? $.expedition.icarusAway : resolved.equipment.destroyed ? $.patrol.destroyed : $.patrol.out))}</div>}
            {resolved.equipment.song !== undefined && <div>{t(($) => $.jukebox.nowPlaying, { song: names.jukeboxSong(resolved.equipment.song) })}</div>}
          </div>
        </>
      );
    }
    case "item": {
      const ownerId = resolved.item.owner;
      const ownerCharacter: CharacterId | undefined =
        ownerId === undefined
          ? undefined
          : ownerId === view.you.id
            ? view.you.character
            : view.players.find((p) => p.id === ownerId)?.character;
      if (part === "art")
        return (
          <div className="inspect-item">
            <ItemFace label={names.itemLabel(resolved.item)}>
              <ItemIcon className="item-icon" item={resolved.item} view={view} />
            </ItemFace>
            <ItemAttrIcons item={resolved.item} mpPenalty={view.config.heavyMpPenalty} ownerCharacter={ownerCharacter} observer={observer} />
          </div>
        );
      const description = names.itemDescription(resolved.item.type);
      return (
        <>
          {ITEM_TYPES[resolved.item.type]?.notImplemented && <div className="sub inspect-item-name">{t(($) => $.itemAttr.notImplemented)}</div>}
          {description && (
            <p className="sub inspect-description">
              <RichText text={description} />
            </p>
          )}
          {resolved.item.broken && (
            <div className="inspect-broken">
              <img src={BROKEN_ICON} alt="" /> {t(($) => $.roomList.broken)}
            </div>
          )}
          <div className="inspect-consume">
            <ConsumeEffects type={resolved.item.type} view={view} />
          </div>
          {resolved.item.plant && <PlantStates plant={resolved.item.plant} view={view} icons={false} />}
          {resolved.item.drone && <DroneUpgrades upgrades={resolved.item.drone.upgrades} />}
          {resolved.item.builds !== undefined && <BlueprintNeeds builds={resolved.item.builds} />}
        </>
      );
    }
    case "hostile": {
      const { hostile } = resolved;
      if (part === "art") {
        const sprite = hostileSprite(hostile.kind, 3);
        return sprite ? <span className="inspect-hostile" style={sprite} aria-hidden="true" /> : null;
      }
      return (
        <div className="inspect-name">
          <div>{t(($) => $.hostiles.hp, { hp: hostile.hp, max: hostile.maxHp })}</div>
          {/* A Mush vermin: the view says so only to a Mush (owner, 2026-12-08). */}
          {hostile.mush && <div>{t(($) => $.hostiles.mush)}</div>}
        </div>
      );
    }
    case "door":
      if (part === "art") return null;
      return (
        <>
          {resolved.door.broken && (
            <div className="inspect-broken">
              <img src={BROKEN_ICON} alt="" /> {t(($) => $.roomList.broken)}
            </div>
          )}
        </>
      );
  }
}

/** The line under an item's name: its custom name, or a drone's name and serial. */
/** Each Expo Plan status's description values: the action it uses and its sectors, by name (expoPlan.ts). */
function expoPlanParams(you: PlayerView["you"], names: ReturnType<typeof useNames>, sectorName: (sector: string) => string): Record<string, Record<string, string>> {
  const params: Record<string, Record<string, string>> = {};
  for (const skill of EXPO_PLAN_SKILL_IDS) {
    const sectors = you.expoPlans?.[skill];
    if (sectors?.length) params[expoPlanStatus(skill)] = { action: names.action(EXPO_PLAN_SKILLS[skill]), sectors: sectors.map(sectorName).join(", ") };
  }
  return params;
}

function itemSubtitle(item: Extract<Resolved, { kind: "item" }>["item"], names: ReturnType<typeof useNames>): string | undefined {
  return item.drone ? (item.customName ?? names.drone(item.drone.name, item.drone.serial)) : item.customName;
}

/**
 * Your carried items (a second view of the inventory panel's), always one row under a divider at the panel's bottom:
 * one column per slot, so the tiles shrink rather than wrap. Each shows its attribute icons (charges and the rest) like
 * an inventory tile, so they read without inspecting. Tapping one inspects it.
 */
function CarriedRow({ view, target, onSelect }: { view: PlayerView; target: Target; onSelect?: ((target: Target) => void) | undefined }) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const items = [...view.inventory].sort((a, b) => names.itemOf(a).localeCompare(names.itemOf(b), i18n.language));
  const empty = Math.max(0, view.inventorySlots - items.length);
  const columns = items.length + empty;
  if (columns === 0) return null;
  return (
    <ul className="inspect-carried" aria-label={t(($) => $.inventory.title)} style={{ "--slots": columns } as CSSProperties}>
      {items.map((item) => {
        const selected = target.kind === "item" && target.id === item.id;
        const label = names.itemOf(item);
        return (
          <li key={item.id} className="inspect-carried-slot item-attr-host">
            <Hint
              label={<ItemTooltipLabel name={label} type={item.type} view={view} />}
            >
              <button
                type="button"
                aria-label={label}
                aria-pressed={selected}
                className={`item-tile${selected ? " selected" : ""}`}
                onClick={() => onSelect?.({ kind: "item", id: item.id })}
              >
                <ItemFace label={names.itemLabel(item)}>
                  <ItemIcon className="item-icon" item={item} view={view} />
                </ItemFace>
              </button>
            </Hint>
            <ItemAttrIcons item={item} mpPenalty={view.config.heavyMpPenalty} />
          </li>
        );
      })}
      {Array.from({ length: empty }, (_, i) => (
        <li key={`empty-${i}`} className="inspect-carried-slot">
          <span className="item-tile empty">
            <ItemFace>
              <span className="kit-slot big" />
            </ItemFace>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A drone's upgrades (#412), public to anyone who examines it, or "No upgrades". */
function DroneUpgrades({ upgrades }: { upgrades: readonly string[] }) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  if (upgrades.length === 0) return <div className="inspect-drone-upgrades">{t(($) => $.itemAttr.droneNoUpgrades)}</div>;
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(upgrades.map((id) => names.droneUpgrade(id)));
  return <div className="inspect-drone-upgrades">{t(($) => $.itemAttr.droneUpgrades, { upgrades: list })}</div>;
}

/** What a blueprint's recipe consumes (shared/src/blueprints.ts), repeats counted: "Ingredients: Metal Scraps ×4 and Plastic Scraps". */
function BlueprintNeeds({ builds }: { builds: string }) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const needs = BLUEPRINTS[builds]?.needs;
  if (!needs || needs.length === 0) return null;
  const counts = new Map<string, number>();
  for (const type of needs) counts.set(type, (counts.get(type) ?? 0) + 1);
  const parts = [...counts].map(([type, count]) => (count > 1 ? t(($) => $.inventory.stackCount, { item: names.item(type), count }) : names.item(type)));
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(parts);
  return <div className="sub inspect-blueprint-needs">{t(($) => $.itemAttr.blueprintNeeds, { ingredients: list })}</div>;
}

/** The sprite the room draws for this equipment, scaled to the column width (like the item face, sized off `--tile`). */
/**
 * Icons with a count badge and a popover for what only some players see on an item or equipment (the server sends each
 * field only to them): spores on food and green jelly (Mush), shielding (Technicians and Mush). Like the status icons.
 * A docked patrol ship's armor and charges (public to anyone in its bay) come first, the same way.
 */
function ThingMarks({
  jelly,
  shield,
  spores,
  armor,
  maxArmor,
  charges,
}: {
  jelly?: number | undefined;
  shield?: number | undefined;
  spores?: number | undefined;
  armor?: number | undefined;
  maxArmor?: number | undefined;
  charges?: number | undefined;
}) {
  const { t } = useTranslation();
  const ship: ThingMarkIcon[] = [];
  if (armor !== undefined) ship.push({ key: "armor", icon: SHIELD_ICON, count: armor, name: t(($) => $.patrol.armor, { armor, max: maxArmor }), description: "", tags: visibilityPills(PUBLIC) });
  if (charges !== undefined) ship.push({ key: "charges", icon: CHARGES_ICON, count: charges, name: t(($) => $.turret.charges, { charges }), description: "", tags: markPills("charges") });
  const marks = [...ship, ...thingMarkIcons({ jelly, shield, spores }, t)];
  if (marks.length === 0) return null;
  return (
    <ul className="status-icons" aria-label={t(($) => $.itemAttr.label)}>
      {marks.map((mark) => (
        <li key={mark.key} className="status-count">
          <StatusIcon icon={mark.icon} name={mark.name} description={mark.description || undefined} tags={mark.tags}>
            <span aria-hidden="true">{mark.count}</span>
          </StatusIcon>
        </li>
      ))}
    </ul>
  );
}

function EquipmentSprite({ view, layout, equipment }: { view: PlayerView; layout?: ShipLayout; equipment: EquipmentView }) {
  const names = useNames();
  const mapRoom = layout?.rooms.find((r) => r.id === view.you.room);
  const room = mapRoom && roomAsBuilt(mapRoom, view.roomEquipment);
  const entry = [...equipmentByTileKey(room, view.roomEquipment)].find(([, e]) => e.id === equipment.id);
  const tile = room?.tiles[Number(entry?.[0].slice(1))];
  const rawSlice = equipment.type === SUPER_CALC_EQUIPMENT ? "server_active" : tile?.slice;
  const sliceName =
    rawSlice === "auxiliary_terminal_neron" && (view.projects.AUXILIARY_TERMINAL ?? 0) >= PROJECT_COMPLETE
      ? (view.projects.NERON_PROJECT_THREAD ?? 0) >= PROJECT_COMPLETE
        ? "auxiliary_terminal_neron_upgrade_b"
        : "auxiliary_terminal_neron_upgrade_a"
      : rawSlice;
  const slice = sliceName ? layout?.slices[sliceName] : undefined;
  const sheet = slice && layout?.sheets[slice.sheet];
  const url = layout && slice && atlasUrl(layout, slice.sheet);
  const dpr = useDevicePixelRatio();
  const mobile = useMobile();
  if (!tile || !slice || !sheet || !url) return null;
  const { sx, sy } = frameRect(slice, tile.frame);
  const w = slice.width;
  // Scaled up keeping its aspect ratio, but no taller than about a character's portrait (inspect.css), so a tall one (a
  // shower) doesn't push the text far down. At fractional DPR (#697), snap to a whole number of device pixels per art pixel.
  const boxStyle: CSSProperties = { "--ar": w / slice.height } as CSSProperties;
  if (!isIntegerDpr(dpr)) {
    const maxW = mobile ? 145 : 210;
    const maxH = mobile ? 145 : 169;
    const k = Math.max(1, Math.floor(Math.min(maxW / w, maxH / slice.height) * dpr + 1e-3));
    (boxStyle as Record<string, string | number>)["--size"] = `min(var(--tile), ${Number(((k * w) / dpr).toFixed(6))}px)`;
  }
  return (
    <div className="inspect-sprite-box" style={boxStyle}>
      <div
        className="inspect-sprite"
        role="img"
        aria-label={names.equipmentOf(equipment)}
        style={{
          aspectRatio: `${w} / ${slice.height}`,
          backgroundImage: `url(${url})`,
          backgroundSize: `${sheet.width / w}em ${sheet.height / w}em`,
          backgroundPosition: `${-sx / w}em ${-sy / w}em`,
          transform: slice.flipX || slice.flipY ? `scale(${slice.flipX ? -1 : 1}, ${slice.flipY ? -1 : 1})` : undefined,
        }}
      />
    </div>
  );
}
