// The scroll area of a chat feed that loads more as you scroll (#814). Unlike `Scroller`, which goes back to its anchor
// whenever items arrive, it moves the reader only at the bottom of the latest page:
//
// - There (`stuck`), it stays at the bottom through new messages, growing rows and a shrinking viewport.
// - Anywhere else, the message at the top of the viewport keeps its place on screen, whatever is added or removed above.
//   The browsers' own scroll anchoring is off (`.feed-viewport` in chat.css): Safari long had none, and two mechanisms
//   would correct twice.
//
// A class, for `getSnapshotBeforeUpdate`: the reader's place has to be measured just before React changes the rows, since
// a scroll made in code (a focused row, a jump) reports its event only later.

import { Component, createRef, type ReactNode } from "react";
import { ScrollFrame } from "./Scroller.tsx";
import type { FeedPlace } from "./chatRange.ts";

interface FeedScrollerProps {
  /** Going to a page: a new `id` puts the feed at the top or bottom of what is loaded, once `ready`. */
  place: FeedPlace;
  /** Whether what `place` asks to show has loaded. */
  ready: boolean;
  /** The rows end at the channel's newest message. */
  following: boolean;
  /** Within a screen of the first or last loaded row. Called again after each change, so it must do nothing while loading. */
  onNearTop: () => void;
  onNearBottom: () => void;
  /** Reached the bottom of the latest page, or left it. */
  onBottom: (bottom: boolean) => void;
  /** Hidden with CSS (another tab, another phone panel). Shown again, it starts at the bottom. */
  onHidden: () => void;
  /** The last message on screen, by `seq`, as the reader scrolls. */
  onScrolledTo: (seq: number) => void;
  children: ReactNode;
}

const ROWS = "ol.feed > li[data-seq]";
/** Rounding slack when deciding it is at the bottom. */
const BOTTOM_SLACK_PX = 4;
/** How much of a row must show at the bottom to count as on screen: at a page's end, the next page's first row touches the edge. */
const SHOWING_PX = 8;

export class FeedScroller extends Component<FeedScrollerProps> {
  private viewport = createRef<HTMLDivElement>();
  private content = createRef<HTMLDivElement>();
  private observer: ResizeObserver | undefined;
  private hidden = false;
  private stuck = true;
  private placed: number | null = null;
  /** `following` as last drawn: at the end of rows that weren't the latest, the reader isn't pinned to what comes next. */
  private following = true;
  private lastTop = 0;
  /** `scrollHeight` and `clientHeight` when last settled. */
  private lastHeight = 0;
  private lastClientHeight = 0;
  /** The first message on screen and its distance from the viewport's top. */
  private anchor: { row: HTMLElement; offset: number } | null = null;

  override componentDidMount() {
    const el = this.viewport.current;
    if (!el) return;
    this.hidden = el.clientHeight === 0;
    this.settle();
    el.addEventListener("scroll", this.onScroll, { passive: true });
    this.observer = new ResizeObserver(this.onResize);
    this.observer.observe(el);
    if (this.content.current) this.observer.observe(this.content.current);
  }

  override componentWillUnmount() {
    this.viewport.current?.removeEventListener("scroll", this.onScroll);
    this.observer?.disconnect();
  }

  override getSnapshotBeforeUpdate() {
    const el = this.viewport.current;
    if (el && !this.hidden && el.clientHeight > 0) this.track(el);
    return null;
  }

  override componentDidUpdate() {
    const el = this.viewport.current;
    if (!el) return;
    if (this.hidden && el.clientHeight > 0) this.reveal();
    this.settle();
  }

  private rows = () => this.content.current?.querySelectorAll<HTMLElement>(ROWS);

