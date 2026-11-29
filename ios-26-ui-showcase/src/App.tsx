import {useMemo, useState} from 'react';
import {GlassRoot, Tab, TabView} from './glass';
import {AppearanceProvider, useAppearance} from './ios/appearance';
import {Grid, House, Stack, Waves} from './ios/icons';
import {FONT} from './ios/Pane';
import {SAFE, tokenVars} from './ios/tokens';
import {StatusBar} from './ios/ui';
import {Fallback} from './Fallback';
import {usePerfFlags} from './runtime/flags';
import {Applications} from './scenes/Applications';
import {Dashboard} from './scenes/Dashboard';
import {GlassLab} from './scenes/GlassLab';
import {Workflows} from './scenes/Workflows';

function Showcase() {
  const {scheme, dark, platform} = useAppearance(), [tab, setTab] = useState('dashboard');
  const bindGroupCache = usePerfFlags().effective.bindGroupCache, perf = useMemo(() => ({bindGroupCache}), [bindGroupCache]);
  return (
    <div className="fixed inset-0 flex justify-center bg-(--ios-bg)" style={{...tokenVars(scheme), colorScheme: scheme}}>
      <div className="h-full w-full max-w-[430px]">
        {/* tokens live on the canvas so everything the root draws or presents (sheets, menus, popovers) inherits them */}
        <GlassRoot dark={dark} platform={platform} perf={perf} unsupported={<Fallback />}
          style={{width: '100%', height: '100%', ...tokenVars(scheme), fontFamily: FONT, color: 'var(--lg-label)'}}>
          <div className="absolute inset-0 bg-(--ios-bg)">
            <TabView selection={tab} onSelectionChange={setTab} safeArea={SAFE}>
              <Tab value="dashboard" title="Dashboard" icon={<House />}><Dashboard active={tab === 'dashboard'} /></Tab>
              <Tab value="workflows" title="Workflows" icon={<Waves />}><Workflows /></Tab>
              <Tab value="applications" title="Applications" icon={<Grid />}><Applications /></Tab>
              <Tab value="lab" title="Glass Lab" icon={<Stack />}><GlassLab /></Tab>
            </TabView>
            <StatusBar />
          </div>
        </GlassRoot>
      </div>
    </div>
  );
}

export default function App() {
  return <AppearanceProvider><Showcase /></AppearanceProvider>;
}
