// Hand-written Pixi filters for the looks in effects.ts (WebGL only; the renderer asks for WebGL and
// draws no effects on anything else). Blur is a plain Gaussian over the sprite's alpha, sampled in
// CSS pixels: the sprites are small, so a single pass is cheaper than a separable blur's extra target.
//
// Filters are shared: every sprite with the same look uses one filter, and every see-through outline
// uses one of two pairs (pulsing or faint), so a walk frame binds a handful of programs, not one per
// person. The colors are premultiplied, as Pixi's render targets are.

import { Color, Filter, GlProgram, UniformGroup } from "pixi.js";
import type { Cutaway, CutawayAxis } from "../scene.ts";
import { ESP, GLITCH, type Look, paddingOf } from "./effects.ts";

// Every shader starts with #version 300 es: without it Pixi compiles the program as WebGL1 GLSL (it
// rewrites `in` and `texture`), where integer min/abs and indexing a vector by a variable don't exist.

// Pixi's default filter vertex shader: a quad over the filter's area, in the input texture's coordinates.
const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

void main(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  gl_Position = vec4(position, 0.0, 1.0);
  vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
}
`;

// Shared by the fragment shaders: alpha at a point (clamped to the sprite's area of the texture, which
// the padding keeps transparent at its edges) and a Gaussian blur of it, up to 3 sigmas wide.
const blur = `
uniform sampler2D uTexture;
uniform highp vec4 uInputSize; // highp, as in the vertex shader: a uniform both stages use must match
uniform vec4 uInputClamp;

const int MAX_R = 5;

vec4 at(vec2 uv) {
  return texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
}

float blurred(vec2 uv, float sigma, int channel) {
  if (sigma <= 0.0) return at(uv)[channel];
  int r = min(MAX_R, int(ceil(3.0 * sigma)));
  float sum = 0.0;
  float weights = 0.0;
  for (int y = -MAX_R; y <= MAX_R; y++) {
    for (int x = -MAX_R; x <= MAX_R; x++) {
      if (abs(x) > r || abs(y) > r) continue;
      float w = exp(-float(x * x + y * y) / (2.0 * sigma * sigma));
      sum += w * at(uv + vec2(x, y) * uInputSize.zw)[channel];
      weights += w;
    }
  }
  return sum / weights;
}
`;

// drop-shadow() under the sprite, then brightness(), then a glow (a colored drop-shadow with no offset),
// in the order CSS filter lists apply them.
const lookFragment = `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;
${blur}
uniform float uBrightness;
uniform vec4 uShadow;
uniform vec3 uShadowAt;
uniform vec4 uGlow;
uniform float uGlowSigma;
uniform float uGlowGain;
uniform float uGlowAlpha;

void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  if (uShadow.a > 0.0) {
    float a = uShadow.a * blurred(vTextureCoord - uShadowAt.xy * uInputSize.zw, uShadowAt.z, 3);
    c += vec4(uShadow.rgb * a, a) * (1.0 - c.a);
  }
  c.rgb = min(c.rgb * uBrightness, vec3(c.a));
  if (uGlow.a > 0.0) {
    float a = uGlow.a * uGlowAlpha * min(1.0, uGlowGain * blurred(vTextureCoord, uGlowSigma, 3));
    c += vec4(uGlow.rgb * a, a) * (1.0 - c.a);
  }
  finalColor = c;
}
`;

// Outline, first pass: the 1px rim just outside the silhouette (feMorphology dilate, then "out"), packed
// with the silhouette's alpha into an opaque texel for the second pass.
const rimFragment = `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;
${blur}

void main(void) {
  float grown = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) grown = max(grown, at(vTextureCoord + vec2(x, y) * uInputSize.zw).a);
  }
  float a = at(vTextureCoord).a;
  finalColor = vec4(grown * (1.0 - a), a, 0.0, 1.0);
}
`;

// Outline, second pass: the rim's glow, the faint fill and the rim, merged in that order (feMerge).
const espFragment = `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;
${blur}
uniform vec3 uColor;
uniform float uGlowSigma;
uniform float uFill;
uniform float uAlpha;

void main(void) {
  vec4 color = vec4(uColor, 1.0);
  vec4 rimAndAlpha = at(vTextureCoord);
  vec4 c = color * blurred(vTextureCoord, uGlowSigma, 0);
  float fill = uFill * rimAndAlpha.g;
  c = color * fill + c * (1.0 - fill);
  c = color * rimAndAlpha.r + c * (1.0 - rimAndAlpha.r);
  finalColor = c * uAlpha;
}
`;

// A damage flash (#708): the sprite's colour mixed toward red by uAmount, keeping its alpha. It runs before the look
// filter, so the shadow and selection glow drawn after it stay their own colours.
const flashFragment = `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec3 uColor;
uniform float uAmount;