  /** The first row whose `edge` is below `y`: rows are in order down the feed, so halving finds it. */
  private firstBelow(rows: NodeListOf<HTMLElement>, edge: "top" | "bottom", y: number): number {
    let [lo, hi] = [0, rows.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((rows[mid]?.getBoundingClientRect()[edge] ?? 0) > y) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** Whether the rows or the viewport changed size since the feed was last settled. */
  private resized = (el: HTMLDivElement) => el.scrollHeight !== this.lastHeight || el.clientHeight !== this.lastClientHeight;

  /** Takes in where the reader is now. */
  private track(el: HTMLDivElement) {
    const top = el.scrollTop;
    const atEnd = el.scrollHeight - top - el.clientHeight <= BOTTOM_SLACK_PX;
    const was = this.stuck;
    // The browser moves `scrollTop` when sizes change: the phone keyboard closing makes the viewport taller, then the
    // bottom nav coming back makes it shorter again. That isn't the reader leaving the bottom, and `settle` goes back.
    if (was && this.resized(el)) return;
    // Rows that got shorter (another UI scale, a wider window) make the browser cut `scrollTop` near the end. That isn't
    // the reader scrolling: their place is still the anchor's, and `settle` puts them back.
    if (!was && top < this.lastTop && el.scrollHeight < this.lastHeight) return;
    // Rows growing or the viewport shrinking also leaves the end, without `scrollTop` going down: that isn't the reader.
    if (atEnd && this.following) this.stuck = true;
    else if (top < this.lastTop) this.stuck = false;
    this.lastTop = top;
    this.keepAnchor(el);
    if (this.stuck !== was) this.props.onBottom(this.stuck);
  }

  private keepAnchor(el: HTMLDivElement) {
    this.anchor = null;
    const rows = this.stuck ? undefined : this.rows();
    if (!rows) return;
    const top = el.getBoundingClientRect().top;
    const row = rows[this.firstBelow(rows, "bottom", top)];
    if (row) this.anchor = { row, offset: row.getBoundingClientRect().top - top };
  }

  /** After the rows or sizes changed: goes where it was asked to, or puts the reader back. */
  private settle() {
    const el = this.viewport.current;
    if (!el) return;
    const { place, ready, following } = this.props;
    if (this.placed !== place.id) {
      if (ready) {
        this.placed = place.id;
        this.stuck = following && place.at === "bottom";
        el.scrollTop = place.at === "bottom" ? el.scrollHeight : 0;
      }
    } else if (this.stuck) {
      el.scrollTop = el.scrollHeight;
    } else if (this.anchor?.row.isConnected && !this.hidden) {
      const moved = this.anchor.row.getBoundingClientRect().top - el.getBoundingClientRect().top - this.anchor.offset;
      if (moved !== 0) el.scrollTop += moved;
    }
    this.following = following;
    this.lastTop = el.scrollTop;
    this.lastHeight = el.scrollHeight;
    this.lastClientHeight = el.clientHeight;
    if (this.hidden || el.clientHeight === 0) return;
    this.keepAnchor(el);
    this.loadNear(el);
  }

  /** A screen ahead in both directions, so rows are usually there before the reader is. */
  private loadNear(el: HTMLDivElement) {
    if (this.placed !== this.props.place.id) return;
    if (el.scrollTop < el.clientHeight) this.props.onNearTop();
    if (el.scrollHeight - el.scrollTop - el.clientHeight < el.clientHeight) this.props.onNearBottom();
  }

  /** On screen again: at the newest messages (`onHidden` had the range go back to them). */
  private reveal() {
    this.hidden = false;
    // A page asked for while hidden is still to be placed.
    if (this.placed === this.props.place.id) this.stuck = this.props.following;
  }

  private onScroll = () => {
    const el = this.viewport.current;
    if (!el || this.hidden || el.clientHeight === 0) return;
    this.track(el);
    if (this.stuck && this.resized(el)) this.settle();
    const rows = this.rows();
    if (rows && rows.length > 0) {
      const last = rows[Math.max(0, this.firstBelow(rows, "top", el.getBoundingClientRect().bottom - SHOWING_PX) - 1)];
      if (last) this.props.onScrolledTo(Number(last.dataset.seq));
    }
    this.loadNear(el);
  };

  private onResize = () => {
    const el = this.viewport.current;
    if (!el) return;
    if (el.clientHeight === 0) {
      if (this.hidden) return;
      this.hidden = true;
      this.anchor = null;
      this.stuck = true;
      this.props.onHidden();
      return;
    }
    if (this.hidden) this.reveal();
    // A jump scrolled since the last look, its event still to come: `lastTop` tells.
    else if (el.scrollTop !== this.lastTop) this.track(el);
    this.settle();
  };

  override render() {
    return (
      <ScrollFrame viewport={this.viewport} content={this.content} className="feed-viewport">
        {this.props.children}
      </ScrollFrame>
    );
  }
}
