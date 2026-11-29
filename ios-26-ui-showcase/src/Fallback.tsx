import {useState, type ReactNode} from 'react';
import {useAppearance} from './ios/appearance';
import {Grid, House, Info, Stack, Waves} from './ios/icons';
import {FONT} from './ios/Pane';
import {paintWorkletAvailable, useMetrics, useRank, useSeries, usePaintWorklet, useSupercircleMask, useTicksEnabled, useWorkerMessages} from './ios/perf';
import {ink, tokenVars, type} from './ios/tokens';
import {AppIcon, Badge, Card, SurfaceCtx, cn, Group, GLYPHS, IconTile, Meter, Row, Section, Spark, StatusBar, STATUS_TINT} from './ios/ui';
import {audioWorkletSupported, ticks} from './worklets/worklets';
import {APPS, RUNS, WORKFLOWS} from './data';

/**
 * Shown where Liquid Glass cannot run (it needs WebGPU and HTML-in-Canvas, Chromium 157+).
 * The same iOS 26 tokens, data and worker/worklet pipeline drive plain-DOM controls.
 */
function Seg<T extends string>({options, value, onChange}: {options: T[]; value: T; onChange: (v: T) => void}) {
  return (
    <div role="radiogroup" className="flex h-8 w-full rounded-full bg-(--ios-fill-2) p-0.5">
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={o === value} onClick={() => onChange(o)}
          className={cn('flex-1 cursor-pointer rounded-full text-[13px]/[16px] font-semibold transition-colors', o === value ? 'bg-(--ios-surface) shadow-sm' : '', ink.label)}>{o}</button>
      ))}
    </div>
  );
}
function Switch({on, onChange, label}: {on: boolean; onChange: (v: boolean) => void; label: string}) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={cn('relative h-8 w-[51px] shrink-0 cursor-pointer rounded-full transition-colors', on ? 'bg-(--lg-green)' : 'bg-(--ios-fill)')}>
      <span className={cn('absolute top-0.5 size-7 rounded-full bg-white shadow-md transition-[left]', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  );
}
function Btn({children, onClick, prominent}: {children: ReactNode; onClick?: () => void; prominent?: boolean}) {
  return (
    <button type="button" onClick={onClick} className={cn('h-[34px] cursor-pointer rounded-full px-4 text-[17px]/[22px] backdrop-blur-xl active:opacity-70', prominent ? 'bg-(--lg-blue) font-semibold text-white' : cn('bg-(--ios-fill-2)', ink.blue))}>{children}</button>
  );
}
const Title = ({children}: {children: ReactNode}) => <h1 className={cn('px-5 pt-[70px] pb-3 text-[34px]/[41px] font-bold', ink.label)}>{children}</h1>;

function DashboardFB() {
  const [range, setRange] = useState<'Day' | 'Week' | 'Month'>('Week'), m = useMetrics(), chart = useSeries(['Day', 'Week', 'Month'].indexOf(range) + 3, 24, 320, 96, 0.55);
  return (
    <div className="flex flex-col gap-5 px-4">
      <Seg options={['Day', 'Week', 'Month']} value={range} onChange={setRange} />
      <Card className="flex flex-col gap-3 pt-4">
        <div className="flex items-start justify-between px-4">
          <div className="flex flex-col"><span className={cn(type.callout, ink.secondary)}>Requests per second</span><span className={cn('text-[34px]/[41px] font-bold tabular-nums', ink.label)}>{m.rps.toLocaleString()}</span></div>
          <Badge tint="green">+12.4%</Badge>
        </div>
        <Spark line={chart?.line} area={chart?.area} />
      </Card>
      <div className="grid grid-cols-2 gap-3">
        {([['CPU', m.cpu, '%', 'green', m.cpu], ['p95 Latency', m.p95, 'ms', 'orange', m.p95 / 3], ['Queue', m.queue, 'jobs', 'indigo', m.queue * 2.4], ['Errors', m.errors, '%', 'red', m.errors * 60]] as const).map(([l, v, u, t, lv]) => (
          <Card key={l} className="flex flex-col gap-2 p-4"><span className={cn(type.callout, ink.secondary)}>{l}</span>
            <span className={cn('text-[28px]/[34px] font-bold tabular-nums', ink.label)}>{v}<span className={cn('ml-1 font-medium', type.callout, ink.secondary)}>{u}</span></span><Meter value={lv} tint={t} /></Card>
        ))}
      </div>
      <Section title="Recent Runs"><Group>{RUNS.map((r) => <Row key={r.id} title={r.workflow} subtitle={`${r.when} · ${r.duration}`} trailing={<Badge tint={STATUS_TINT[r.status]}>{r.status}</Badge>} />)}</Group></Section>
    </div>
  );
}

function WorkflowsFB() {
  const [list, setList] = useState(WORKFLOWS), [filter, setFilter] = useState<'All' | 'Active' | 'Paused'>('All');
  const shown = list.filter((w) => filter === 'All' || (filter === 'Active') === w.enabled);
  return (
    <div className="flex flex-col gap-5 px-4">
      <Seg options={['All', 'Active', 'Paused']} value={filter} onChange={setFilter} />
      <Group>{shown.map((w) => {
        const G = GLYPHS[w.icon];
        return <Row key={w.id} icon={<IconTile tint={w.tint} size={36}><G size={22} /></IconTile>} title={w.name} subtitle={w.enabled ? w.schedule : 'Paused'}
          trailing={<Switch on={w.enabled} label={w.name} onChange={(v) => { ticks.tick(v ? 1.4 : 0.8); setList((l) => l.map((x) => (x.id === w.id ? {...x, enabled: v} : x))); }} />} />;
      })}</Group>
    </div>
  );
}

