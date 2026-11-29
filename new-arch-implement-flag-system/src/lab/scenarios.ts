import type { SceneModel } from './model';

export interface Scenario {
  id: 'idle' | 'one' | 'five' | 'all' | 'recapture';
  label: string;
  description: string;
  /** Mutate the model through its setters for frame `i`. Must be a no-op when nothing should change. */
  step(model: SceneModel, i: number): void;
}

const base = new WeakMap<object, { cx: number; cy: number }>();
const home = (g: { cx: number; cy: number }) => {
  let b = base.get(g);
  if (!b) base.set(g, (b = { cx: g.cx, cy: g.cy }));
  return b;
};
const wobble = (model: SceneModel, idx: number, i: number) => {
  const g = model.glass[idx];
  if (!g) return;
  const b = home(g);
  g.cx = b.cx + Math.sin(i * 0.11 + idx) * 22;
  g.cy = b.cy + Math.cos(i * 0.09 + idx) * 12;
};

export const SCENARIOS: Scenario[] = [
  { id: 'idle', label: 'بی‌حرکت (۲۰ شیشه)', description: 'هیچ چیز تغییر نمی‌کند، اما فریم درخواست می‌شود (hover، onpaint کاذب، resize-observer).', step: () => {} },
  { id: 'one', label: 'فقط ۱ شیشه حرکت می‌کند', description: 'سناریوی هدف فاز ۱: بقیهٔ شیشه‌ها نباید وارد Command Encoder شوند.', step: (m, i) => wobble(m, 0, i) },
  { id: 'five', label: '۵ شیشه حرکت می‌کنند', description: 'تغییر محلی چند شیشه (ناحیهٔ آسیب = اجتماع Bounds ها).', step: (m, i) => [0, 1, 2, 3, 4].forEach((k) => wobble(m, k, i)) },
  { id: 'all', label: 'همهٔ شیشه‌ها حرکت می‌کنند', description: 'بدترین حالت: Dirty tracking نباید از خط پایه بدتر شود.', step: (m, i) => m.glass.forEach((_, k) => wobble(m, k, i)) },
  {
    id: 'recapture',
    label: 'بازکپچر محتوای ۳ لایه',
    description: 'هر فریم HTML سه لایه تغییر می‌کند (آپلود تکسچر). برای رزولوشن تطبیقی.',
    step: (m, i) => [1, 2, 3].forEach((k) => m.layers[k]?.invalidateContent() ?? i),
  },
];
