// Pure frame-drop detector for the Auto star field setting (#791).
//
// Measures display refresh rate from consecutive requestAnimationFrame intervals rather than assuming 60 Hz,
// then counts frames that take well over the expected interval across a sliding active window (default 10 s).
// Ignores stalls right after a room change (`prepareScene`, #783), time while the tab is hidden, and huge
// single pauses (tab switch, OS sleep). Pure: no DOM, no timers, caller passes timestamps.

export interface FrameMonitorOptions {
  /** Duration of one active measurement window, in ms. */
  windowMs?: number;
  /** Minimum frame samples in a window before it can trigger a step-down. */
  minSamples?: number;
  /** Minimum fraction of dropped frames in a window to trigger a step-down. */
  dropRatio?: number;
  /** Time to ignore after a room change, in ms. */
  roomCooldownMs?: number;
  /** Time to ignore after the tab becomes visible again, in ms. */
  resumeCooldownMs?: number;
  /** Intervals longer than this (ms) are treated as external pauses, not dropped frames. */
  maxSampleMs?: number;
}

const DEFAULTS: Required<FrameMonitorOptions> = {
  windowMs: 10_000,
  minSamples: 60,
  dropRatio: 0.25,
  roomCooldownMs: 3_000,
  resumeCooldownMs: 1_000,
  maxSampleMs: 500,
};

/** Consecutive rAF intervals collected before estimating the display's frame time. */
const MIN_RATE_SAMPLES = 10;
const MAX_RATE_SAMPLES = 60;
/** Clamp estimated frame time between 250 Hz (4 ms) and ~55 Hz (18 ms) so a 60 Hz device stuck at 30 fps still flags drops. */
const MIN_FRAME_MS = 4;
const MAX_FRAME_MS = 18;
/** A frame is considered dropped when its interval exceeds this multiple of the expected interval. */
const DROP_FACTOR = 1.5;

export class FrameDropMonitor {
  private readonly opts: Required<FrameMonitorOptions>;
  private readonly rateSamples: number[] = [];
  private baseFrameMs = 1000 / 60;
  private hidden = false;
  private ignoreUntil = 0;
  private lastRaf = 0;
  private lastCapped = 0;
  private windowStart = 0;
  private total = 0;
  private dropped = 0;

  constructor(options: FrameMonitorOptions = {}) {
    this.opts = { ...DEFAULTS, ...options };
  }

  /** Estimated display frame interval in ms (from observed consecutive rAF deltas). */
  get estimatedFrameMs(): number {
    return this.baseFrameMs;
  }

  /** Call when the room changes so `prepareScene` stalls are excluded. */
  onRoomChange(now: number): void {
    this.ignoreUntil = Math.max(this.ignoreUntil, now + this.opts.roomCooldownMs);
    this.noteBreak();
  }

  /** Call when `document.hidden` changes so backgrounded time is excluded. */
  onVisibilityChange(hidden: boolean, now: number): void {
    this.hidden = hidden;
    if (!hidden) this.ignoreUntil = Math.max(this.ignoreUntil, now + this.opts.resumeCooldownMs);
    this.noteBreak();
  }

  /** Call when the loop stops or switches between rAF and capped-timer scheduling. */
  noteBreak(): void {
    this.lastRaf = 0;
    this.lastCapped = 0;
  }

  /** Resets the current drop-counting window while keeping the measured display refresh rate. */
  resetWindow(): void {
    this.windowStart = 0;
    this.total = 0;
    this.dropped = 0;
    this.noteBreak();
  }

  /**
   * Records a consecutive `requestAnimationFrame` timestamp (uncapped loop).
   * Returns true if persistent frame drops were detected and Auto should step down.
   */
  recordRaf(now: number): boolean {
    this.lastCapped = 0;
    if (this.hidden || now < this.ignoreUntil) {
      this.lastRaf = 0;
      return false;
    }
    if (this.lastRaf === 0) {
      this.lastRaf = now;
      return false;
    }
    const dt = now - this.lastRaf;
    this.lastRaf = now;
    if (dt <= 0 || dt > this.opts.maxSampleMs) return false;

    if (dt >= 3 && dt <= 50) {
      this.rateSamples.push(dt);
      if (this.rateSamples.length > MAX_RATE_SAMPLES) this.rateSamples.shift();
      if (this.rateSamples.length >= MIN_RATE_SAMPLES) {
        const sorted = [...this.rateSamples].sort((a, b) => a - b);
        // 20th percentile: stays locked on the true refresh interval even if >40% of frames drop.
        const p20 = sorted[Math.floor(sorted.length * 0.2)]!;
        this.baseFrameMs = Math.min(MAX_FRAME_MS, Math.max(MIN_FRAME_MS, p20));
      }
    }
    if (this.rateSamples.length < MIN_RATE_SAMPLES) return false;
    return this.addSample(now, dt > this.baseFrameMs * DROP_FACTOR);
  }

  /**
   * Records a capped sky-only draw timestamp (woken by timer + rAF at `capMs`).
   * Returns true if persistent drops past the capped rate were detected and Auto should step down.
   */
  recordCapped(now: number, capMs: number): boolean {
    this.lastRaf = 0;
    if (this.hidden || now < this.ignoreUntil || capMs <= 0) {
      this.lastCapped = 0;
      return false;
    }
    if (this.lastCapped === 0) {
      this.lastCapped = now;
      return false;
    }
    const dt = now - this.lastCapped;
    this.lastCapped = now;
    if (dt <= 0 || dt > this.opts.maxSampleMs) return false;
    return this.addSample(now, dt > capMs * DROP_FACTOR);
  }

  private addSample(now: number, dropped: boolean): boolean {
    if (this.windowStart === 0) this.windowStart = now;
    this.total++;
    if (dropped) this.dropped++;
    if (now - this.windowStart < this.opts.windowMs) return false;

    const shouldStepDown = this.total >= this.opts.minSamples && this.dropped / this.total >= this.opts.dropRatio;
    this.windowStart = now;
    this.total = 0;
    this.dropped = 0;
    if (shouldStepDown) {
      this.ignoreUntil = Math.max(this.ignoreUntil, now + this.opts.resumeCooldownMs);
      this.noteBreak();
    }
    return shouldStepDown;
  }
}
