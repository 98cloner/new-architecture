/**
 * Lab shaders. They mirror the *structure and cost profile* of liquid-gpu's pipeline (layer quads, half-res mip-chain
 * backdrop, SDF glass with mip blur + refraction + rim + shadow) — not its exact UIKit-derived constants.
 * The glass blur is ONE mip-level 4-tap box read (+1 fill read), exactly like the repo's `tap()`; there is no
 * 17-tap loop to replace (see CHANGELOG, "Not changed").
 */
const COMMON = /* wgsl */ `
struct G { canvas: vec4f, bd: vec4f };   // canvas: cssW, cssH, dpr, _ ; bd: w, h, mips, scale
@group(0) @binding(0) var<uniform> g: G;
fn sdRound(p: vec2f, b: vec2f, r: f32) -> f32 {
  let q = abs(p) - b + vec2f(r);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
fn toClip(p: vec2f) -> vec4f { return vec4f(p.x / g.canvas.x * 2.0 - 1.0, 1.0 - p.y / g.canvas.y * 2.0, 0.0, 1.0); }
`;

export const LAYER_WGSL = /* wgsl */ `${COMMON}
struct L { rect: vec4f, p: vec4f };       // rect: x y w h (css) ; p: opacity, radius
@group(0) @binding(1) var<uniform> l: L;
@group(0) @binding(2) var tex: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  var o: VOut;
  o.pos = toClip(l.rect.xy + c * l.rect.zw);
  o.uv = c;
  return o;
}
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let local = (in.uv - 0.5) * l.rect.zw;
  let d = sdRound(local, l.rect.zw * 0.5, l.p.y);
  let a = clamp(0.5 - d, 0.0, 1.0) * l.p.x;
  let c = textureSample(tex, samp, in.uv);       // element images arrive straight alpha
  return vec4f(c.rgb * c.a, c.a) * a;
}
`;

export const GLASS_WGSL = /* wgsl */ `${COMMON}
struct S { rect: vec4f, p: vec4f, tint: vec4f, bounds: vec4f };  // rect: cx cy hw hh ; p: radius press opacity blur
@group(0) @binding(1) var<uniform> s: S;
@group(0) @binding(2) var backdrop: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
struct VOut { @builtin(position) pos: vec4f, @location(0) css: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let c = vec2f(f32(vi & 1u), f32(vi >> 1u));
  let p = mix(s.bounds.xy, s.bounds.zw, c);
  var o: VOut;
  o.pos = toClip(p);
  o.css = p;
  return o;
}
fn lodFor(rPt: f32) -> f32 {
  let r = rPt * g.canvas.z * g.bd.w;               // radius in backdrop texels
  return clamp(log2(max(r, 1.0)), 0.0, g.bd.z - 1.0);
}
fn tap(uv: vec2f, lod: f32) -> vec3f {
  let o = 0.5 * exp2(lod) / g.bd.xy;
  return 0.25 * (textureSampleLevel(backdrop, samp, uv + vec2f(-o.x, -o.y), lod).rgb
               + textureSampleLevel(backdrop, samp, uv + vec2f( o.x, -o.y), lod).rgb
               + textureSampleLevel(backdrop, samp, uv + vec2f(-o.x,  o.y), lod).rgb
               + textureSampleLevel(backdrop, samp, uv + vec2f( o.x,  o.y), lod).rgb);
}
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let sc = 1.0 + 0.04 * s.p.y;
  let hb = s.rect.zw * sc;
  let p = in.css - s.rect.xy;
  let r = min(s.p.x * sc, min(hb.x, hb.y));
  let d = sdRound(p, hb, r);
  let inside = clamp(0.5 - d, 0.0, 1.0);
  let sh = exp(-max(d, 0.0) / 14.0) * 0.22 * (1.0 - inside);
  if (inside <= 0.0 && sh < 0.004) { return vec4f(0.0); }
  let e = 1.0;
  let n = normalize(vec2f(sdRound(p + vec2f(e, 0.0), hb, r) - sdRound(p - vec2f(e, 0.0), hb, r),
                          sdRound(p + vec2f(0.0, e), hb, r) - sdRound(p - vec2f(0.0, e), hb, r)) + vec2f(1e-5));
  let edge = clamp(-d / 18.0, 0.0, 1.0);
  let refr = (1.0 - edge) * (1.0 - edge) * 14.0;
  let uv = (in.css + n * refr) / g.canvas.xy;
  let lod = lodFor(s.p.w);
  var col = tap(uv, lod);
  col = 0.5 * (col + tap(uv + 0.004 * n, lod + 1.0));       // blur fill (2 reads)
  let luma = dot(col, vec3f(0.2126, 0.7152, 0.0722));
  col = mix(vec3f(luma), col, 1.25);                         // saturate
  col = mix(col, vec3f(1.0), 0.14) + s.tint.rgb * s.tint.a;
  let rim = smoothstep(1.6, 0.0, abs(d + 1.0)) * (0.35 + 0.65 * max(0.0, dot(n, vec2f(-0.55, -0.83))));
  let rgb = (col + vec3f(rim * 0.55)) * inside;
  let a = (inside + sh) * s.p.z;
  return vec4f(rgb * s.p.z, a);
}
`;

export const DOWN_WGSL = /* wgsl */ `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(q[vi], 0.0, 1.0);
  o.uv = q[vi] * vec2f(0.5, -0.5) + vec2f(0.5);
  return o;
}
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let o = 1.0 / vec2f(textureDimensions(src, 0));
  return 0.25 * (textureSampleLevel(src, samp, in.uv + vec2f(-o.x, -o.y), 0.0)
               + textureSampleLevel(src, samp, in.uv + vec2f( o.x, -o.y), 0.0)
               + textureSampleLevel(src, samp, in.uv + vec2f(-o.x,  o.y), 0.0)
               + textureSampleLevel(src, samp, in.uv + vec2f( o.x,  o.y), 0.0));
}
`;

/** Replaces the pixels inside the scissor with transparent black (loadOp cannot clear a sub-rectangle). */
export const CLEAR_WGSL = /* wgsl */ `
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(q[vi], 0.0, 1.0);
}
@fragment fn fs() -> @location(0) vec4f { return vec4f(0.0); }
`;
