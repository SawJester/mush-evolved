import { useEffect, useState } from "react";
import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { SubmitError } from "./SubmitError.tsx";
import { useTranslation } from "react-i18next";
import { Dialog } from "@base-ui/react/dialog";
import { useNames } from "../i18n/names.ts";
import { MAX_CHANNEL_NAME_LENGTH, clipName, dayOf, nameRawCap, type Action, type ChannelId, type Plan, type PlanDraft, type PlayerId, type PlayerView, type PrivateChannel, type PrivateChannelId } from "@mush2/shared";
import { FramedDialog } from "./FramedDialog.tsx";
import { PlanCard } from "./PlanCard.tsx";
import { PlanComposer } from "./PlanComposer.tsx";
import { Scroller } from "./Scroller.tsx";
import { Thread } from "./Thread.tsx";
import { HeadTools } from "./itrackieHead.tsx";
import { UnreadChip } from "./UnreadChip.tsx";
import { ThreadRow } from "./ThreadRow.tsx";
import { lastActivity, type Activity } from "./chatTabs.ts";
import { InlineMarkdown } from "./Markdown.tsx";
import { channelLabel, characterLookup } from "./channelLabel.ts";
import { TAB_ICONS, bustIcon, skillIcon, standingSprite } from "../art/assets.ts";
import { Popover } from "@base-ui/react/popover";
import { Menu } from "@base-ui/react/menu";

export interface ChannelHandlers {
  /** These wait for the server's ack (#589): a form stays open, with what was entered, until it comes. */
  onCreate: (name: string, members: PlayerId[]) => Submitted;
  /** No form to keep: a refusal is an error notice (GameView). */
  onInvite: (channel: PrivateChannelId, player: string) => void;
  onRename: (channel: PrivateChannelId, name: string) => Submitted;
  onLeave: (channel: PrivateChannelId) => void;
  onPostPlan?: (plan: PlanDraft) => Submitted;
  onPlanAction?: (action: Action) => void;
}

/**
 * The Private tab, like the Threads tab: a list of your channels (`ThreadRow`s: one row per slot in use, then a "New channel" row
 * per free slot, then any tapped through Radio Piracy), or one open channel with its members and thread. The open
 * channel's name, the way back, and its ⋯ menu (`ChannelMenu`) sit in the iTrackie's title row; the menu's Plan swaps
 * the messages for the channel's plan, and the way back returns from the plan to the messages first. Every channel
 * stays mounted, hidden with CSS, so each keeps its own draft. Without the handlers (a read-only view) there is
 * nothing to leave, invite or create.
 */
/** A channel as the view lists it: one read through a Radio Piracy hack is marked `tapped`. */
type ViewChannel = PlayerView["privateChannels"][number];

/** What an open channel shows: its messages, or its plan (opened from the channel's ⋯ menu). */
export type ChannelPane = "messages" | "plan";

/** The channel's plan to show: its open one, else its latest. */
export function planFor(view: PlayerView, channelId: PrivateChannelId): Plan | undefined {
  const list = view.plans.filter((p) => p.channel === channelId);
  return list.find((p) => p.status === "open") ?? list.at(-1);
}

/** You can post a new plan here: you opened the channel, planning isn't closed, and none is open. */
function canPostPlan(view: PlayerView, c: PrivateChannel, plan: Plan | undefined): boolean {
  return (
    view.you.id === c.createdBy &&
    !c.planningClosed &&
    plan?.status !== "open" &&
    view.chatChannels.includes(c.id) &&
    view.phase === "playing" &&
    !view.preselection
  );
}

