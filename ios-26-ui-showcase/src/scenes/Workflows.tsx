import {memo, useRef, useState} from 'react';
import {
  Alert, Button, ConfirmationDialog, ContextMenu, Menu, MenuDivider, MenuItem, MenuSection, NavigationPage, NavigationStack, Picker, Slider, Toggle,
  Toolbar, ToolbarGroup, ToolbarItem, ToolbarSpacer, useNavigation,
} from '../glass';
import {Check, Copy, Ellipsis, Pause, Play, Plus, Sort, Trash} from '../ios/icons';
import {barStyle, ink, SAFE, type} from '../ios/tokens';
import {Card, cn, Fit, GLYPHS, Group, IconTile, Row, Section} from '../ios/ui';
import {ticks} from '../worklets/worklets';
import {WORKFLOWS, type Workflow} from '../data';

type Filter = 'All' | 'Active' | 'Paused';
type Store = {list: Workflow[]; patch: (id: string, p: Partial<Workflow>) => void; remove: (ids: string[]) => void; add: (name: string) => void};

function WorkflowPage({id, store}: {id: string; store: Store}) {
  const wf = store.list.find((w) => w.id === id), nav = useNavigation(), anchor = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false), [retry, setRetry] = useState(true), [notify, setNotify] = useState(false), [ran, setRan] = useState(false);
  const schedules = ['On merge', 'Every hour', 'Every day, 02:00', 'Mondays, 09:00'];
  if (!wf) return <NavigationPage title="Workflow" tabBar="hidden" background="var(--ios-bg)"><div /></NavigationPage>;
  const Glyph = GLYPHS[wf.icon];
  const bar = (
    <Toolbar style={barStyle(false)}>{[
      <ToolbarGroup key="a">
        <ToolbarItem key="run" icon={<Play size={26} />} aria-label="Run now" onClick={() => setRan(true)} />
        <ToolbarItem key="copy" icon={<Copy size={26} />} aria-label="Duplicate" onClick={() => { store.add(`${wf.name} Copy`); nav.pop(); }} />
      </ToolbarGroup>,
      <ToolbarSpacer key="s" flexible />,
      <ToolbarGroup key="b"><ToolbarItem key="done" prominent onClick={() => nav.pop()}>{ran ? 'Done' : 'Save'}</ToolbarItem></ToolbarGroup>,
    ]}</Toolbar>
  );
  return (
    <NavigationPage title={wf.name} toolbar={bar} tabBar="hidden" background="var(--ios-bg)" trailing={
      <ToolbarGroup><ToolbarItem icon={<Ellipsis size={26} />} aria-label="More" menu={<>
        <MenuItem icon={<Play size={22} />} onSelect={() => setRan(true)}>Run Now</MenuItem>
        <MenuItem icon={<Pause size={22} />} onSelect={() => store.patch(wf.id, {enabled: false})}>Pause</MenuItem>
        <MenuDivider />
        <MenuItem icon={<Trash size={22} />} destructive onSelect={() => setAsking(true)}>Delete</MenuItem>
      </>} /></ToolbarGroup>
    }>
      <div className="flex flex-col gap-5 px-4 pb-[120px]">
        <Card className="flex items-center gap-4 p-4">
          <IconTile tint={wf.tint} size={52}><Glyph size={28} /></IconTile>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className={cn(type.headline, ink.label)}>{wf.name}</span>
            <span className={cn(type.callout, ink.secondary)}>{ran ? 'Queued just now' : `Last run ${wf.last}`}</span>
          </div>
          <Toggle checked={wf.enabled} onChange={(v) => { ticks.tick(v ? 1.4 : 0.8); store.patch(wf.id, {enabled: v}); }} aria-label="Enabled" />
        </Card>

        <Section title="Steps">
          <Group>{wf.steps.map((s, i) => (
            <Row key={s} title={s} icon={<span className={cn('flex size-7 items-center justify-center rounded-full bg-(--ios-fill-2)', type.footnote, ink.secondary)}>{i + 1}</span>} />
          ))}</Group>
        </Section>

        <Section title="Settings">
          <Card className="flex flex-col gap-4 p-4">
            <div className="flex items-center justify-between">
              <span className={cn(type.body, ink.label)}>Schedule</span>
              <Menu label={wf.schedule} size="small" safeArea={SAFE}>
                {schedules.map((s) => <MenuItem key={s} checked={wf.schedule === s} onSelect={() => store.patch(wf.id, {schedule: s})}>{s}</MenuItem>)}
              </Menu>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Timeout</span><span className={cn(type.body, ink.secondary)}>{Math.round(1 + wf.timeout * 59)} min</span></div>
              <Slider value={wf.timeout} onChange={(v) => store.patch(wf.id, {timeout: v})} aria-label="Timeout" style={{width: '100%'}} />
            </div>
            <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Retry on failure</span><Toggle checked={retry} onChange={setRetry} aria-label="Retry" /></div>
            <div className="flex items-center justify-between"><span className={cn(type.body, ink.label)}>Notify on failure</span><Toggle checked={notify} onChange={setNotify} tint="blue" aria-label="Notify" /></div>
          </Card>
        </Section>

        <div ref={anchor} className="flex justify-center pt-2"><Button tint="red" onClick={() => setAsking(true)} icon={<Trash size={22} />}>Delete Workflow</Button></div>
      </div>
      <ConfirmationDialog open={asking} onOpenChange={setAsking} anchor={anchor} safeArea={SAFE} title={`Delete ${wf.name}?`} titleVisible
        actions={[{label: 'Delete Workflow', role: 'destructive', onSelect: () => { nav.pop(); setTimeout(() => store.remove([wf.id]), 500); }}, {label: 'Cancel', role: 'cancel'}]} />
    </NavigationPage>
  );
}

