import {useEffect, useRef, useState} from 'react';
import {
  Alert, Button, ConfirmationDialog, ContextMenu, EditMenu, Glass, GlassContainer, glassSupported, Menu, MenuDivider, MenuItem, MenuSection, Picker, ScrollView, Sheet,
  Slider, Toggle, ToolbarGroup, ToolbarItem, TopBar, Vibrant,
} from '../glass';
import {useAppearance, type MaterialSetting, type SchemeSetting} from '../ios/appearance';
import {Auto, Copy, Ellipsis, Moon, Share, Sun, Trash} from '../ios/icons';
import {Pane} from '../ios/Pane';
import {paintWorkletAvailable, timeMask, usePaintWorklet, useSupercircleMask, useTicksEnabled, useWorkerMessages} from '../ios/perf';
import {ink, SAFE, SYSTEM_COLORS, type, type SystemTint} from '../ios/tokens';
import {Card, cn, Fit, Group, Row, Section} from '../ios/ui';
import {audioWorkletSupported, ticks} from '../worklets/worklets';

function Pebble({x = 0, y = 0, size, radius = 36, variant, children}: {x?: number; y?: number; size: [number, number]; radius?: number | 'circle'; variant?: 'clear'; children?: React.ReactNode}) {
  const [at, setAt] = useState({x, y}), drag = useRef<{x: number; y: number} | null>(null), [w, h] = size;
  return (
    <Glass interactive radius={radius} variant={variant} className="absolute flex touch-none items-center justify-center select-none"
      style={{left: `calc(50% + ${at.x - w / 2}px)`, top: `calc(50% + ${at.y - h / 2}px)`, width: w, height: h}}
      onPointerDown={(e) => { drag.current = {x: e.clientX - at.x, y: e.clientY - at.y}; ticks.tick(1.6); }}
      onPointerMove={(e) => { if (drag.current) setAt({x: e.clientX - drag.current.x, y: e.clientY - drag.current.y}); }}
      onPointerUp={() => { drag.current = null; ticks.tick(0.9); }} onPointerCancel={() => { drag.current = null; }}>
      {children}
    </Glass>
  );
}

function Swatch({r, label}: {r: number; label: string}) {
  const mask = useSupercircleMask(72, 72, r);
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="block size-[72px] bg-(--lg-blue) transition-opacity duration-300" style={{opacity: mask ? 1 : 0.15, ...mask}} />
      <span className={cn(type.caption, ink.secondary)}>{label}</span>
    </div>
  );
}

const SCHEMES: {value: SchemeSetting; label: string}[] = [{value: 'auto', label: 'Auto'}, {value: 'light', label: 'Light'}, {value: 'dark', label: 'Dark'}];
const MATERIALS: {value: MaterialSetting; label: string}[] = [{value: 'regular', label: 'Regular'}, {value: 'tinted', label: 'Tinted'}];