export function PrivateChannels({
  view,
  active = true,
  open,
  onOpen,
  pane,
  onPane,
  composing,
  onComposing,
  onChat,
  onToggle,
  onCreate,
  onPostPlan,
  onPlanAction,
}: {
  view: PlayerView;
  /** The Private tab is on screen: the open channel tracks the oldest unread for the unread bar (#400). */
  active?: boolean;
  /** The open channel, or null for the list. */
  open: PrivateChannelId | null;
  onOpen: (id: PrivateChannelId | null) => void;
  /** The open channel's pane; the plan shows only while the channel has one. */
  pane: ChannelPane;
  onPane: (pane: ChannelPane) => void;
  /** The plan composer is open (from the ⋯ menu, or the plan card's New plan). */
  composing: boolean;
  onComposing: (open: boolean) => void;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
} & Partial<ChannelHandlers>) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  // Channel ids that existed when you last created one, so the new one can be opened once the server's view has it.
  const [pendingPick, setPendingPick] = useState<ReadonlySet<PrivateChannelId> | null>(null);
  // A channel left (or deleted) while open is gone from the view: back to the list.
  const current = view.privateChannels.find((c) => c.id === open);
  // Channels read through a Radio Piracy hack (`tapped`) take no slot and can't be left or invited to.
  const mine = view.privateChannels.filter((c) => !c.tapped);
  const tapped = view.privateChannels.filter((c) => c.tapped);
  // Opening a channel needs global chat's access: an iTrackie, or Luyten-Ceti's brain probes (createChannel).
  const canCreate = view.chatChannels.includes("global");
  // A modifier can lower the limit below the channels you're already in; those still get a row.
  const free = Math.max(0, view.channelLimit - mine.length);

  useEffect(() => {
    if (!pendingPick) return;
    const made = view.privateChannels.find((c) => c.createdBy === view.you.id && !pendingPick.has(c.id));
    if (!made) return;
    setPendingPick(null);
    onOpen(made.id);
  }, [pendingPick, view.privateChannels, view.you.id, onOpen]);

  // When each channel was last posted in: its newest message in the view (the view holds each channel's latest page).
  const last = lastActivity(view.chat);
  const when = (activity: Activity | undefined) => {
    if (activity === undefined) return undefined;
    const { day, cycleOfDay } = dayOf({ cycle: activity.cycle, config: view.config });
    return t(($) => $.itrackie.cycleDivider, { day, cycle: cycleOfDay });
  };

  const characterOf = characterLookup(view);
  const row = (c: ViewChannel) => (
    <ThreadRow
      key={c.id}
      icon={c.tapped ? skillIcon("radio_piracy") : TAB_ICONS.private}
      iconAlt={c.tapped ? t(($) => $.actions.radioPiracy) : ""}
      iconButton
      stacked
      when={when(last.get(c.id))}
      name={<InlineMarkdown text={channelLabel(t, c, characterOf)} />}
      detail={t(($) => $.itrackie.threads.messages, { count: view.chatCounts[c.id] ?? 0 })}
      unread={<UnreadChip channel={c.id} total={view.chatCounts[c.id] ?? 0} unheard={view.chatUnheard?.[c.id]} mentions={view.you.mentions[c.id]} />}
      onOpen={() => onOpen(c.id)}
    />
  );

  return (
    <>
      <div className="threads-list" hidden={!!current}>
        <Scroller items={view.privateChannels.length} top>
          {view.privateChannels.length === 0 && <p className="sub channel-empty">{t(($) => $.channels.empty)}</p>}
          {(view.privateChannels.length > 0 || free > 0) && (
            <ul className="thread-rows" aria-label={t(($) => $.channels.list)}>
              {mine.map(row)}
              {Array.from({ length: free }, (_, i) => (
                <ThreadRow
                  key={`free-${i}`}
                  icon={TAB_ICONS.newChannel}
                  iconButton
                  name={canCreate ? t(($) => $.channels.newSlot) : t(($) => $.channels.newSlotNeedsITrackie)}
                  disabled={!onCreate || !canCreate}
                  onOpen={() => setCreating(true)}
                />
              ))}
              {tapped.map(row)}
            </ul>
          )}
        </Scroller>
      </div>
      {/* One block per channel, hidden with CSS, so each keeps its own draft. */}
      {view.privateChannels.map((c) => {
        const plan = planFor(view, c.id);
        const canPost = !!onPostPlan && canPostPlan(view, c, plan);
        const planShown = pane === "plan" && !!plan;
        return (
          <div key={c.id} className="feature" hidden={c.id !== current?.id}>
            {/* In the iTrackie's header while this channel is on screen, before the page bar (itrackieHead.tsx). */}
            <HeadTools active={active && c.id === current?.id}>
              <ChannelMembers view={view} members={c.members} />
            </HeadTools>
            <div className="plan-pane" hidden={!planShown}>
              {plan && <PlanCard view={view} plan={plan} onAction={onPlanAction} onNewPlan={canPost ? () => onComposing(true) : undefined} />}
            </div>
            <div className="plan-messages-pane" hidden={planShown}>
              <Thread
                view={view}
                channel={c.id}
                placeholder={t(($) => $.channels.messagePlaceholder, { name: channelLabel(t, c, characterOf) })}
                onSend={(text, as) => onChat(c.id, text, as)}
                onToggle={onToggle}
                active={active && c.id === current?.id && !planShown}
              />
            </div>
          </div>
        );
      })}
      <ChannelDialog
        mode="create"
        view={view}
        open={creating}
        candidates={view.players.filter((p) => p.alive).map((p) => p.id)}
        onOpenChange={setCreating}
        onSubmit={(name, members) => {
          // Open the new channel once the view has it; the ack comes just before that view.
          const before = new Set(view.privateChannels.map((c) => c.id));
          const submitted = onCreate?.(name, members);
          if (!submitted) setPendingPick(before);
          else
            void submitted.then((outcome) => {
              if (outcome.ok) setPendingPick(before);
            });
          return submitted;
        }}
      />
      {current && onPostPlan && (
        <PlanComposer
          view={view}
          channel={current}
          open={composing}
          onOpenChange={onComposing}
          onPost={onPostPlan}
          onPosted={() => onPane("plan")}
        />
      )}
    </>
  );
}

