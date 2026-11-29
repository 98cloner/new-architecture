/**
 * WebKit jank guard (Phase 2).
 *
 * Root cause found in the audit (see CHANGELOG): the renderer's own ResizeObservers never read layout in the rAF loop.
 * The per-frame layout/compositing cost on iOS Safari comes from *writing* `width`/`height` on `backdrop-filter`
 * glass elements every frame (the sheet sets `glass.rect = clip` each frame while presenting). In WebKit each size
 * change re-allocates the element's compositing layer and re-rasterises its box-shadow, and it happens in the iOS
 * render server (out of process), so JS-side timings look innocent while frames are late.
 *
 * This module has two parts:
 *  1. `detectWebKit()`   — static feature detection: WebKit engine (Safari / every iOS browser) with backdrop-filter.
 *  2. `JankProbe`        — runtime confirmation: counts frames in which a glass box was resized and compares rAF
 *                          intervals with the vsync interval. Only when resizes happen on consecutive frames AND frames
 *                          are late does it switch the writer to *throttled* mode (size committed every 2nd frame);
 *                          it switches back after the resize storm ends.
 *
 * Pure logic with an injectable clock so it is unit-testable.
 */
export interface WebKitInfo {
  isWebKit: boolean;
  isIOS: boolean;
  /** WebKit engine AND supports (-webkit-)backdrop-filter: the combination the bug needs. */
  affected: boolean;
}

export function detectWebKit(nav: { userAgent: string; platform?: string; maxTouchPoints?: number } | undefined = typeof navigator !== 'undefined' ? navigator : undefined, css?: { supports(p: string, v?: string): boolean }): WebKitInfo {
  if (!nav) return { isWebKit: false, isIOS: false, affected: false };
  const ua = nav.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
  // Blink also advertises "AppleWebKit"; real WebKit has no Chrome / Chromium / Edg / Android token. iOS Chrome/Firefox
  // (CriOS / FxiOS) are WebKit too.
  const blink = /Chrome|Chromium|Edg\/|OPR\/|Android/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  const isWebKit = /AppleWebKit/.test(ua) && !blink;
  const c = css ?? (typeof CSS !== 'undefined' ? CSS : undefined);
  const hasBackdrop = !!c && (c.supports('-webkit-backdrop-filter', 'blur(1px)') || c.supports('backdrop-filter', 'blur(1px)'));
  return { isWebKit, isIOS, affected: isWebKit && hasBackdrop };
}

export interface JankProbeOptions {
  /** Expected frame interval (ms). 16.7 for 60 Hz (iOS Safari rAF is capped at 60 Hz, 30 Hz in Low Power Mode). */
  vsyncMs?: number;
  /** Consecutive frames with a glass resize before the probe suspects a resize storm. */
  stormFrames?: number;
  /** Frames considered "late" when interval > vsync × this. */
  lateFactor?: number;
  /** Late frames inside the storm required to confirm the bug. */
  lateFrames?: number;
  /** Clean frames before leaving throttled mode. */
  calmFrames?: number;
  /** Throttle divisor: size committed every N-th frame. */
  divisor?: number;
}

export type GuardMode = 'normal' | 'throttled';

export class JankProbe {
  private readonly o: Required<JankProbeOptions>;
  private resizeStreak = 0;
  private lateInStorm = 0;
  private calm = 0;
  private lastTs = 0;
  private frame = 0;
  mode: GuardMode = 'normal';
  /** Number of times the guard switched into throttled mode. */
  engagements = 0;

  constructor(opts: JankProbeOptions = {}) {
    this.o = { vsyncMs: 1000 / 60, stormFrames: 6, lateFactor: 1.4, lateFrames: 2, calmFrames: 20, divisor: 2, ...opts };
  }

  /** Call once per rendered frame. `resized` = some glass box changed size this frame. */
  tick(ts: number, resized: boolean): GuardMode {
    this.frame++;
    const dt = this.lastTs ? ts - this.lastTs : 0;
    this.lastTs = ts;
    if (resized) {
      this.resizeStreak++;
      this.calm = 0;
      if (this.resizeStreak >= this.o.stormFrames && dt > this.o.vsyncMs * this.o.lateFactor) this.lateInStorm++;
      if (this.mode === 'normal' && this.resizeStreak >= this.o.stormFrames && this.lateInStorm >= this.o.lateFrames) {
        this.mode = 'throttled';
        this.engagements++;
      }
    } else {
      this.resizeStreak = 0;
      this.lateInStorm = 0;
      if (this.mode === 'throttled' && ++this.calm >= this.o.calmFrames) {
        this.mode = 'normal';
        this.calm = 0;
      }
    }
    return this.mode;
  }

  /** True when a box-size write may be committed on this frame. */
  allowSizeWrite(frame = this.frame): boolean {
    return this.mode === 'normal' || frame % this.o.divisor === 0;
  }
}