export function GlassLab() {
  const {setting, setSetting, material, setMaterial} = useAppearance();
  const [blur, setBlur] = useState(0.5), [tint, setTint] = useState<SystemTint>('blue'), [sheet, setSheet] = useState(false), [alert, setAlert] = useState(false);
  const [confirm, setConfirm] = useState(false), [range, setRange] = useState<globalThis.Range | null>(null), [took, setTook] = useState<number | null>(null);
  const [haptics, setHaptics] = useState(false), anchor = useRef<HTMLDivElement>(null), text = useRef<HTMLParagraphElement>(null);
  const tickOn = useTicksEnabled(), messages = useWorkerMessages(), paint = usePaintWorklet();
  useEffect(() => { timeMask(256, 256, 57).then((r) => setTook(r.took)).catch(() => {}); }, []);
  const read = () => {
    const s = getSelection();
    setRange(s && !s.isCollapsed && s.rangeCount && text.current?.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null);
  };
  const reset = () => { setBlur(0.5); setTint('blue'); setSetting('auto'); setMaterial('regular'); };

  const bars = (
    <TopBar>
      <ToolbarGroup placement="leading"><ToolbarItem onClick={reset}>Reset</ToolbarItem></ToolbarGroup>
      <ToolbarGroup placement="trailing"><ToolbarItem icon={<Ellipsis size={26} />} aria-label="Appearance" menu={<>
        <MenuSection title="Appearance">
          <MenuItem icon={<Auto size={22} />} checked={setting === 'auto'} onSelect={() => setSetting('auto')}>Automatic</MenuItem>
          <MenuItem icon={<Sun size={22} />} checked={setting === 'light'} onSelect={() => setSetting('light')}>Light</MenuItem>
          <MenuItem icon={<Moon size={22} />} checked={setting === 'dark'} onSelect={() => setSetting('dark')}>Dark</MenuItem>
        </MenuSection>
        <MenuDivider />
        <MenuSection title="Material">{MATERIALS.map((m) => <MenuItem key={m.value} checked={material === m.value} onSelect={() => setMaterial(m.value)}>{m.label}</MenuItem>)}</MenuSection>
      </>} /></ToolbarGroup>
    </TopBar>
  );

  return (
    <ScrollView bars={bars} background="var(--ios-bg)">
      <div className="flex flex-col gap-5 px-4 pb-[200px] pt-[112px]">
        <h1 className={cn('px-1 text-[34px]/[41px] font-bold', ink.label)}>Glass Lab</h1>

        <Section title="Liquid Lens" footer="Press and drag a piece of glass: it lifts into a lens that magnifies what is behind it.">
          <Card className="h-[232px]" radius={26}>
            <div className="absolute inset-0" style={{background: 'linear-gradient(135deg, var(--lg-blue), var(--lg-indigo) 45%, var(--lg-pink))'}} />
            <div className="absolute inset-x-0 top-4 flex justify-center">
              <Glass variant="clear" radius={20} className="flex h-10 items-center px-4"><Vibrant tone="label" className={type.headline}>Drag the glass</Vibrant></Glass>
            </div>
            <Pebble x={-92} y={26} size={[120, 76]} />
            <Pebble x={34} y={32} size={[84, 84]} radius="circle" variant="clear" />
            <Pebble x={110} y={30} size={[80, 56]} radius={22}><Vibrant tone="secondary-label" className={type.callout}>Aa</Vibrant></Pebble>
          </Card>
        </Section>

        <Section title="Glass Container" footer="Members of a container merge into one liquid shape as they come close.">
          <Card className="h-[176px]">
            <div className="absolute inset-0" style={{background: 'linear-gradient(135deg, var(--lg-green), var(--lg-teal) 50%, var(--lg-cyan))'}} />
            <GlassContainer spacing={48} animation={null}>
              <Pebble x={-52} size={[84, 84]} radius="circle" />
              <Pebble x={52} size={[84, 84]} radius="circle" />
            </GlassContainer>
          </Card>
        </Section>

        <Section title="Appearance">
          <Card className="flex flex-col gap-4 p-4">
            <Fit>{(w) => <Picker options={SCHEMES} selection={setting} onChange={setSetting} width={w} aria-label="Appearance" />}</Fit>
            <Fit>{(w) => <Picker options={MATERIALS} selection={material} onChange={setMaterial} width={w} aria-label="Material" />}</Fit>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Slider tint</span><span className={cn(type.body, ink.secondary, 'capitalize')}>{tint}</span></div>
              <Slider value={blur} onChange={(v) => { setBlur(v); if (haptics) ticks.tick(0.8 + v); }} tint={tint} step={0.05} aria-label="Intensity" style={{width: '100%'}} />
            </div>
            <div className="flex flex-wrap gap-2.5">
              {SYSTEM_COLORS.map((c) => (
                <button key={c} type="button" aria-label={c} aria-pressed={tint === c} onClick={() => setTint(c)} className="cursor-pointer rounded-full p-[3px]"
                  style={{boxShadow: tint === c ? 'inset 0 0 0 2px var(--lg-label)' : undefined}}>
                  <span className="block size-7 rounded-full" style={{background: `var(--lg-${c})`}} />
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="flex flex-col"><span className={cn(type.body, ink.label)}>Haptic ticks</span><span className={cn(type.footnote, ink.secondary)}>Synthesised by an Audio Worklet</span></span>
              <Toggle checked={haptics} onChange={(v) => { setHaptics(v); ticks.enable(v); }} tint={tint} aria-label="Haptic ticks" />
            </div>
          </Card>
        </Section>

        <Section title="Buttons">
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Button size="mini">Mini</Button><Button size="small">Small</Button><Button>Regular</Button><Button size="large">Large</Button>
            </div>
            <GlassContainer spacing={8}>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="prominent" tint={tint} glassId="p">Prominent</Button>
                <Button variant="clear" glassId="c">Clear</Button>
                <Button border="circle" icon={<Share size={24} />} aria-label="Share" glassId="s" />
                <Button variant="prominent" tint="red" border="circle" icon={<Trash size={24} />} aria-label="Delete" glassId="d" />
              </div>
            </GlassContainer>
          </Card>
        </Section>

        <Section title="Presenters" footer="Sheet, alert, popover, menus and the edit menu all present within the screen.">
          <Group>
            <Row title="Sheet" subtitle="Medium and large detents" chevron onClick={() => setSheet(true)} />
            <Row title="Alert" subtitle="Two actions" chevron onClick={() => setAlert(true)} />
            <Row title="Confirmation dialog" subtitle="Popover anchored to its button" trailing={<div ref={anchor}><Button size="small" onClick={() => setConfirm(true)}>Show</Button></div>} />
            <Row title="Menu" subtitle="With a checkmark column" trailing={
              <Menu label="Options" size="small" safeArea={SAFE}>
                <MenuItem icon={<Copy />} checked>Compact</MenuItem><MenuItem>Comfortable</MenuItem><MenuDivider /><MenuItem icon={<Trash size={22} />} destructive>Reset</MenuItem>
              </Menu>} />
          </Group>
          <ContextMenu safeArea={SAFE} className="block" menu={<><MenuItem icon={<Copy />}>Copy</MenuItem><MenuItem icon={<Share size={22} />}>Share</MenuItem><MenuDivider /><MenuItem destructive icon={<Trash size={22} />}>Delete</MenuItem></>}>
            <Card className="p-4"><p className={cn(type.body, ink.label)}>Press and hold this card for a context menu.</p></Card>
          </ContextMenu>
          <Card className="p-4"><p ref={text} className={cn('select-text', type.body, ink.label)} onPointerUp={() => requestAnimationFrame(read)}>Select a few words here to bring up the edit menu.</p></Card>
        </Section>

        <Section title="Supercircle" footer={took == null ? 'Rasterising masks in a Web Worker…' : `A 256 × 256 supercircle mask was rasterised in ${took.toFixed(1)} ms off the main thread.`}>
          <Card className="flex items-end justify-around px-3 py-5">
            <Swatch r={12} label="12" /><Swatch r={22} label="22" /><Swatch r={34} label="34" /><Swatch r={72} label="Circle" />
          </Card>
        </Section>

        <Section title="Performance">
          <Group>
            <Row title="Liquid Glass renderer" trailing={<span className={cn(type.body, ink.secondary)}>{glassSupported() ? 'WebGPU' : 'DOM fallback'}</span>} />
            <Row title="Web Worker" subtitle="Metrics, charts, search and masks" trailing={<span className={cn(type.body, ink.secondary, 'tabular-nums')}>{messages} msgs</span>} />
            <Row title="Paint Worklet" subtitle="Continuous corners for DOM surfaces" trailing={<span className={cn(type.body, paint ? ink.green : ink.secondary)}>{paint ? 'Active' : paintWorkletAvailable() ? 'Loading' : 'Unsupported'}</span>} />
            <Row title="Audio Worklet" subtitle="Haptic ticks" trailing={<span className={cn(type.body, tickOn ? ink.green : ink.secondary)}>{!audioWorkletSupported() ? 'Unsupported' : tickOn ? 'Running' : 'Idle'}</span>} />
          </Group>
        </Section>
      </div>

      <Sheet open={sheet} onOpenChange={setSheet} detents={['medium', 'large']} safeArea={SAFE}>
        <Pane className="flex flex-col gap-4 px-5 pb-10 pt-6">
          <h3 className={cn(type.title, ink.label)}>Sheet</h3>
          <p className={cn(type.body, ink.secondary)}>Drag it up, down, or away. Sheets use their own glass, with no refraction past the edges.</p>
          <Slider value={blur} onChange={setBlur} tint={tint} aria-label="Intensity" style={{width: '100%'}} />
          <div className="flex justify-center pt-2"><Button variant="prominent" tint={tint} size="large" onClick={() => setSheet(false)}>Done</Button></div>
        </Pane>
      </Sheet>
      <Alert open={alert} onOpenChange={setAlert} title="Reset Glass Lab?" message="Appearance and tint return to their defaults." safeArea={SAFE}
        actions={[{label: 'Cancel', role: 'cancel'}, {label: 'Reset', role: 'destructive', onSelect: reset}]} />
      <ConfirmationDialog open={confirm} onOpenChange={setConfirm} anchor={anchor} safeArea={SAFE}
        actions={[{label: 'Delete Preset', role: 'destructive'}, {label: 'Cancel', role: 'cancel'}]} />
      <EditMenu open={!!range} onOpenChange={(o) => { if (!o) setRange(null); }} source={range ?? {x: 0, y: 0, w: 0, h: 0}} safeArea={SAFE}
        actions={[{label: 'Copy', onSelect: () => navigator.clipboard?.writeText(String(range)).catch(() => {})}, {label: 'Look Up'}, {label: 'Share…'}]} />
    </ScrollView>
  );
}
