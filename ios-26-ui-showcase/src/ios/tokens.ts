import type {CSSProperties} from 'react';
import {paletteVars, type GlassScheme} from '../glass/palette';

/**
 * iOS 26 design tokens.
 *  - system colours and label levels: the library's own palette (`paletteVars` → `--lg-*`)
 *  - grouped backgrounds, surfaces, separators and fills: the repo's DESIGN.md palette
 */
const SURFACES: Record<GlassScheme, Record<string, string>> = {
  light: {
    '--ios-bg': '#f2f2f7', '--ios-surface': '#ffffff', '--ios-surface-2': '#f2f2f7',
    '--ios-separator': 'rgba(60, 60, 67, 0.29)', '--ios-fill': 'rgba(120, 120, 128, 0.16)', '--ios-fill-2': 'rgba(120, 120, 128, 0.12)',
  },
  dark: {
    '--ios-bg': '#000000', '--ios-surface': '#1c1c1e', '--ios-surface-2': '#2c2c2e',
    '--ios-separator': 'rgba(84, 84, 88, 0.65)', '--ios-fill': 'rgba(120, 120, 128, 0.36)', '--ios-fill-2': 'rgba(120, 120, 128, 0.24)',
  },
};

export const tokenVars = (scheme: GlassScheme): CSSProperties => ({...paletteVars(scheme), ...SURFACES[scheme]}) as CSSProperties;

/** Native type ramp (pt → px, line-height) from the repo's DESIGN.md. */
export const type = {
  largeTitle: 'text-[28px]/[34px] font-bold',
  title: 'text-[22px]/[26px] font-semibold',
  headline: 'text-[17px]/[22px] font-semibold',
  body: 'text-[17px]/[22px]',
  callout: 'text-[15px]/[20px]',
  footnote: 'text-[13px]/[18px]',
  caption: 'text-[12px]/[16px]',
  eyebrow: 'text-[13px]/[16px] font-semibold uppercase tracking-[0.02em]',
} as const;

/** Colour utilities bound to the tokens above. */
export const ink = {
  label: 'text-(color:--lg-label)',
  secondary: 'text-(color:--lg-secondary-label)',
  tertiary: 'text-(color:--lg-tertiary-label)',
  blue: 'text-(color:--lg-blue)',
  red: 'text-(color:--lg-red)',
  green: 'text-(color:--lg-green)',
} as const;

/** Layout rhythm: 16 px page margin, 8 px grid, 26 px card radius (DESIGN.md). */
export const RADIUS = {card: 26, control: 18, icon: 13.5} as const;
/** Screen safe area passed to every presenting component: [top, right, bottom, left]. */
export const SAFE: [number, number, number, number] = [62, 0, 34, 0];
/** Bottom-toolbar offset: above the tab bar on root pages, near the edge on pushed pages. */
export const barStyle = (root: boolean) => ({left: 16, right: 16, bottom: root ? 96 : 16});
export const SYSTEM_COLORS = ['red', 'orange', 'yellow', 'green', 'mint', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'brown'] as const;
export type SystemTint = (typeof SYSTEM_COLORS)[number];
