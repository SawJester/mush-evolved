// One signal's conversation (docs/plans/archive/signals.md), opened from the Signals tab (Signals.tsx): the name and time left
// with a back button at the top right, the audio wave, then one feed that reads like global chat (owner, 2026-11-16:
// cycle dividers, the officer's sprite and name on the left, the signal's icon and name on the right), starting at the
// bottom, with the options under its last line in the same scroll area.
//
// The other side's answers are paced for show only (owner, 2026-11-16): the server records them at once, but a reply
// that arrives while the conversation is open waits 3 s ("incoming…"), then types out with the wave moving, and the
// options come back once it has finished. Tapping the feed shows the message whole; the wait can't be skipped. What is
// already in the feed when the conversation opens is shown whole, so a reload or a new officer reads the history at once.
// Every option is from view.actions (`contact_signal`, `close_deal`, `refuse_signal`, `decode_rebel`); a deal without
// one is drawn disabled with the reason the rules give (`blocked`). A rebel base's message is garbled (garble.ts) by the
// progress it was said at, so each decode reads clearer, and the whole message comes through at 100%.

import { Popover } from "@base-ui/react/popover";
import { type Action, type ActionOption, characterName, characterUsername, type FeedEntry as SignalFeedEntry, isActiveSignal, type PlayerView, type SharedTrade, type SignalView } from "@mush2/shared";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { bustIcon, FACTION_ICONS, itemIcon, REBEL_BASE_ICONS, SHIP_RESOURCE_ICONS, TAB_ICONS } from "../art/assets.ts";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { useNames } from "../i18n/names.ts";
import { ActionButton } from "./ActionButton.tsx";
import { ActionLabel } from "./ActionLabel.tsx";
import { AudioWave } from "./AudioWave.tsx";
import { UnavailableButton } from "./CommandTerminal.tsx";
import { useDialogBack } from "./backButton.ts";
import { CycleDivider } from "./CycleDivider.tsx";
import { DoublePressButton } from "./DoublePress.tsx";
import { CrewAvatar, FeedEntry, InfoMarker } from "./FeedEntry.tsx";
import { garble } from "./garble.ts";
import { Hint } from "./IconButton.tsx";
import { ItemFace } from "./ItemFace.tsx";
import { Scroller } from "./Scroller.tsx";
import { SignalIcon, useSignalCaption, useSignalName } from "./Signals.tsx";
import { SkillIcon } from "./SkillIcon.tsx";
import { nextPlayback, type Playback, skipPlayback } from "./signalPlayback.ts";

type Deal = NonNullable<SignalView["merchant"]>["deals"][number];
type Asset = Deal["give"][number] | Deal["receive"][number];
type Side = "give" | "receive";

interface Props {
  signal: SignalView;
  terminalId: string;
  view: PlayerView;
  onAction: (action: Action) => void;
  /** Posts a contacted merchant's deals to the Comms feature (sharedTrades.ts); none in the design kit. */
  onShareTrade?: ((signal: string) => void) | undefined;
  onBack: () => void;
}