const WorkflowRow = memo(function WorkflowRow({wf, editing, picked, open, toggle, pick, remove}: {wf: Workflow; editing: boolean; picked: boolean; open: () => void; toggle: (v: boolean) => void; pick: () => void; remove: () => void}) {
  const Glyph = GLYPHS[wf.icon];
  return (
    <ContextMenu safeArea={SAFE} className="block" menu={<>
      <MenuItem icon={<Play size={22} />}>Run Now</MenuItem>
      <MenuItem icon={<Copy />}>Duplicate</MenuItem>
      <MenuDivider />
      <MenuItem icon={<Trash size={22} />} destructive onSelect={remove}>Delete</MenuItem>
    </>}>
      <div className="flex min-h-[64px] items-center gap-3 px-4 py-2">
        {editing && <button type="button" aria-label="Select" aria-pressed={picked} onClick={pick}
          className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] text-white', picked ? 'border-transparent bg-(--lg-blue)' : 'border-(--ios-separator)')}>{picked && <Check size={16} />}</button>}
        <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left" onClick={editing ? pick : open}>
          <IconTile tint={wf.tint} size={36}><Glyph size={22} /></IconTile>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className={cn('truncate', type.body, ink.label)}>{wf.name}</span>
            <span className={cn('truncate', type.callout, ink.secondary)}>{wf.enabled ? wf.schedule : 'Paused'}</span>
          </span>
        </button>
        {!editing && <Toggle checked={wf.enabled} onChange={toggle} aria-label={`Enable ${wf.name}`} />}
      </div>
    </ContextMenu>
  );
});

