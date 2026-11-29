/**
 * Worklet APIs, registered from Blob URLs so the single-file build stays self-contained.
 *  - CSS Paint Worklet  `ios-squircle`: an iOS continuous-corner (supercircle) mask, painted off the main thread
 *  - Audio Worklet      `glass-tick` : a tiny haptic-style tick synthesised on the audio rendering thread
 */

const PAINT = /* js */ `
const K = 1.5286649465560913; // the supercircle extent used by the library's supercircle.ts
registerPaint('ios-squircle', class {
  static get inputProperties() { return ['--squircle-radius']; }
  paint(ctx, size, props) {
    const w = size.width, h = size.height;
    const r = Math.min(parseFloat(props.get('--squircle-radius').toString()) || 26, Math.min(w, h) / 2);
    const e = Math.min(r * K, w / 2, h / 2), N = 18, n = 5;
    ctx.beginPath();
    ctx.moveTo(e, 0);
    ctx.lineTo(w - e, 0);
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; ctx.lineTo(w - e + e * Math.pow(Math.sin(a), 2 / n), e - e * Math.pow(Math.cos(a), 2 / n)); }
    ctx.lineTo(w, h - e);
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; ctx.lineTo(w - e + e * Math.pow(Math.cos(a), 2 / n), h - e + e * Math.pow(Math.sin(a), 2 / n)); }
    ctx.lineTo(e, h);
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; ctx.lineTo(e - e * Math.pow(Math.sin(a), 2 / n), h - e + e * Math.pow(Math.cos(a), 2 / n)); }
    ctx.lineTo(0, e);
    for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; ctx.lineTo(e - e * Math.pow(Math.cos(a), 2 / n), e - e * Math.pow(Math.sin(a), 2 / n)); }
    ctx.closePath();
    ctx.fillStyle = '#000';
    ctx.fill();
  }
});`;

const AUDIO = /* js */ `
class GlassTick extends AudioWorkletProcessor {
  constructor() {
    super();
    this.t = -1; this.f = 1800; this.g = 0.05;
    this.port.onmessage = (e) => { this.t = 0; this.f = e.data.f; this.g = e.data.g; };
  }
  process(_inputs, outputs) {
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      if (this.t >= 0) {
        const env = Math.exp(-this.t * 1100);
        out[i] = Math.sin(2 * Math.PI * this.f * this.t) * env * this.g;
        this.t += 1 / sampleRate;
        if (env < 0.001) this.t = -1;
      } else out[i] = 0;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}
registerProcessor('glass-tick', GlassTick);`;

const blobURL = (code: string) => URL.createObjectURL(new Blob([code], {type: 'text/javascript'}));

type PaintCapable = {paintWorklet?: {addModule(url: string): Promise<void>}};
let paint: Promise<boolean> | null = null;
/** Registers the `ios-squircle` paint worklet; resolves true when `paint(ios-squircle)` can be used. */
export function registerSquirclePaint(): Promise<boolean> {
  paint ??= (async () => {
    try {
      const pw = (CSS as unknown as PaintCapable).paintWorklet;
      if (!pw || !CSS.supports('mask-image', 'paint(ios-squircle)')) return false;
      await pw.addModule(blobURL(PAINT));
      return true;
    } catch { return false; }
  })();
  return paint;
}

export const paintWorkletSupported = () => typeof CSS !== 'undefined' && !!(CSS as unknown as PaintCapable).paintWorklet;
export const audioWorkletSupported = () => typeof AudioContext !== 'undefined' && typeof AudioWorkletNode !== 'undefined';

let context: AudioContext | null = null, node: AudioWorkletNode | null = null, ready: Promise<boolean> | null = null, enabled = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const ticks = {
  enabled: () => enabled,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
  /** Starts the audio rendering thread (needs a user gesture) and loads the worklet. */
  async enable(on: boolean) {
    enabled = on; emit();
    if (!on || !audioWorkletSupported()) return;
    ready ??= (async () => {
      try {
        context = new AudioContext({latencyHint: 'interactive'});
        await context.audioWorklet.addModule(blobURL(AUDIO));
        node = new AudioWorkletNode(context, 'glass-tick', {numberOfOutputs: 1, outputChannelCount: [2]});
        node.connect(context.destination);
        return true;
      } catch { enabled = false; emit(); return false; }
    })();
    await ready;
    if (context?.state === 'suspended') await context.resume();
    this.tick(1.3);
  },
  /** One tick; `pitch` scales its frequency (slider position, say). */
  tick(pitch = 1) {
    if (!enabled || !node) return;
    node.port.postMessage({f: 1500 * pitch, g: 0.08});
  },
};