export function SignalConversation({ signal, terminalId, view, onAction, onShareTrade, onBack }: Props) {
  const { t } = useTranslation();
  const name = useSignalName(signal);
  useDialogBack(onBack);
  const caption = useSignalCaption();
  const text = useFeedText(signal);
  const texts = signal.feed.map(text);
  const [playback, setPlayback] = useState<Playback>(() => ({ shown: signal.feed.length, phase: "idle", chars: 0 }));

  // Drives the playback: one step now, or after the reply delay, or after one character.
  const step = nextPlayback(playback, signal.feed, texts);
  const stepRef = useRef(step);
  stepRef.current = step;
  const stepKey = step && `${step.next.shown}:${step.next.phase}:${step.next.chars}:${step.after}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the step is read through a ref; its key says when it changed.
  useEffect(() => {
    const next = stepRef.current;
    if (!next) return;
    const timer = setTimeout(() => setPlayback(next.next), next.after);
    return () => clearTimeout(timer);
  }, [stepKey]);

  const skip = () => setPlayback(skipPlayback);
  const pending = playback.shown < signal.feed.length;
  const visible = signal.feed.slice(0, playback.shown);
  const current = playback.phase === "typing" ? signal.feed[playback.shown] : undefined;
  const waiting = playback.phase === "waiting" ? signal.feed[playback.shown] : undefined;
  const cycles = view.config.cyclesPerDay;
  // The cycle of the row before index `i` of what is drawn (visible lines, then the one typing or waiting).
  const cycleBefore = (i: number) => (i === 0 ? undefined : signal.feed[i - 1]?.at);

  const rebelBase = signal.rebel?.base;
  const rebelEffect = rebelBase ? t(($) => $.comms.rebels[rebelBase].effect) : undefined;

  return (
    <section className="signal-conversation" aria-label={name}>
      <header className="signal-head">
        {rebelBase && rebelEffect && (
          // The base's art, with what reaching it does in a tooltip (the old Rebel bases tab's card).
          <Hint label={rebelEffect}>
            <button type="button" className="rebel-icon-button signal-head-art" aria-label={rebelEffect}>
              <img src={REBEL_BASE_ICONS[rebelBase]} alt="" />
            </button>
          </Hint>
        )}
        <div className="signal-head-text">
          <strong>{name}</strong>
          <span className="sub">{caption(signal, view.cycle)}</span>
        </div>
        <button type="button" className="signal-back" onClick={onBack}>
          {t(($) => $.signals.back)}
        </button>
      </header>
      <AudioWave
        speaking={playback.phase === "typing" && current?.from === "signal"}
        text={texts[playback.shown]}
        cursor={Math.max(0, playback.chars - 1)}
      />
      {/* Sticks to the bottom as lines arrive and type out, like global chat (Scroller). */}
      <Scroller items={playback.shown} scrollKey={`${playback.phase}:${playback.chars}`}>
        {/* A log, so a screen reader hears each line once, whole (the typing is aria-hidden). Tapping it, or Enter or
            Space on it, shows a reply that is typing out whole. */}
        <ol
          className="feed chat-feed signal-feed"
          role="log"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs a tab stop to scroll by keyboard, and it is the skip.
          tabIndex={0}
          aria-label={t(($) => $.signals.feedLabel)}
          onClick={skip}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") skip();
          }}
        >
          {visible.map((e, i) => (
            <Fragment key={i}>
              {cycleBefore(i) !== e.at && <CycleDivider cycle={e.at} cyclesPerDay={cycles} />}
              <FeedLine entry={e} signal={signal} name={name} text={texts[i]!} />
            </Fragment>
          ))}
          {(current ?? waiting) && cycleBefore(playback.shown) !== (current ?? waiting)!.at && (
            <CycleDivider cycle={(current ?? waiting)!.at} cyclesPerDay={cycles} />
          )}
          {current && (
            <FeedLine
              key={playback.shown}
              entry={current}
              signal={signal}
              name={name}
              text={texts[playback.shown]!}
              typed={Array.from(texts[playback.shown]!).slice(0, playback.chars).join("")}
            />
          )}
          {waiting && (
            <FeedEntry className="entry-signal signal-incoming" marker={<SignalIcon kind={signal.kind} />} name={<strong>{name}</strong>} at={undefined}>
              <span aria-hidden="true">{t(($) => $.signals.incoming)}</span>
            </FeedEntry>
          )}
        </ol>
        {/* The options scroll with the feed, under its last line, once the reply has finished. */}
        {!pending && <SignalOptions signal={signal} terminalId={terminalId} view={view} onAction={onAction} onShareTrade={onShareTrade} />}
      </Scroller>
    </section>
  );
}

/**
 * One line of the feed, drawn as a global chat message: the officer with their sprite and username on the left, the
 * signal with its kind's icon and name on the right, a system line ("Signal lost") with the info icon. `typed`: the
 * part typed out so far, while it types; a screen reader gets the whole line at once.
 */
function FeedLine({ entry, signal, name, text, typed }: { entry: SignalFeedEntry; signal: SignalView; name: string; text: string; typed?: string }) {
  const body =
    typed === undefined ? (
      text
    ) : (
      <>
        <span aria-hidden="true">{typed}</span>
        <span className="sr-only">{text}</span>
      </>
    );
  if (entry.from === "officer")
    return (
      <FeedEntry layout="speech" marker={<CrewAvatar character={entry.officer} />} name={<strong>{characterUsername(entry.officer ?? "")}</strong>} at={undefined}>
        {body}
      </FeedEntry>
    );
  if (entry.from === "signal")
    return (
      <FeedEntry className="entry-signal" marker={<SignalIcon kind={signal.kind} />} name={<strong>{name}</strong>} at={undefined}>
        {body}
      </FeedEntry>
    );
  return (
    <FeedEntry marker={<InfoMarker />} at={undefined}>
      {body}
    </FeedEntry>
  );
}

/**
 * A feed entry as text in the viewer's language. The officer's deal line names the deal's terms from the signal; a
 * rebel base's message is garbled by the progress it was said at.
 */
function useFeedText(signal: SignalView): (e: SignalFeedEntry) => string {
  const { t } = useTranslation();
  const terms = useDealTerms();
  return (e) => {
    const deal = e.key === "signals.officer.deal" && typeof e.params?.deal === "number" ? signal.merchant?.deals[e.params.deal] : undefined;
    if (deal) return t(($) => $.signals.officer.deal, terms(deal));
    const text = t(dynamicKey(e.key), { ...e.params, defaultValue: "" });
    if (signal.rebel && e.from === "signal" && typeof e.params?.progress === "number") return garble(text, e.params.progress, signal.rebel.base);
    return text;
  };
}

/** One side's asset in the viewer's language ("2 inactive crew members", "3 × Fuel capsule"). A project paid is one the officer picks; one received is random. */
function useAssetText(): (a: Asset, side: Side) => string {
  const { t } = useTranslation();
  const names = useNames();
  return (a, side) => {
    switch (a.kind) {
      case "item":
        return t(($) => $.comms.merchants.item, { count: a.count, item: names.item(a.item) });
      case "crew":
        return t(($) => $.comms.merchants.crew, { count: a.count });
      case "character":
        return t(($) => $.comms.merchants.character, { name: characterName(a.character) });
      case "project":
        return side === "give" ? t(($) => $.comms.merchants.giveProject, { count: a.count }) : t(($) => $.comms.merchants.receiveProject, { count: a.count });
      case "pilgred":
        return t(($) => $.comms.merchants.pilgred);
      case "oxygen":
        return t(($) => $.comms.merchants.oxygen, { count: a.count });
      case "fuel":
        return t(($) => $.comms.merchants.fuel, { count: a.count });
    }
  };
}

/** A deal's two sides as lists in the viewer's language, for the officer's deal line and each side's caption. */
function useDealTerms(): (deal: Pick<Deal, "give" | "receive">) => { give: string; receive: string } {
  const { i18n } = useTranslation();
  const asset = useAssetText();
  const list = (parts: string[]) => new Intl.ListFormat(i18n.language, { type: "unit" }).format(parts);
  return (deal) => ({ give: list(deal.give.map((a) => asset(a, "give"))), receive: list(deal.receive.map((a) => asset(a, "receive"))) });
}

/**
 * The options at the signal's current step: Contact; or each deal and No deal!; or Decode for a rebel base; or nothing
 * once it has ended.
 */
function SignalOptions({ signal, terminalId, view, onAction, onShareTrade }: Omit<Props, "onBack">) {
  if (!isActiveSignal(signal)) return <SignalOver />;
  if (signal.rebel) return <RebelOptions signal={signal} terminalId={terminalId} view={view} onAction={onAction} />;
  return <MerchantOptions signal={signal} terminalId={terminalId} view={view} onAction={onAction} onShareTrade={onShareTrade} />;
}

function SignalOver() {
  const { t } = useTranslation();
  return <p className="sub signal-over">{t(($) => $.signals.over)}</p>;
}

/** A rebel base's one option: Decode, or a greyed-out Decode saying why (no link, or anything else the rules refuse). */
function RebelOptions({ signal, terminalId, view, onAction }: Omit<Props, "onBack">) {
  const { t } = useTranslation();
  const base = signal.rebel!.base;
  const decode = view.actions.find(({ action: a }) => a.type === "decode_rebel" && a.equipment === terminalId && a.base === base);
  return (
    <div className="signal-options" role="group" aria-label={t(($) => $.signals.optionsLabel)}>
      {decode ? (
        <ActionButton view={view} option={decode} onAction={onAction}>
          <ActionLabel text={t(($) => $.actions.decodeRebel)} cost={decode.cost} chance={decode.chance} />
        </ActionButton>
      ) : (
        <UnavailableButton big={false} reason={view.comms.linked ? t(($) => $.signals.decodeBlocked) : t(($) => $.signals.decodeUnavailable)} ap={view.config.rebelAp}>
          {t(($) => $.actions.decodeRebel)}
        </UnavailableButton>
      )}
    </div>
  );
}

/** A merchant's options: Contact; then each deal and No deal!. */
function MerchantOptions({ signal, terminalId, view, onAction, onShareTrade }: Omit<Props, "onBack">) {
  const { t } = useTranslation();
  const names = useNames();
  const find = (type: "contact_signal" | "refuse_signal"): ActionOption | undefined =>
    view.actions.find(({ action: a }) => a.type === type && a.equipment === terminalId && a.signal === signal.id);
  const dealOption = (deal: number): ActionOption | undefined =>
    view.actions.find(({ action: a }) => a.type === "close_deal" && a.equipment === terminalId && a.signal === signal.id && a.deal === deal);
  // The finished projects the officer picks for a deal that takes some (TECHNO_REWRITE), by deal; the rules' offer
  // (the first ones a merchant can take) until changed.
  const [picks, setPicks] = useState<Record<number, string[]>>({});
  const contact = find("contact_signal");
  const refuse = find("refuse_signal");
  const contacted = signal.feed.length > 0;
  const reason = (deal: Deal) => {
    switch (deal.blocked) {
      case "skill":
        return t(($) => $.comms.merchants.blocked.skill, { skill: names.skill(deal.skill ?? "") });
      case "item": {
        const item = deal.give.find((a) => a.kind === "item");
        return t(($) => $.comms.merchants.blocked.item, { item: item?.kind === "item" ? names.item(item.item) : "" });
      }
      case "character": {
        const who = deal.give.find((a) => a.kind === "character");
        return t(($) => $.comms.merchants.blocked.character, { name: who?.kind === "character" ? characterName(who.character) : "" });
      }
      case "crew":
      case "oxygen":
      case "fuel":
      case "project":
      case "pilgred": {
        const blocked = deal.blocked;
        return t(($) => $.comms.merchants.blocked[blocked]);
      }
      default:
        return t(($) => $.comms.merchants.unavailable);
    }
  };
  return (
    <div className="signal-options" role="group" aria-label={t(($) => $.signals.optionsLabel)}>
      {contact && (
        <ActionButton view={view} option={contact} onAction={onAction}>
          <ActionLabel text={t(($) => $.actions.contactSignal)} cost={contact.cost} chance={contact.chance} />
        </ActionButton>
      )}
      {contacted && signal.merchant && (
        <DealList
          deals={signal.merchant.deals}
          action={(deal, i) => {
            const offer = dealOption(i);
            const offered = offer?.action.type === "close_deal" ? offer.action.projects : undefined;
            const picked = offered && (picks[i] ?? offered);
            const close = offer && picked && offer.action.type === "close_deal" ? { ...offer, action: { ...offer.action, projects: picked } } : offer;
            return (
              <>
                {close ? (
                  <ActionButton view={view} option={close} onAction={onAction}>
                    <ActionLabel text={t(($) => $.signals.deal)} cost={close.cost} chance={close.chance} />
                  </ActionButton>
                ) : (
                  <UnavailableButton big={false} reason={reason(deal)} ap={view.config.merchantDealAp}>
                    {t(($) => $.signals.deal)}
                  </UnavailableButton>
                )}
                {picked && (
                  <ProjectPicks
                    picked={picked}
                    choices={signal.merchant!.projects ?? []}
                    onChange={(next) => setPicks((all) => ({ ...all, [i]: next }))}
                  />
                )}
              </>
            );
          }}
        />
      )}
      {contacted && signal.merchant && onShareTrade && <TradeShareButton view={view} onShare={() => onShareTrade(signal.id)} />}
      {refuse && (
        <ActionButton view={view} option={refuse} onAction={onAction} className="signal-refuse">
          <ActionLabel text={t(($) => $.actions.refuseSignal)} cost={refuse.cost} chance={refuse.chance} />
        </ActionButton>
      )}
    </div>
  );
}

/** A deal as a list draws it: a share's (in chat) has no `blocked`, so its skill icon is never dimmed. */
type ListedDeal = SharedTrade["deals"][number] & { blocked?: Deal["blocked"] };

/**
 * A merchant's deals under one pair of headings, one row each: what you give ⇄ what you get, and the skill it needs.
 * `action` fills each row's last column and what goes under it (the terminal's Deal! button and project picks);
 * without it there is no button column (a trade share in chat, chatShares.tsx).
 */
export function DealList({ deals, action }: { deals: readonly ListedDeal[]; action?: (deal: Deal, i: number) => ReactNode }) {
  const { t } = useTranslation();
  const names = useNames();
  const asset = useAssetText();
  const terms = useDealTerms();
  return (
    <div className="signal-deals" data-bare={action ? undefined : ""}>
      {/* The two sides' headings, once, over their columns; each side also says it to a screen reader. */}
      <div className="signal-deal-headings" aria-hidden="true">
        <span>{t(($) => $.comms.merchants.give)}</span>
        <span />
        <span>{t(($) => $.comms.merchants.receive)}</span>
      </div>
      <ol aria-label={t(($) => $.comms.merchants.dealsLabel)}>
        {deals.map((deal, i) => {
          // The skill's icon is lit up when someone in the officer's room has it, dimmed when nobody does: the rules' `blocked` says so.
          const met = deal.blocked !== "skill";
          const sideText = terms(deal);
          return (
            <li key={i} className="signal-deal">
              <DealSide label={t(($) => $.comms.merchants.give)} side="give" assets={deal.give} text={asset} caption={sideText.give} />
              <span className="signal-deal-arrow" aria-hidden="true">
                ⇄
              </span>
              <DealSide label={t(($) => $.comms.merchants.receive)} side="receive" assets={deal.receive} text={asset} caption={sideText.receive} />
              {deal.skill ? (
                <Hint label={<span className="skill-name">{names.skill(deal.skill)}</span>}>
                  <SkillIcon
                    skill={deal.skill}
                    lit={met}
                    alt={met ? names.skill(deal.skill) : t(($) => $.comms.merchants.blocked.skill, { skill: names.skill(deal.skill) })}
                  />
                </Hint>
              ) : (
                <span />
              )}
              {action?.(deal as Deal, i)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Share deals, under a contacted merchant's deals: posts them to the Comms feature in a double press (there is no
 * form), or a disabled button saying why while you can't (no iTrackie, no Comms Officer access), as NERON's core's.
 */
function TradeShareButton({ view, onShare }: { view: PlayerView; onShare: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="project-share-actions">
      {view.canShareTrades ? (
        <DoublePressButton onPress={onShare}>{t(($) => $.comms.merchants.share)}</DoublePressButton>
      ) : (
        <Popover.Root>
          <Popover.Trigger openOnHover delay={200} className="action-disabled" aria-disabled="true" render={<button type="button" />}>
            {t(($) => $.comms.merchants.share)}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner sideOffset={6}>
              <Popover.Popup className="tooltip">{t(($) => $.errors.trade_share_forbidden)}</Popover.Popup>
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  );
}

/**
 * The finished projects to give for a deal that takes some (TECHNO_REWRITE; owner, 2026-11-16): one drop-down per
 * project, each listing the projects a merchant can take that no other drop-down holds. The rules check the pick.
 */
function ProjectPicks({ picked, choices, onChange }: { picked: string[]; choices: string[]; onChange: (next: string[]) => void }) {
  const { t } = useTranslation();
  const names = useNames();
  return (
    <div className="signal-deal-picks">
      {picked.map((current, n) => (
        <label key={n} className="field">
          <span className="field-label">{t(($) => $.comms.merchants.pickProject, { n: n + 1 })}</span>
          <select value={current} onChange={(e) => onChange(picked.map((p, m) => (m === n ? e.target.value : p)))}>
            {choices
              .filter((id) => id === current || !picked.includes(id))
              .map((id) => (
                <option key={id} value={id}>
                  {names.project(id)}
                </option>
              ))}
          </select>
        </label>
      ))}
    </div>
  );
}

/**
 * One side of a deal: each asset as an item tile with its count in the corner and its words ("9 × Oxygen capsule") in
 * a tooltip and for a screen reader, with one centered caption for the whole side underneath. Oxygen, fuel and crew
 * show their small UI icons in the tile.
 */
function DealSide({ label, side, assets, text, caption }: { label: string; side: Side; assets: Asset[]; text: (a: Asset, side: Side) => string; caption: string }) {
  return (
    <div className="signal-deal-side">
      <ul className="signal-deal-assets" aria-label={label}>
        {assets.map((a, i) => (
          <li key={i}>
            <Hint label={text(a, side)}>
              <span className="signal-deal-asset" role="img" aria-label={text(a, side)}>
                <ItemFace count={a.count}>
                  {a.kind === "item" ? (
                    <img className="item-icon" src={itemIcon(a.item)} alt="" draggable={false} />
                  ) : (
                    <span className="item-face-ui">
                      <img src={assetIcon(a)} alt="" draggable={false} />
                    </span>
                  )}
                </ItemFace>
              </span>
            </Hint>
          </li>
        ))}
      </ul>
      <p className="sub signal-deal-caption" aria-hidden="true">
        {caption}
      </p>
    </div>
  );
}

/** The small UI icon in a tile for anything but an item: a crew member's bust, NERON for a project, PILGRED's tab icon. */
function assetIcon(a: Exclude<Asset, { kind: "item" }>): string {
  switch (a.kind) {
    case "crew":
      return FACTION_ICONS.human;
    case "character":
      return bustIcon(a.character);
    case "project":
      return TAB_ICONS.neronBios;
    case "pilgred":
      return TAB_ICONS.pilgred;
    case "oxygen":
    case "fuel":
      return SHIP_RESOURCE_ICONS[a.kind];
  }
}