void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  finalColor = vec4(mix(c.rgb, uColor * c.a, uAmount), c.a);
}
`;

const program = (name: string, fragment: string) => GlProgram.from({ vertex, fragment, name });

const rgba = (css: string, alpha: number): number[] => [...new Color(css).toArray().slice(0, 3), alpha];

/**
 * The filter that draws a look. Shared by every sprite with that look, so it is built once per renderer. A pulsing glow
 * takes `pulse`, the uniform group the renderer fades every frame, instead of a fixed opacity.
 */
export function lookFilter(look: Look, color: (token: string) => string, resolution: number, pulse: UniformGroup): Filter {
  const glow = look.glow;
  const shadow = look.shadow;
  return new Filter({
    glProgram: program("iso-look", lookFragment),
    resources: {
      look: new UniformGroup({
        uBrightness: { value: look.brightness, type: "f32" },
        uShadow: { value: new Float32Array(shadow ? [0, 0, 0, shadow.alpha] : [0, 0, 0, 0]), type: "vec4<f32>" },
        uShadowAt: { value: new Float32Array(shadow ? [shadow.x, shadow.y, shadow.sigma] : [0, 0, 0]), type: "vec3<f32>" },
        uGlow: { value: new Float32Array(glow ? rgba(color(glow.token), 1) : [0, 0, 0, 0]), type: "vec4<f32>" },
        uGlowSigma: { value: glow?.sigma ?? 0, type: "f32" },
        uGlowGain: { value: glow?.gain ?? 1, type: "f32" },
      }),
      glowAlpha: glow?.pulse ? pulse : new UniformGroup({ uGlowAlpha: { value: 1, type: "f32" } }),
    },
    padding: paddingOf(look),
    resolution,
    antialias: "off",
  });
}

/** The two passes of the see-through outline, at a fixed or changing opacity (`alpha`). */
export class EspFilters {
  readonly filters: Filter[];
  private readonly uniforms: UniformGroup;

  constructor(color: string, alpha: number, resolution: number) {
    this.uniforms = new UniformGroup({
      uColor: { value: new Float32Array(new Color(color).toArray().slice(0, 3)), type: "vec3<f32>" },
      uGlowSigma: { value: ESP.glowSigma, type: "f32" },
      uFill: { value: ESP.fill, type: "f32" },
      uAlpha: { value: alpha, type: "f32" },
    });
    const options = { padding: ESP.padding, resolution, antialias: "off" } as const;
    this.filters = [
      new Filter({ ...options, glProgram: program("iso-esp-rim", rimFragment), resources: {} }),
      new Filter({ ...options, glProgram: program("iso-esp", espFragment), resources: { esp: this.uniforms } }),
    ];
  }

  set alpha(alpha: number) {
    this.uniforms.uniforms.uAlpha = alpha;
  }

  destroy() {
    for (const f of this.filters) f.destroy();
  }
}

// Ordered 4x4 Bayer dither cutaway for foreground walls/doors (and props mounted to them): keeps a
// 2:1 iso-sloped stub solid at the host wall's floor line and dissolves the upper portion into a faint ghost.
const cutawayFragment = `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform vec2 uCamera;
uniform float uZoom;
uniform vec4 uCutBox;
uniform float uAxis;

float bayer4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int a = (((x ^ y) & 1) << 1) | (y & 1);
  int b = ((((x >> 1) ^ (y >> 1)) & 1) << 1) | ((y >> 1) & 1);
  return (float((a << 2) | b) + 0.5) / 16.0;
}

void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a <= 0.0) {
    finalColor = c;
    return;
  }
  vec2 worldPos = (vTextureCoord * uInputSize.xy + uOutputFrame.xy - uCamera) / uZoom;

  float floorY;
  if (uAxis < 0.5) {
    // Runs along +x (down-right): bottom-right of uCutBox is lowest.
    floorY = (uCutBox.y + uCutBox.w) - 0.5 * ((uCutBox.x + uCutBox.z) - worldPos.x);
  } else if (uAxis < 1.5) {
    // Runs along +y (down-left): bottom-left of uCutBox is lowest.
    floorY = (uCutBox.y + uCutBox.w) - 0.5 * (worldPos.x - uCutBox.x);
  } else {
    // Column / corner (xy): lowest at bottom-center of uCutBox.
    floorY = (uCutBox.y + uCutBox.w) - 0.5 * abs(worldPos.x - (uCutBox.x + 0.5 * uCutBox.z));
  }

  float h = floorY - worldPos.y;
  const float STUB_H = 18.0;
  const float FADE_H = 22.0;
  const float MIN_VIS = 0.15;

  if (h > STUB_H) {
    float t = clamp((h - STUB_H) / FADE_H, 0.0, 1.0);
    float vis = mix(1.0, MIN_VIS, t);
    ivec2 worldPx = ivec2(floor(worldPos));
    if (bayer4(worldPx) >= vis) {
      finalColor = vec4(0.0);
      return;
    }
  }
  finalColor = c;
}
`;

const AXIS_INDEX: Readonly<Record<CutawayAxis, number>> = { x: 0, y: 1, xy: 2 };

export function cutawayFilter(cut: Cutaway, camera: UniformGroup, resolution: number): Filter {
  return new Filter({
    glProgram: program("iso-cutaway", cutawayFragment),
    resources: {
      camera,
      cutaway: new UniformGroup({
        uCutBox: { value: new Float32Array([cut.x, cut.y, cut.width, cut.height]), type: "vec4<f32>" },
        uAxis: { value: AXIS_INDEX[cut.axis], type: "f32" },
      }),
    },
    padding: 0,
    resolution,
    antialias: "off",
  });
}

// A defaced room's glitch (#827): bands of the sprite, in the world's art pixels so neighbouring sprites tear along the same
// lines, moved sideways by whole pixels with red and cyan parted. Drawn over the sprite as it was, so no holes open.
const glitchFragment = `#version 300 es
in vec2 vTextureCoord;
out vec4 finalColor;

