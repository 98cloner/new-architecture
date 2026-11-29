/**
 * CSS scroll-driven animations helper (Phase 3.6).
 *
 * Where scroll position only drives a *visual* effect (large-title fade, header blur ramp, parallax), a
 * `ScrollTimeline` lets the compositor run it with zero main-thread work and no WebGPU frame:
 *
 *   bindScrollProgress(titleEl, scroller, [{ opacity: 1 }, { opacity: 0 }], { rangeEnd: 64 })
 *
 * IMPORTANT LIMIT (why this is not wired into ScrollView today): liquid-gpu's ScrollView drives scrolling in JS
 * (`touch-action: none`, UIKit deceleration + rubber band) and moves content with a transform — the scroller's
 * `scrollTop` never changes, so a ScrollTimeline has nothing to follow. It becomes applicable with the TODO
 * "native scrolling on touch devices" mode, or for any element in a native `overflow:auto` container (e.g. inline roots).
 * Anything that needs spring physics, hand-off or hit-testing must stay on the JS path.
 */
export function supportsScrollTimeline(): boolean {
  return typeof window !== 'undefined' && 'ScrollTimeline' in window && typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()');
}

export interface ScrollBindOptions {
  axis?: 'block' | 'inline';
  /** Scroll offsets (px) at which the animation starts / ends. */
  rangeStart?: number;
  rangeEnd: number;
  easing?: string;
}

type TimelineCtor = new (o: { source: Element; axis?: string; scrollOffsets?: unknown[] }) => AnimationTimeline;

/** Returns a disposer. Uses ScrollTimeline when available, else a passive scroll listener + rAF (off by flag). */
export function bindScrollProgress(el: HTMLElement, scroller: HTMLElement, keyframes: Keyframe[], opts: ScrollBindOptions): () => void {
  const { rangeStart = 0, rangeEnd, axis = 'block', easing = 'linear' } = opts;
  if (supportsScrollTimeline()) {
    const Ctor = (window as unknown as { ScrollTimeline: TimelineCtor }).ScrollTimeline;
    const timeline = new Ctor({
      source: scroller,
      axis,
      scrollOffsets: [CSS.px(rangeStart), CSS.px(rangeEnd)],
    });
    const anim = el.animate(keyframes, { fill: 'both', easing, timeline } as KeyframeAnimationOptions);
    return () => anim.cancel();
  }
  // Fallback: the same effect through a Web Animation scrubbed by hand (still no layout, only compositor props).
  const anim = el.animate(keyframes, { duration: 1, fill: 'both', easing });
  anim.pause();
  let raf = 0;
  const update = () => {
    raf = 0;
    const pos = axis === 'block' ? scroller.scrollTop : scroller.scrollLeft;
    const p = Math.min(1, Math.max(0, (pos - rangeStart) / Math.max(1e-3, rangeEnd - rangeStart)));
    anim.currentTime = p;
  };
  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  scroller.addEventListener('scroll', onScroll, { passive: true });
  update();
  return () => {
    scroller.removeEventListener('scroll', onScroll);
    if (raf) cancelAnimationFrame(raf);
    anim.cancel();
  };
}
