import {memo, useMemo, useState} from 'react';
import {
  Button, ContextMenu, MenuDivider, MenuItem, MenuSubmenu, NavigationPage, NavigationStack, Picker, SearchBar, Toolbar, ToolbarGroup, ToolbarItem, ToolbarSpacer,
  useNavigation,
} from '../glass';
import {Copy, Folder, Info, Share, Trash} from '../ios/icons';
import {useRank} from '../ios/perf';
import {barStyle, ink, SAFE, type} from '../ios/tokens';
import {AppIcon, Card, cn, Fit, Group, Row, Section} from '../ios/ui';
import {APPS, type AppItem} from '../data';

type Tab = AppItem['category'];
const TABS: Tab[] = ['Installed', 'Updates', 'Store'];
const CATALOGUE = APPS.map((a) => ({id: a.id, text: `${a.name} ${a.category} ${a.blurb}`}));

type Store = {apps: AppItem[]; install: (id: string) => void; remove: (id: string) => void};

const Tile = memo(function Tile({app, open, remove}: {app: AppItem; open: () => void; remove: () => void}) {
  return (
    <ContextMenu safeArea={SAFE} className="block" menu={<>
      <MenuItem icon={<Info size={22} />} onSelect={open}>App Details</MenuItem>
      <MenuItem icon={<Share size={22} />}>Share App</MenuItem>
      <MenuSubmenu title="Add to Collection" icon={<Folder />}><MenuItem>Operations</MenuItem><MenuItem>On-call</MenuItem><MenuItem>Favorites</MenuItem></MenuSubmenu>
      <MenuDivider />
      <MenuItem icon={<Trash size={22} />} destructive onSelect={remove}>Remove App</MenuItem>
    </>}>
      <button type="button" className="flex w-full cursor-pointer flex-col items-center gap-1.5 text-center" onClick={open}>
        <AppIcon tint={app.tint} glyph={app.glyph} size={60} />
        <span className={cn('w-full truncate', type.caption, ink.label)}>{app.name}</span>
      </button>
    </ContextMenu>
  );
});

function AppPage({id, store}: {id: string; store: Store}) {
  const app = store.apps.find((a) => a.id === id), nav = useNavigation();
  if (!app) return <NavigationPage title="App" tabBar="hidden" background="var(--ios-bg)"><div /></NavigationPage>;
  const label = app.category === 'Installed' ? 'Open' : app.category === 'Updates' ? 'Update' : 'Get';
  const bar = (
    <Toolbar style={barStyle(false)}>{[
      <ToolbarGroup key="a">
        <ToolbarItem key="share" icon={<Share />} aria-label="Share" />
        <ToolbarItem key="copy" icon={<Copy size={26} />} aria-label="Copy link" />
      </ToolbarGroup>,
      <ToolbarSpacer key="s" flexible />,
      <ToolbarGroup key="b"><ToolbarItem key="go" prominent onClick={() => (label === 'Open' ? nav.pop() : store.install(app.id))}>{label}</ToolbarItem></ToolbarGroup>,
    ]}</Toolbar>
  );
  return (
    <NavigationPage title={app.name} toolbar={bar} tabBar="hidden" background="var(--ios-bg)">
      <div className="flex flex-col gap-5 px-4 pb-[120px]">
        <div className="flex items-center gap-4 pt-1">
          <AppIcon tint={app.tint} glyph={app.glyph} size={96} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className={cn(type.title, ink.label)}>{app.name}</span>
            <span className={cn(type.callout, ink.secondary)}>{app.category === 'Store' ? 'Available' : app.category}</span>
            <div className="pt-1"><Button size="small" variant="prominent" onClick={() => (label === 'Open' ? nav.pop() : store.install(app.id))}>{label}</Button></div>
          </div>
        </div>
        <Card className="p-4"><p className={cn(type.body, ink.label)}>{app.blurb}</p></Card>
        <Section title="Information">
          <Group>
            <Row title="Version" trailing={<span className={cn(type.body, ink.secondary)}>{app.version}</span>} />
            <Row title="Size" trailing={<span className={cn(type.body, ink.secondary)}>{app.size}</span>} />
            <Row title="Category" trailing={<span className={cn(type.body, ink.secondary)}>{app.category}</span>} />
          </Group>
        </Section>
      </div>
    </NavigationPage>
  );
}