function WorkflowsPage({store, push}: {store: Store; push: (id: string) => void}) {
  const [filter, setFilter] = useState<Filter>('All'), [sort, setSort] = useState<'recent' | 'name'>('recent'), [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]), [naming, setNaming] = useState(false), [name, setName] = useState(''), [removing, setRemoving] = useState<string[] | null>(null);
  const shown = store.list.filter((w) => filter === 'All' || (filter === 'Active') === w.enabled).sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : 0));
  const togglePick = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const done = () => { setEditing(false); setPicked([]); };
  const bar = (
    <Toolbar style={barStyle(true)}>{editing ? [
      <ToolbarGroup key="a">
        <ToolbarItem key="pause" icon={<Pause size={26} />} aria-label="Pause selected" disabled={!picked.length} onClick={() => { picked.forEach((id) => store.patch(id, {enabled: false})); done(); }} />
        <ToolbarItem key="trash" icon={<Trash size={26} />} aria-label="Delete selected" disabled={!picked.length} onClick={() => setRemoving(picked)} />
      </ToolbarGroup>,
      <ToolbarSpacer key="s" flexible />,
      <ToolbarGroup key="b"><ToolbarItem key="done" prominent onClick={done}>Done</ToolbarItem></ToolbarGroup>,
    ] : [
      <ToolbarGroup key="a"><ToolbarItem key="select" onClick={() => setEditing(true)}>Select</ToolbarItem></ToolbarGroup>,
      <ToolbarSpacer key="s" flexible />,
      <ToolbarGroup key="b"><ToolbarItem key="add" icon={<Plus />} aria-label="New workflow" onClick={() => setNaming(true)} /></ToolbarGroup>,
    ]}</Toolbar>
  );
  return (
    <NavigationPage title="Workflows" titleDisplayMode="large" background="var(--ios-bg)" toolbar={bar} trailing={
      <ToolbarGroup><ToolbarItem icon={<Sort size={26} />} aria-label="Sort" menu={
        <MenuSection title="Sort By">
          <MenuItem checked={sort === 'recent'} onSelect={() => setSort('recent')}>Recently Run</MenuItem>
          <MenuItem checked={sort === 'name'} onSelect={() => setSort('name')}>Name</MenuItem>
        </MenuSection>} /></ToolbarGroup>
    }>
      <div className="flex flex-col gap-5 px-4 pb-[220px]">
        <Fit>{(w) => <Picker options={(['All', 'Active', 'Paused'] as Filter[]).map((v) => ({value: v, label: v}))} selection={filter} onChange={setFilter} width={w} aria-label="Filter" />}</Fit>
        <Section footer={`${store.list.filter((w) => w.enabled).length} of ${store.list.length} workflows are active.`}>
          {shown.length ? (
            <Card className="divide-y-[0.5px] divide-(--ios-separator)">{shown.map((wf) => (
              <WorkflowRow key={wf.id} wf={wf} editing={editing} picked={picked.includes(wf.id)} open={() => push(wf.id)}
                toggle={(v) => { ticks.tick(v ? 1.4 : 0.8); store.patch(wf.id, {enabled: v}); }} pick={() => togglePick(wf.id)} remove={() => setRemoving([wf.id])} />
            ))}</Card>
          ) : <Card className="p-8 text-center"><span className={cn(type.body, ink.secondary)}>No {filter.toLowerCase()} workflows</span></Card>}
        </Section>
      </div>
      <Alert open={naming} onOpenChange={setNaming} title="New Workflow" message="Give your workflow a name." safeArea={SAFE}
        fields={[{placeholder: 'Workflow name', value: name, onChange: setName}]}
        actions={[{label: 'Cancel', role: 'cancel', onSelect: () => setName('')}, {label: 'Create', preferred: true, onSelect: () => { store.add(name.trim() || 'Untitled Workflow'); setName(''); }}]} />
      <Alert open={!!removing} onOpenChange={(o) => { if (!o) setRemoving(null); }} title={`Delete ${removing?.length ?? 0} workflow${(removing?.length ?? 0) > 1 ? 's' : ''}?`} message="This can't be undone." safeArea={SAFE}
        actions={[{label: 'Cancel', role: 'cancel'}, {label: 'Delete', role: 'destructive', onSelect: () => { store.remove(removing ?? []); done(); }}]} />
    </NavigationPage>
  );
}

export function Workflows() {
  const [list, setList] = useState<Workflow[]>(WORKFLOWS), [path, setPath] = useState<string[]>([]);
  const store: Store = {
    list,
    patch: (id, p) => setList((l) => l.map((w) => (w.id === id ? {...w, ...p} : w))),
    remove: (ids) => setList((l) => l.filter((w) => !ids.includes(w.id))),
    add: (n) => setList((l) => [{id: `new-${Date.now()}`, name: n, summary: 'Custom workflow', tint: 'teal', icon: 'sync', enabled: true, schedule: 'Every hour', last: 'Never', timeout: 0.3, steps: ['Start', 'Finish']}, ...l]),
  };
  return (
    <NavigationStack path={path} onPathChange={setPath} destination={(id) => <WorkflowPage id={id} store={store} />}>
      <WorkflowsPage store={store} push={(id) => setPath([id])} />
    </NavigationStack>
  );
}