/**
 * An open channel's members as a row of character busts, each named in a popover opened on hover or a tap (as the
 * status icons are) and to screen readers by its label.
 */
function ChannelMembers({ view, members }: { view: PlayerView; members: PlayerId[] }) {
  const { t } = useTranslation();
  const names = useNames();
  const characterOf = (id: PlayerId) => (id === view.you.id ? view.you : view.players.find((p) => p.id === id))?.character;
  return (
    <ul className="channel-members" aria-label={t(($) => $.channels.membersList)}>
      {members.map((id) => {
        const character = characterOf(id);
        const name = character ? names.character(character) : id;
        return (
          <li key={id}>
            <Popover.Root>
              <Popover.Trigger openOnHover delay={200} className="channel-member" aria-label={name}>
                <img src={bustIcon(character)} alt="" />
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Positioner sideOffset={6}>
                  <Popover.Popup className="tooltip">{name}</Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The open channel's ⋯ menu, at the right of the iTrackie's title row; only the way back stays outside it. Plan (or
 * New plan, for the channel's creator while it has none to show), Invite, Mark all read and Leave. A tapped channel
 * (Radio Piracy) has no Invite or Leave; Invite shows only while someone alive is left to invite. Renders nothing
 * when the menu would be empty.
 */
export function ChannelMenu({
  view,
  channel,
  pane,
  onPane,
  onCompose,
  onInvite,
  onRename,
  onLeave,
  canPlan,
  onMarkRead,
  onExport,
}: {
  view: PlayerView;
  channel: ViewChannel;
  pane: ChannelPane;
  onPane: (pane: ChannelPane) => void;
  onCompose: () => void;
  /** Plans can be posted from here (not a read-only view). */
  canPlan: boolean;
  /** Absent while there is nothing unread on the tab. */
  onMarkRead?: (() => void) | undefined;
  /** Export as PDF (#701); absent while the channel has nothing to export, and in a replay. */
  onExport?: (() => void) | undefined;
} & Partial<Pick<ChannelHandlers, "onInvite" | "onRename" | "onLeave">>) {
  const { t } = useTranslation();
  const [inviting, setInviting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const plan = planFor(view, channel.id);
  const showPlan = !!plan && pane !== "plan";
  const newPlan = !plan && canPlan && !channel.tapped && canPostPlan(view, channel, plan);
  const invitable = channel.tapped ? [] : view.players.filter((p) => p.alive && !channel.members.includes(p.id));
  const invite = !!onInvite && invitable.length > 0;
  const rename = !!onRename && !channel.tapped && view.phase === "playing" && view.you.alive && view.you.id === channel.createdBy;
  const leave = !!onLeave && !channel.tapped;
  if (!showPlan && !newPlan && !invite && !rename && !onMarkRead && !onExport && !leave) return null;
  const item = (label: string, onClick: () => void, icon?: string) => (
    <Menu.Item nativeButton render={<button type="button" />} onClick={onClick}>
      {icon && <img className="menu-item-icon" src={icon} alt="" />}
      {label}
    </Menu.Item>
  );
  return (
    <>
      <Menu.Root>
        <Menu.Trigger className="channel-menu-button icon-regular" aria-label={t(($) => $.channels.menu)}>
          ⋯
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="end" className="message-menu-positioner">
            <Menu.Popup className="menu-popup">
              {showPlan && item(t(($) => $.plans.planTab), () => onPane("plan"))}
              {newPlan && item(t(($) => $.plans.newPlan), onCompose)}
              {invite && item(t(($) => $.channels.invite), () => setInviting(true), TAB_ICONS.invite)}
              {rename && item(t(($) => $.channels.rename), () => setRenaming(true))}
              {onMarkRead && item(t(($) => $.itrackie.markRead), onMarkRead)}
              {onExport && item(t(($) => $.itrackie.exportPdf), onExport)}
              {leave && item(t(($) => $.channels.leave), () => onLeave?.(channel.id))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <ChannelDialog
        mode="invite"
        view={view}
        open={inviting}
        candidates={invitable.map((p) => p.id)}
        onOpenChange={setInviting}
        onSubmit={(_, members) => {
          for (const m of members) onInvite?.(channel.id, m);
        }}
      />
      {rename && (
        <RenameChannelDialog
          open={renaming}
          currentName={channel.name}
          onOpenChange={setRenaming}
          onSubmit={(name) => onRename?.(channel.id, name)}
        />
      )}
    </>
  );
}

function RenameChannelDialog({
  open,
  currentName,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  currentName: string;
  onOpenChange: (open: boolean) => void;
  /** Closes the dialog once the server acks it (#589). */
  onSubmit: (name: string) => Submitted;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(currentName);
  const saving = useSubmitState();
  const { clear } = saving;

  useEffect(() => {
    if (open) {
      setName(currentName);
      clear();
    }
  }, [open, currentName, clear]);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <FramedDialog heading={t(($) => $.channels.renameTitle)} closeLabel={t(($) => $.channels.close)}>
        <form
          className="channel-create-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!saving.pending) saving.run(onSubmit(name), () => onOpenChange(false));
          }}
        >
          <label className="field channel-create-name">
            <span className="field-label">{t(($) => $.channels.renameLabel)}</span>
            <input value={name} onChange={(e) => setName(clipName(e.target.value, MAX_CHANNEL_NAME_LENGTH))} maxLength={nameRawCap(MAX_CHANNEL_NAME_LENGTH)} placeholder={t(($) => $.channels.namePlaceholder)} autoFocus />
          </label>
          <SubmitError failure={saving.failure} />
          <button type="submit" className="big" disabled={saving.pending}>
            {t(($) => $.channels.renameSubmit)}
          </button>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}

/**
 * One dialog for both flows: "create" asks for a name and picks who starts in the channel; "invite" only picks who to
 * add to the open one. Players whose channels are full (`channelsFull`) show greyed out with the reason; anyone who
 * fills up between the view and the server is skipped by the server, as a refused invite would be.
 */
function ChannelDialog({
  mode,
  view,
  open,
  candidates,
  onOpenChange,
  onSubmit,
}: {
  mode: "create" | "invite";
  view: PlayerView;
  open: boolean;
  candidates: PlayerId[];
  onOpenChange: (open: boolean) => void;
  /** Create waits for the server's ack (#589), keeping the form until it comes; invites close at once. */
  onSubmit: (name: string, members: PlayerId[]) => Submitted;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const [name, setName] = useState("");
  const [members, setMembers] = useState<PlayerId[]>([]);
  const submitting = useSubmitState();
  const creating = mode === "create";
  const choices = view.players.filter((p) => candidates.includes(p.id));
  const reset = () => {
    setName("");
    setMembers([]);
    submitting.clear();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <FramedDialog heading={t(($) => (creating ? $.channels.createTitle : $.channels.inviteTitle))} closeLabel={t(($) => $.channels.close)}>
        <form
          className="channel-create-form"
          onSubmit={(e) => {
            e.preventDefault();
            if ((!creating && members.length === 0) || submitting.pending) return;
            // Drop anyone who died, joined or filled up while the dialog was open.
            submitting.run(onSubmit(name, members.filter((m) => choices.some((p) => p.id === m && !p.channelsFull))), () => {
              reset();
              onOpenChange(false);
            });
          }}
        >
          {creating && (
            <label className="field channel-create-name">
              <span className="field-label">{t(($) => $.channels.nameLabel)}</span>
              <input value={name} onChange={(e) => setName(clipName(e.target.value, MAX_CHANNEL_NAME_LENGTH))} maxLength={nameRawCap(MAX_CHANNEL_NAME_LENGTH)} placeholder={t(($) => $.channels.namePlaceholder)} />
            </label>
          )}
          <fieldset className="field channel-picker-field">
            <legend className="field-label">{t(($) => (creating ? $.channels.membersLabel : $.channels.inviteLabel))}</legend>
            {choices.length === 0 && <p className="sub">{t(($) => $.channels.noOne)}</p>}
            <div className="channel-picker">
              {choices.map((p) => {
                const on = members.includes(p.id);
                // Full players stay listed but can't be picked; the reason opens on hover or tap (#515).
                if (p.channelsFull) return <FullPick key={p.id} character={p.character} />;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="pick-tile channel-pick"
                    aria-pressed={on}
                    onClick={() => setMembers((ms) => (on ? ms.filter((m) => m !== p.id) : [...ms, p.id]))}
                  >
                    <span style={standingSprite(p.character, 1)} aria-hidden="true" />
                    <span className="channel-pick-name">{names.characterGiven(p.character)}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <SubmitError failure={submitting.failure} />
          <button type="submit" className="big" disabled={(!creating && members.length === 0) || submitting.pending}>
            {t(($) => (creating ? $.channels.create : $.channels.invite))}
          </button>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}

/** A greyed-out tile for a player whose channels are full, with the reason on hover, focus or tap. */
function FullPick({ character }: { character: PlayerView["players"][number]["character"] }) {
  const { t } = useTranslation();
  const names = useNames();
  const name = names.characterGiven(character);
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        delay={200}
        className="pick-tile channel-pick"
        aria-disabled="true"
        aria-label={t(($) => $.channels.fullPick, { name })}
        render={<button type="button" />}
      >
        <span style={standingSprite(character, 1)} aria-hidden="true" />
        <span className="channel-pick-name">{name}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6}>
          <Popover.Popup className="tooltip resource-card status-card">{t(($) => $.channels.full)}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