precision highp int; // the band hash needs all 32 bits, which phones only give at highp
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform vec4 uInputClamp;
uniform highp vec4 uOutputFrame;
uniform vec2 uCamera;
uniform float uZoom;
uniform float uSeed;
uniform float uShift;
uniform float uBand;
uniform float uSplit;

vec4 shifted(float px) {
  vec2 uv = vTextureCoord - vec2(px * uZoom * uInputSize.z, 0.0);
  return texture(uTexture, clamp(uv, uInputClamp.xy, uInputClamp.zw));
}

float noise(float band, float salt) {
  highp uint h = uint(int(band) + 4096) * 2246822519u ^ uint(int(uSeed) * 2 + int(salt)) * 3266489917u;
  h = (h ^ (h >> 15u)) * 739982445u;
  h = (h ^ (h >> 12u)) * 695872825u;
  return float((h ^ (h >> 15u)) & 65535u) / 65536.0;
}

void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  float worldY = (vTextureCoord.y * uInputSize.y + uOutputFrame.y - uCamera.y) / uZoom;
  float band = floor(floor(worldY) / uBand);
  if (noise(band, 0.0) < 0.5) {
    finalColor = c;
    return;
  }
  float by = floor(noise(band, 1.0) * (2.0 * uShift + 1.0)) - uShift;
  vec4 r = shifted(by + uSplit);
  vec4 g = shifted(by);
  vec4 b = shifted(by - uSplit);
  vec4 torn = vec4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
  finalColor = torn + c * (1.0 - torn.a);
}
`;

/** One clock's glitch filter, shared by every sprite in its patch: they tear together. */
export class GlitchFilter {
  readonly filter: Filter;
  private readonly uniforms: UniformGroup;

  constructor(camera: UniformGroup, resolution: number) {
    this.uniforms = new UniformGroup({
      uSeed: { value: 0, type: "f32" },
      uShift: { value: 0, type: "f32" },
      uBand: { value: GLITCH.band, type: "f32" },
      uSplit: { value: GLITCH.split, type: "f32" },
    });
    this.filter = new Filter({ glProgram: program("iso-glitch", glitchFragment), resources: { camera, glitch: this.uniforms }, padding: 0, resolution, antialias: "off" });
  }

  /** Which way the bands go (`seed`, a whole number) and how far at most (`shift`, art pixels). */
  set(seed: number, shift: number) {
    this.uniforms.uniforms.uSeed = seed;
    this.uniforms.uniforms.uShift = shift;
  }

  /** Room for the furthest band at the world's zoom, as padding is in the renderer's pixels. */
  set zoom(zoom: number) {
    this.filter.padding = Math.ceil((GLITCH.shift + GLITCH.split) * zoom);
  }

  destroy() {
    this.filter.destroy();
  }
}

/** One sprite's damage flash: its own filter, as each flash fades on its own clock; dropped once the flash is over. */
export class FlashFilter {
  readonly filter: Filter;
  private readonly uniforms: UniformGroup;

  constructor(color: string, resolution: number) {
    this.uniforms = new UniformGroup({
      uColor: { value: new Float32Array(new Color(color).toArray().slice(0, 3)), type: "vec3<f32>" },
      uAmount: { value: 0, type: "f32" },
    });
    this.filter = new Filter({ glProgram: program("iso-flash", flashFragment), resources: { flash: this.uniforms }, padding: 0, resolution, antialias: "off" });
  }

  set amount(amount: number) {
    this.uniforms.uniforms.uAmount = amount;
  }

  destroy() {
    this.filter.destroy();
  }
}
