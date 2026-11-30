import {Children, createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode} from 'react';
import {ChevronRight, Compose, Calendar, Camera, Bag, Drop, Folder, Heart, Leaf, Link, Lock, Stack, Sun, Check, Share, Info, Waves, Trash, Copy, Sort} from './icons';
import {ink, type, type SystemTint} from './tokens';
import {squircle, usePaintWorklet, useSupercircleMask} from './perf';

const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export {cn};

export const GLYPHS: Record<string, (p: {size?: number}) => ReactNode> = {
  heart: Heart, flow: Stack, leaf: Leaf, compose: Compose, lock: Lock, calendar: Calendar, camera: Camera, drop: Drop, bag: Bag, link: Link, sun: Sun, folder: Folder,
  sync: Waves, mail: Share, deploy: Check, backup: Folder, report: Info, alert: Heart, trash: Trash, copy: Copy, sort: Sort,
};

/** Where surfaces are drawn: inside a GlassRoot canvas, or as plain DOM (the fallback). */
export const SurfaceCtx = createContext<'glass' | 'dom'>('glass');

/** Grouped-list surface with the 26 px continuous corner. */
export function Card({children, className, radius = 26, style}: {children?: ReactNode; className?: string; radius?: number; style?: CSSProperties}) {
  const ready = usePaintWorklet(), dom = useContext(SurfaceCtx) === 'dom';
  return <div className={cn('relative overflow-hidden bg-(--ios-surface)', className)} style={{...squircle(ready, radius, dom), ...style}}>{children}</div>;
}

/** Inset-grouped list: rows divided by hairline separators. */
export function Group({children, className}: {children: ReactNode; className?: string}) {
  return <Card className={cn('divide-y-[0.5px] divide-(--ios-separator)', className)}>{Children.toArray(children)}</Card>;
}

export function Section({title, action, footer, children, className}: {title?: string; action?: ReactNode; footer?: string; children: ReactNode; className?: string}) {
  return (
    <section className={cn('flex flex-col gap-2', className)}>
      {(title || action) && (
        <header className="flex items-end justify-between px-4 pt-3">
          <h2 className={cn('text-[20px]/[24px] font-bold', ink.label)}>{title}</h2>{action}
        </header>
      )}
      {children}
      {footer && <p className={cn('px-4', type.footnote, ink.secondary)}>{footer}</p>}
    </section>
  );
}

export function IconTile({tint, children, size = 30}: {tint: SystemTint; children: ReactNode; size?: number}) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[8px] text-white" style={{width: size, height: size, background: `var(--lg-${tint})`}}>
      {children}
    </span>
  );
}

export function Row({icon, title, subtitle, trailing, chevron, onClick, destructive}: {icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; trailing?: ReactNode; chevron?: boolean; onClick?: () => void; destructive?: boolean}) {
  const body = (
    <>
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn('truncate', type.body, destructive ? ink.red : ink.label)}>{title}</span>
        {subtitle && <span className={cn('truncate', type.callout, ink.secondary)}>{subtitle}</span>}
      </span>
      {trailing}
      {chevron && <span className={ink.tertiary}><ChevronRight size={20} /></span>}
    </>
  );
  const cls = 'flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left';
  return onClick ? <button type="button" className={cn(cls, 'cursor-pointer')} onClick={onClick}>{body}</button> : <div className={cls}>{body}</div>;
}

/** An app icon: gradient tile cut with the library's supercircle mask, rasterised by the Web Worker. */
export function AppIcon({tint, glyph, size = 60}: {tint: SystemTint; glyph: string; size?: number}) {
  const mask = useSupercircleMask(size, size, size * 0.2237), Glyph = GLYPHS[glyph] ?? Stack;
  return (
    <span className="relative flex shrink-0 items-center justify-center text-white transition-opacity duration-300"
      style={{width: size, height: size, opacity: mask ? 1 : 0.001, background: `linear-gradient(160deg, color-mix(in srgb, var(--lg-${tint}) 72%, white), var(--lg-${tint}))`, ...mask}}>
      <Glyph size={Math.round(size * 0.5)} />
    </span>
  );
}

/** iOS-style status bar drawn in the 54 px above the top bar. */
export function StatusBar() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 top-0 flex h-[54px] items-center justify-between px-8 pt-3 text-[17px]/[22px] font-semibold', ink.label)}>
      <span className="tabular-nums">{now.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit', hour12: false})}</span>
      <span className="flex items-center gap-1.5">
        <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1" /><rect x="5" y="5.5" width="3" height="6.5" rx="1" /><rect x="10" y="3" width="3" height="9" rx="1" /><rect x="15" y="0" width="3" height="12" rx="1" /></svg>
        <svg width="26" height="12" viewBox="0 0 26 12" fill="none"><rect x="0.5" y="0.5" width="22" height="11" rx="3.5" stroke="currentColor" opacity=".4" /><rect x="2" y="2" width="16" height="8" rx="2.2" fill="currentColor" /><rect x="24" y="4" width="1.6" height="4" rx=".8" fill="currentColor" opacity=".45" /></svg>
      </span>
    </div>
  );
}

export function Meter({value, tint}: {value: number; tint: SystemTint}) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-(--ios-fill-2)">
      <span className="block h-full rounded-full transition-[width] duration-[250ms] ease-out" style={{width: `${Math.max(2, Math.min(100, value))}%`, background: `var(--lg-${tint})`}} />
    </span>
  );
}

export function Spark({line, area, tint = 'blue', className}: {line?: string; area?: string; tint?: SystemTint; className?: string}) {
  const id = `g-${tint}`;
  return (
    <svg viewBox="0 0 320 96" preserveAspectRatio="none" className={cn('block h-24 w-full', className)} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={`var(--lg-${tint})`} stopOpacity=".38" /><stop offset="1" stopColor={`var(--lg-${tint})`} stopOpacity="0" />
        </linearGradient>
      </defs>
      {area && <path d={area} fill={`url(#${id})`} />}
      {line && <path d={line} fill="none" stroke={`var(--lg-${tint})`} strokeWidth="2.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

export const Badge = ({tint, children}: {tint: SystemTint; children: ReactNode}) => (
  <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px]/[18px] font-semibold" style={{color: `var(--lg-${tint})`, background: `color-mix(in srgb, var(--lg-${tint}) 16%, transparent)`}}>{children}</span>
);

export const STATUS_TINT = {Succeeded: 'green', Running: 'blue', Failed: 'red'} as const;

/** Measures its own width so fixed-width glass controls (Picker) can fill the page rail. */
export function Fit({children, className}: {children: (width: number) => ReactNode; className?: string}) {
  const [w, setW] = useState(0), [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.floor(el.getBoundingClientRect().width)));
    ro.observe(el); setW(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, [el]);
  return <div ref={setEl} className={cn('w-full', className)} style={{minHeight: 32}}>{w > 0 && children(w)}</div>;
}