function ApplicationsFB() {
  const [q, setQ] = useState(''), [tab, setTab] = useState<'Installed' | 'Updates' | 'Store'>('Installed');
  const ids = useRank(CATALOGUE, q), list = q.trim() ? (ids ?? []).map((id) => APPS.find((a) => a.id === id)!).filter(Boolean) : APPS.filter((a) => a.category === tab);
  return (
    <div className="flex flex-col gap-5 px-4">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search apps" type="search"
        className={cn('h-11 w-full rounded-full bg-(--ios-fill-2) px-4 text-[17px]/[22px] outline-none placeholder:text-(color:--lg-secondary-label)', ink.label)} />
      {!q.trim() && <Seg options={['Installed', 'Updates', 'Store']} value={tab} onChange={setTab} />}
      {tab === 'Installed' || q.trim() ? (
        <Card className="grid grid-cols-4 gap-x-2 gap-y-5 px-3 py-5">{list.map((a) => (
          <div key={a.id} className="flex flex-col items-center gap-1.5"><AppIcon tint={a.tint} glyph={a.glyph} /><span className={cn('w-full truncate text-center', type.caption, ink.label)}>{a.name}</span></div>
        ))}</Card>
      ) : <Group>{list.map((a) => <Row key={a.id} icon={<AppIcon tint={a.tint} glyph={a.glyph} size={48} />} title={a.name} subtitle={a.blurb} trailing={<Btn prominent={tab === 'Updates'}>{tab === 'Updates' ? 'Update' : 'Get'}</Btn>} />)}</Group>}
    </div>
  );
}
const CATALOGUE = APPS.map((a) => ({id: a.id, text: `${a.name} ${a.category} ${a.blurb}`}));

function LabFB() {
  const {setting, setSetting} = useAppearance(), [haptic, setHaptic] = useState(false), msgs = useWorkerMessages(), paint = usePaintWorklet(), running = useTicksEnabled();
  return (
    <div className="flex flex-col gap-5 px-4">
      <Card className="flex flex-col gap-4 p-4">
        <Seg options={['auto', 'light', 'dark'] as const} value={setting} onChange={setSetting} />
        <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Haptic ticks</span><Switch on={haptic} label="Haptic ticks" onChange={(v) => { setHaptic(v); ticks.enable(v); }} /></div>
        <div className="flex gap-2"><Btn prominent>Prominent</Btn><Btn>Glass</Btn></div>
      </Card>
      <Section title="Supercircle"><Card className="flex justify-around px-3 py-5">{[12, 22, 34, 72].map((r) => <Sw key={r} r={r} />)}</Card></Section>
      <Section title="Performance"><Group>
        <Row title="Liquid Glass renderer" trailing={<span className={cn(type.body, ink.secondary)}>DOM fallback</span>} />
        <Row title="Web Worker" trailing={<span className={cn(type.body, ink.secondary, 'tabular-nums')}>{msgs} msgs</span>} />
        <Row title="Paint Worklet" trailing={<span className={cn(type.body, paint ? ink.green : ink.secondary)}>{paint ? 'Active' : paintWorkletAvailable() ? 'Loading' : 'Unsupported'}</span>} />
        <Row title="Audio Worklet" trailing={<span className={cn(type.body, running ? ink.green : ink.secondary)}>{!audioWorkletSupported() ? 'Unsupported' : running ? 'Running' : 'Idle'}</span>} />
      </Group></Section>
    </div>
  );
}
function Sw({r}: {r: number}) {
  const mask = useSupercircleMask(72, 72, r);
  return <span className="block size-[72px] bg-(--lg-blue)" style={{opacity: mask ? 1 : 0.15, ...mask}} />;
}

const TABS = [
  {id: 'dashboard', title: 'Dashboard', icon: <House size={24} />, page: <DashboardFB />},
  {id: 'workflows', title: 'Workflows', icon: <Waves size={24} />, page: <WorkflowsFB />},
  {id: 'applications', title: 'Applications', icon: <Grid size={24} />, page: <ApplicationsFB />},
  {id: 'lab', title: 'Glass Lab', icon: <Stack size={24} />, page: <LabFB />},
] as const;

export function Fallback() {
  const {scheme} = useAppearance(), [tab, setTab] = useState<(typeof TABS)[number]['id']>('dashboard'), current = TABS.find((t) => t.id === tab)!;
  return (
    <SurfaceCtx.Provider value="dom">
    <div className="fixed inset-0 flex justify-center bg-(--ios-bg)" style={{...tokenVars(scheme), fontFamily: FONT}}>
      <div className="relative h-full w-full max-w-[430px] overflow-hidden">
        <div className="absolute inset-0 overflow-y-auto pb-[150px]">
          <Title>{current.title}</Title>
          <p className={cn('mx-4 mb-4 flex items-start gap-2 rounded-[18px] bg-(--ios-surface) p-3', type.footnote, ink.secondary)}>
            <span className={ink.blue}><Info size={18} /></span>
            Liquid Glass needs WebGPU and HTML-in-Canvas (Chromium 157+). This is the DOM rendering of the same iOS 26 showcase.
          </p>
          {current.page}
        </div>
        <StatusBar />
        <nav className="absolute inset-x-4 bottom-5 flex h-[62px] items-center justify-around rounded-full bg-(--ios-surface)/75 px-2 shadow-lg backdrop-blur-2xl" aria-label="Tabs">
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={t.id === tab} onClick={() => setTab(t.id)}
              className={cn('flex h-[54px] flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full text-[10px]/[12px] font-medium', t.id === tab ? cn('bg-(--ios-fill-2)', ink.blue) : ink.label)}>
              {t.icon}{t.title}
            </button>
          ))}
        </nav>
      </div>
    </div>
    </SurfaceCtx.Provider>
  );
}
