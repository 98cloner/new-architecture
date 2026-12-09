import {memo, useCallback, useRef, useState} from 'react';
import {
  Alert, Button, ConfirmationDialog, ContextMenu, EditMenu, GlassContainer, MenuDivider, MenuItem, MenuSection, MenuSubmenu, NavigationPage, NavigationStack,
  Picker, Sheet, Slider, Toggle, Toolbar, ToolbarGroup, ToolbarItem, ToolbarSpacer, useNavigation,
} from '../glass';
import {Check, Copy, Ellipsis, Heart, Pause, Play, Plus, Share, Trash} from '../ios/icons';
import {useMetrics, useSeries} from '../ios/perf';
import {barStyle, ink, SAFE, type} from '../ios/tokens';
import {Badge, Card, cn, Fit, Group, Meter, Row, Section, Spark, STATUS_TINT} from '../ios/ui';
import {Pane} from '../ios/Pane';
import {RUNS, type Run} from '../data';

type Range = 'Day' | 'Week' | 'Month';
const RANGES: Range[] = ['Day', 'Week', 'Month'];
const POINTS: Record<Range, number> = {Day: 12, Week: 24, Month: 30};

function RunPage({run}: {run: Run}) {
  const [asking, setAsking] = useState(false), anchor = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<globalThis.Range | null>(null), text = useRef<HTMLParagraphElement>(null), nav = useNavigation();
  const read = () => {
    const s = getSelection();
    setRange(s && !s.isCollapsed && s.rangeCount && text.current?.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null);
  };
  const steps = ['Checkout', 'Install', 'Test', 'Build', 'Deploy'];
  const bar = (
    <Toolbar style={barStyle(false)}>{[
      <ToolbarGroup key="a">
        <ToolbarItem key="share" icon={<Share />} aria-label="Share" />
        <ToolbarItem key="copy" icon={<Copy size={26} />} aria-label="Copy log" onClick={() => navigator.clipboard?.writeText(run.log).catch(() => {})} />
      </ToolbarGroup>,
      <ToolbarSpacer key="s" flexible />,
      <ToolbarGroup key="b"><ToolbarItem key="rerun" prominent onClick={() => nav.pop()}>Re-run</ToolbarItem></ToolbarGroup>,
    ]}</Toolbar>
  );
  return (
    <NavigationPage title={run.workflow} toolbar={bar} tabBar="hidden" background="var(--ios-bg)" trailing={
      <ToolbarGroup><ToolbarItem icon={<Ellipsis size={26} />} aria-label="More" menu={<>
        <MenuItem icon={<Heart size={22} />}>Pin Run</MenuItem>
        <MenuItem icon={<Share size={22} />}>Share Log</MenuItem>
        <MenuDivider />
        <MenuItem icon={<Trash size={22} />} destructive onSelect={() => setAsking(true)}>Delete Run</MenuItem>
      </>} /></ToolbarGroup>
    }>
      <div className="flex flex-col gap-5 px-4 pb-[120px] relative" data-lg-layer="1 1 0">
        <Card className="flex items-center justify-between p-4 relative" data-lg-layer="1 1 0">
          <div className="flex flex-col gap-1 relative" data-lg-layer="1 1 0">
            <span className={cn(type.eyebrow, ink.secondary)}>Status</span>
            <span className={cn(type.title, ink.label)}>{run.status}</span>
          </div>
          <div className="flex flex-col items-end gap-1 relative" data-lg-layer="1 1 0">
            <Badge tint={STATUS_TINT[run.status]}>{run.duration}</Badge>
            <span className={cn(type.footnote, ink.secondary)}>{run.when}</span>
          </div>
        </Card>
        <Section title="Output" footer="Select part of the log to bring up the edit menu.">
          <Card className="p-4 relative" data-lg-layer="1 1 0">
            <p ref={text} className={cn('select-text', type.body, ink.label)} onPointerUp={() => requestAnimationFrame(read)}>{run.log}</p>
          </Card>
        </Section>
        <Section title="Pipeline">
          <Group>{steps.map((s, i) => (
            <Row key={s} title={s} trailing={<span className={i < 4 || run.status === 'Succeeded' ? ink.green : ink.tertiary}><Check size={22} /></span>} />
          ))}</Group>
        </Section>
        <Section title="Danger Zone">
          <Card className="flex items-center justify-between p-4 relative" data-lg-layer="1 1 0">
            <span className={cn(type.body, ink.label)}>Delete this run</span>
            <div ref={anchor} className="relative" data-lg-layer="1 1 0"><Button size="small" tint="red" onClick={() => setAsking(true)}>Delete…</Button></div>
          </Card>
        </Section>
      </div>
      <EditMenu open={!!range} onOpenChange={(o) => { if (!o) setRange(null); }} source={range ?? {x: 0, y: 0, w: 0, h: 0}} safeArea={SAFE}
        actions={[{label: 'Copy', onSelect: () => navigator.clipboard?.writeText(String(range)).catch(() => {})}, {label: 'Look Up'}, {label: 'Share…'}]} />
      <ConfirmationDialog open={asking} onOpenChange={setAsking} anchor={anchor} safeArea={SAFE} title="Delete this run?" titleVisible message="Its logs will be removed."
        actions={[{label: 'Delete Run', role: 'destructive', onSelect: () => nav.pop()}, {label: 'Cancel', role: 'cancel'}]} />
    </NavigationPage>
  );
}

