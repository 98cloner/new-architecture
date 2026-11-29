import {createContext, useContext, useEffect, useMemo, useState, type ReactNode} from 'react';
import {IOS26_5, IOS26_5_TINTED, type Platform} from '../glass';
import type {GlassScheme} from '../glass/palette';

export type SchemeSetting = 'auto' | 'light' | 'dark';
export type MaterialSetting = 'regular' | 'tinted';

type Appearance = {
  setting: SchemeSetting; setSetting: (s: SchemeSetting) => void;
  scheme: GlassScheme; dark: boolean;
  material: MaterialSetting; setMaterial: (m: MaterialSetting) => void;
  platform: Platform;
};
const Ctx = createContext<Appearance | null>(null);

export function AppearanceProvider({children}: {children: ReactNode}) {
  const [setting, setSetting] = useState<SchemeSetting>('auto'), [material, setMaterial] = useState<MaterialSetting>('regular');
  const [system, setSystem] = useState<GlassScheme>(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme: dark)'), on = () => setSystem(q.matches ? 'dark' : 'light');
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  const scheme: GlassScheme = setting === 'auto' ? system : setting;
  const value = useMemo<Appearance>(() => ({setting, setSetting, scheme, dark: scheme === 'dark', material, setMaterial, platform: material === 'tinted' ? IOS26_5_TINTED : IOS26_5}), [setting, scheme, material]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppearance() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAppearance must be inside <AppearanceProvider>');
  return v;
}
