/**
 * Adaptive capture resolution (Phase 3.5).
 *
 * The renderer used to capture every HTML-in-Canvas layer at the full canvas scale (`canvas.width / cssW`, i.e. full
 * DPR — 3× on a phone). A 440×900 sheet at 3× is 3.5 MP of RGBA; at 2× it is 1.6 MP. The upload (`drawElementImageToTexture`)
 * and the later texture reads scale with pixel count, while the eye cannot tell the difference on content that is
 * mostly text blocks and fills.
 *
 * Policy:
 *   scale = min(dpr, sqrt(maxPixels / cssArea)), never below `minScale` (1 device px per CSS px) and never above dpr.
 * Hysteresis: an already-allocated texture keeps its scale unless the new one differs by more than `hysteresis`, so a
 * layer that is resized by a few pixels does not re-allocate its texture every frame.
 */
export interface CapturePolicy {
  /** Pixel budget per layer texture. Default 3.2 MP (≈ a 430×930 layer at 2.8×). */
  maxPixels: number;
  /** Lower bound in device px per CSS px. Default 1. */
  minScale: number;
  /** Relative change required before an existing texture is re-allocated. Default 0.2. */
  hysteresis: number;
  /** Hard cap (GPU limit `maxTextureDimension2D`). */
  maxDimension: number;
}

export const DEFAULT_CAPTURE_POLICY: CapturePolicy = { maxPixels: 3_200_000, minScale: 1, hysteresis: 0.2, maxDimension: 8192 };

export function captureScale(cssW: number, cssH: number, dpr: number, policy: CapturePolicy = DEFAULT_CAPTURE_POLICY, previous = 0): number {
  const area = Math.max(1, cssW * cssH);
  let s = Math.min(dpr, Math.sqrt(policy.maxPixels / area));
  s = Math.max(Math.min(policy.minScale, dpr), s);
  s = Math.min(s, policy.maxDimension / Math.max(1, cssW, cssH));
  if (previous > 0 && Math.abs(s - previous) / previous <= policy.hysteresis) return previous;
  return s;
}

export function captureSize(
  cssW: number,
  cssH: number,
  dpr: number,
  policy: CapturePolicy = DEFAULT_CAPTURE_POLICY,
  previousScale = 0,
): { w: number; h: number; scale: number } {
  const scale = captureScale(cssW, cssH, dpr, policy, previousScale);
  return {
    w: Math.max(1, Math.min(policy.maxDimension, Math.round(cssW * scale))),
    h: Math.max(1, Math.min(policy.maxDimension, Math.round(cssH * scale))),
    scale,
  };
}

/** Bytes for an RGBA8 texture, for the report. */
export const textureBytes = (w: number, h: number): number => w * h * 4;