const Metric = memo(function Metric({label, value, unit, tint, level, onPin}: {label: string; value: string; unit: string; tint: 'green' | 'orange' | 'indigo' | 'red'; level: number; onPin: () => void}) {
  return (
    <ContextMenu safeArea={SAFE} className="block" menu={<>
      <MenuItem icon={<Heart size={22} />} onSelect={onPin}>Pin to Top</MenuItem>
      <MenuItem icon={<Copy />} onSelect={() => navigator.clipboard?.writeText(`${value} ${unit}`).catch(() => {})}>Copy Value</MenuItem>
      <MenuDivider />
      <MenuItem icon={<Trash size={22} />} destructive>Hide Metric</MenuItem>
    </>}>
      <Card className="flex h-full flex-col gap-2 p-4">
        <span className={cn(type.callout, ink.secondary)}>{label}</span>
        <span className={cn('text-[28px]/[34px] font-bold tabular-nums', ink.label)}>{value}<span className={cn('ml-1 font-medium', type.callout, ink.secondary)}>{unit}</span></span>
        <Meter value={level} tint={tint} />
      </Card>
    </ContextMenu>
  );
});

function DashboardPage({push, active}: {push: (id: string) => void; active: boolean}) {
  const [range, setRange] = useState<Range>('Week'), m = useMetrics(active), [sheet, setSheet] = useState(false), [paused, setPaused] = useState(false), [asking, setAsking] = useState(false);
  const pin = useCallback(() => setPins((n) => n + 1), []), [env, setEnv] = useState('Staging'), [load, setLoad] = useState(0.4), [dry, setDry] = useState(false), [notify, setNotify] = useState(true), [pins, setPins] = useState(0);
  const chart = useSeries(RANGES.indexOf(range) + 3, POINTS[range], 320, 96, 0.55);
  return (
    <NavigationPage title="Dashboard" titleDisplayMode="large" background="var(--ios-bg)" trailing={<>
      <ToolbarGroup><ToolbarItem icon={<Plus />} aria-label="New run" onClick={() => setSheet(true)} /></ToolbarGroup>
      <ToolbarGroup><ToolbarItem icon={<Ellipsis size={26} />} aria-label="More" menu={<>
        <MenuSection title="Range">{RANGES.map((r) => <MenuItem key={r} checked={range === r} onSelect={() => setRange(r)}>{r}</MenuItem>)}</MenuSection>
        <MenuDivider />
        <MenuSubmenu title="Export" icon={<Share size={22} />}><MenuItem>CSV</MenuItem><MenuItem>PDF Report</MenuItem><MenuItem>Copy Link</MenuItem></MenuSubmenu>
        <MenuItem icon={<Pause size={22} />} onSelect={() => setAsking(true)}>Pause All Runs</MenuItem>
      </>} /></ToolbarGroup>
    </>}>
      <div className="flex flex-col gap-5 px-4 pb-[200px] relative" data-lg-layer="1 1 0">
        <Fit>{(w) => <Picker options={RANGES.map((r) => ({value: r, label: r}))} selection={range} onChange={setRange} width={w} aria-label="Range" />}</Fit>

        <Card className="flex flex-col gap-3 pt-4 relative" data-lg-layer="1 1 0">
          <div className="flex items-start justify-between px-4 relative" data-lg-layer="1 1 0">
            <div className="flex flex-col relative" data-lg-layer="1 1 0">
              <span className={cn(type.callout, ink.secondary)}>Requests per second</span>
              <span className={cn('text-[34px]/[41px] font-bold tabular-nums', ink.label)}>{m.rps.toLocaleString()}</span>
            </div>
            <Badge tint={paused ? 'orange' : 'green'}>{paused ? 'Paused' : '+12.4%'}</Badge>
          </div>
          <Spark line={chart?.line} area={chart?.area} />
        </Card>

        <div className="grid grid-cols-2 gap-3 relative" data-lg-layer="1 1 0">
          <Metric label="CPU" value={String(m.cpu)} unit="%" tint="green" level={m.cpu} onPin={pin} />
          <Metric label="p95 Latency" value={String(m.p95)} unit="ms" tint="orange" level={m.p95 / 3} onPin={pin} />
          <Metric label="Queue" value={String(m.queue)} unit="jobs" tint="indigo" level={m.queue * 2.4} onPin={pin} />
          <Metric label="Errors" value={m.errors.toFixed(2)} unit="%" tint="red" level={m.errors * 60} onPin={pin} />
        </div>

        <Section title="Quick Actions" footer={pins ? `${pins} metric${pins > 1 ? 's' : ''} pinned. Press and hold a card for more.` : 'Press and hold a metric card for more actions.'}>
          <Card className="flex flex-wrap items-center justify-center gap-3 p-4 relative" data-lg-layer="1 1 0">
            <GlassContainer spacing={8} className="relative" data-lg-layer="1 1 0">
              <Button variant="prominent" icon={<Play size={24} />} glassId="run" onClick={() => setSheet(true)}>New Run</Button>
              <Button glassId="pause" icon={paused ? <Play size={24} /> : <Pause size={24} />} onClick={() => setPaused(!paused)}>{paused ? 'Resume' : 'Pause'}</Button>
              <Button variant="clear" border="circle" icon={<Share size={24} />} aria-label="Share" glassId="share" />
            </GlassContainer>
          </Card>
        </Section>

        <Section title="Recent Runs" action={<Button size="small" variant="clear" onClick={() => push('r1')}>Latest</Button>}>
          <Group>{RUNS.map((r) => (
            <Row key={r.id} title={r.workflow} subtitle={`${r.when} · ${r.duration}`} chevron onClick={() => push(r.id)} trailing={<Badge tint={STATUS_TINT[r.status]}>{r.status}</Badge>} />
          ))}</Group>
        </Section>
      </div>

      <Sheet open={sheet} onOpenChange={setSheet} detents={['medium', 'large']} safeArea={SAFE}>
        <Pane className="flex flex-col gap-5 px-5 pb-10 pt-6 relative" data-lg-layer="1 1 0">
          <h3 className={cn(type.title, ink.label)}>New Run</h3>
          <Fit>{(w) => <Picker options={['Staging', 'Production', 'Preview'].map((v) => ({value: v, label: v}))} selection={env} onChange={setEnv} width={w} aria-label="Environment" />}</Fit>
          <div className="flex flex-col gap-2 relative" data-lg-layer="1 1 0">
            <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Concurrency</span><span className={cn(type.body, ink.secondary)}>{Math.round(1 + load * 15)} workers</span></div>
            <Slider value={load} onChange={setLoad} aria-label="Concurrency" style={{width: '100%'}} />
          </div>
          <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Dry run</span><Toggle checked={dry} onChange={setDry} aria-label="Dry run" /></div>
          <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Notify when finished</span><Toggle checked={notify} onChange={setNotify} aria-label="Notify" /></div>
          <div className="flex justify-center pt-2 relative" data-lg-layer="1 1 0"><Button variant="prominent" size="large" onClick={() => setSheet(false)}>Start Run</Button></div>
        </Pane>
      </Sheet>
      <Alert open={asking} onOpenChange={setAsking} title="Pause all runs?" message="Running workflows finish their current step, then wait." safeArea={SAFE}
        actions={[{label: 'Cancel', role: 'cancel'}, {label: 'Pause All', role: 'destructive', onSelect: () => setPaused(true)}]} />
    </NavigationPage>
  );
}

export function Dashboard({active}: {active: boolean}) {
  const [path, setPath] = useState<string[]>([]);
  return (
    <NavigationStack path={path} onPathChange={setPath} destination={(id) => <RunPage run={RUNS.find((r) => r.id === id) ?? RUNS[0]} />}>
      <DashboardPage push={(id) => setPath([id])} active={active} />
    </NavigationStack>
  );
}