function ApplicationsPage({store, push}: {store: Store; push: (id: string) => void}) {
  const [tab, setTab] = useState<Tab>('Installed'), [query, setQuery] = useState('');
  const ranked = useRank(CATALOGUE, query), searching = query.trim().length > 0;
  const byId = useMemo(() => new Map(store.apps.map((a) => [a.id, a])), [store.apps]);
  const results = searching ? (ranked ?? []).map((id) => byId.get(id)).filter((a): a is AppItem => !!a) : [];
  const list = store.apps.filter((a) => a.category === tab);
  return (
    <NavigationPage title="Applications" titleDisplayMode="large" background="var(--ios-bg)" toolbar={<SearchBar text={query} onTextChange={setQuery} prompt="Search apps" style={barStyle(true)} />}>
      <div className="flex flex-col gap-5 px-4 pb-[220px]">
        {!searching && <Fit>{(w) => <Picker options={TABS.map((t) => ({value: t, label: t}))} selection={tab} onChange={setTab} width={w} aria-label="Section" />}</Fit>}

        {searching ? (
          <Section title={results.length ? `${results.length} Result${results.length > 1 ? 's' : ''}` : undefined}>
            {results.length ? (
              <Group>{results.map((a) => <Row key={a.id} icon={<AppIcon tint={a.tint} glyph={a.glyph} size={44} />} title={a.name} subtitle={a.blurb} chevron onClick={() => push(a.id)} />)}</Group>
            ) : <Card className="p-8 text-center"><span className={cn(type.body, ink.secondary)}>No Results for “{query}”</span></Card>}
          </Section>
        ) : tab === 'Installed' ? (
          <Card className="grid grid-cols-4 gap-x-2 gap-y-5 px-3 py-5">
            {list.map((a) => <Tile key={a.id} app={a} open={() => push(a.id)} remove={() => store.remove(a.id)} />)}
          </Card>
        ) : tab === 'Updates' ? (
          <Section footer="Updates install in the background.">
            {list.length ? (
              <Group>{list.map((a) => (
                <Row key={a.id} icon={<AppIcon tint={a.tint} glyph={a.glyph} size={48} />} title={a.name} subtitle={`Version ${a.version} · ${a.size}`} onClick={() => push(a.id)}
                  trailing={<Button size="small" variant="prominent" onClick={() => store.install(a.id)}>Update</Button>} />
              ))}</Group>
            ) : <Card className="p-8 text-center"><span className={cn(type.body, ink.secondary)}>Everything is up to date</span></Card>}
          </Section>
        ) : (
          <Section title="Discover">
            {list.length ? (
              <Group>{list.map((a) => (
                <Row key={a.id} icon={<AppIcon tint={a.tint} glyph={a.glyph} size={48} />} title={a.name} subtitle={a.blurb} onClick={() => push(a.id)}
                  trailing={<Button size="small" onClick={() => store.install(a.id)}>Get</Button>} />
              ))}</Group>
            ) : <Card className="p-8 text-center"><span className={cn(type.body, ink.secondary)}>You have every app</span></Card>}
          </Section>
        )}
      </div>
    </NavigationPage>
  );
}

export function Applications() {
  const [apps, setApps] = useState<AppItem[]>(APPS), [path, setPath] = useState<string[]>([]);
  const store: Store = {
    apps,
    install: (id) => setApps((l) => l.map((a) => (a.id === id ? {...a, category: 'Installed'} : a))),
    remove: (id) => setApps((l) => l.map((a) => (a.id === id ? {...a, category: 'Store'} : a))),
  };
  return (
    <NavigationStack path={path} onPathChange={setPath} destination={(id) => <AppPage id={id} store={store} />}>
      <ApplicationsPage store={store} push={(id) => setPath([id])} />
    </NavigationStack>
  );
}
