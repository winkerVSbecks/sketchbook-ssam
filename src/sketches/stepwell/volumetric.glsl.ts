/** Shaders for `volumetric.ts`. World space is the well's own: z up, a unit is about a metre. */

const head = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
precision highp sampler2DShadow;
precision highp sampler2DArrayShadow;
`;

/** How far away the sky is taken to be. */
export const FAR = 95;
/** Directions the sky is sampled from, spread evenly over the dome. */
export const SKY_VIEWS = 40;
/** The box that the sky and the bounced light are worked out for. */
const volume = /* glsl */ `
uniform vec3 uBoxMin;
uniform vec3 uBoxMax;
vec3 inBox(vec3 p) { return (p - uBoxMin) / (uBoxMax - uBoxMin); }
`;

export const meshVert = /* glsl */ `${head}
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
uniform mat4 uMatrix;
invariant gl_Position;
out vec3 vPosition;
out vec3 vNormal;
void main() {
  vPosition = aPosition;
  vNormal = aNormal;
  gl_Position = uMatrix * vec4(aPosition, 1.0);
}`;

export const depthFrag = /* glsl */ `${head}
void main() {}`;

/** The stone as the sun sees it, for the light it passes on. */
export const sunFrag = /* glsl */ `${head}
in vec3 vPosition;
in vec3 vNormal;
layout(location = 0) out vec4 oPosition;
layout(location = 1) out vec4 oNormal;
void main() {
  oPosition = vec4(vPosition, 1.0);
  oNormal = vec4(vNormal, 1.0);
}`;

export const screenVert = /* glsl */ `${head}
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** One slice of the box: how much sky each place sees, and from which way most of it comes. */
export const skyFrag = /* glsl */ `${head}
${volume}
in vec2 vUv;
uniform float uSlice;
uniform sampler2DArrayShadow uViews;
uniform mat4 uViewMatrix[${SKY_VIEWS}];
uniform vec3 uViewFrom[${SKY_VIEWS}];
out vec4 oColor;
void main() {
  vec3 p = mix(uBoxMin, uBoxMax, vec3(vUv, uSlice));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < ${SKY_VIEWS}; i++) {
    vec3 q = (uViewMatrix[i] * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    float open = texture(uViews, vec4(q.xy, float(i), q.z - 0.004));
    sum += vec4(uViewFrom[i], 1.0) * open;
  }
  sum /= ${SKY_VIEWS}.0;
  oColor = vec4(sum.xyz * 0.5 + 0.5, sum.w);
}`;

/** One slice of the box: sunlight that has come off the stone once. */
export const bounceFrag = /* glsl */ `${head}
${volume}
in vec2 vUv;
uniform float uSlice;
uniform sampler2D uSunPosition;
uniform sampler2D uSunNormal;
uniform vec3 uSun;
out vec4 oColor;
const int SIDE = 20;
void main() {
  vec3 p = mix(uBoxMin, uBoxMax, vec3(vUv, uSlice));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < SIDE * SIDE; i++) {
    vec2 at = (vec2(i % SIDE, i / SIDE) + 0.5) / float(SIDE);
    vec4 q = textureLod(uSunPosition, at, 0.0);
    if (q.w == 0.0) continue;
    vec3 n = textureLod(uSunNormal, at, 0.0).xyz;
    vec3 to = q.xyz - p;
    float d2 = dot(to, to);
    vec3 w = to / sqrt(d2 + 1e-4);
    sum += vec4(w, 1.0) * max(dot(n, -w), 0.0) / (d2 + 6.0);
  }
  oColor = sum / float(SIDE * SIDE);
}`;

const light = /* glsl */ `
${volume}
uniform sampler3D uSky;
uniform sampler3D uBounce;
uniform sampler3D uNoise;
uniform sampler2DShadow uShadow;
uniform mat4 uSunMatrix;
uniform vec3 uSun;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uBounceColor;
uniform float uTexel;

float sunAt(vec3 p) {
  vec3 q = (uSunMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  return texture(uShadow, vec3(q.xy, q.z - 0.0006));
}

/** Softer the farther the edge that casts it, near enough. */
float sunSoft(vec3 p) {
  vec3 q = (uSunMatrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 2.399963;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 12.0) * 1.9 * uTexel;
    sum += texture(uShadow, vec3(q.xy + o, q.z - 0.0008));
  }
  return sum / 12.0;
}

/** Light from everywhere but the sun. */
vec3 ambient(vec3 p, vec3 n) {
  vec3 q = inBox(p + n * 0.35);
  vec4 sky = texture(uSky, q);
  vec4 bounce = texture(uBounce, q);
  float fromSky = max(0.5 * sky.w + dot(sky.xyz * 2.0 - 1.0, n), 0.0);
  float fromStone = max(0.35 * bounce.w + 0.65 * dot(bounce.xyz, n), 0.0);
  return uSkyColor * fromSky + uBounceColor * fromStone;
}
`;

export const stoneFrag = /* glsl */ `${head}
${light}
in vec3 vPosition;
in vec3 vNormal;
uniform vec3 uEye;
uniform vec3 uStone;
uniform float uWater;
uniform float uRim;
uniform float uWear;
/** 1 while drawing the reflection, which has nothing below the water in it. */
uniform float uMirror;
out vec4 oColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** Dressed stone in courses: how light each block is, and dark joints that fade before they shimmer. */
float masonry(vec2 at) {
  float row = floor(at.y / 0.375);
  float wide = 0.62 + 0.5 * hash(vec2(row, 3.0));
  float along = at.x / wide + hash(vec2(row, 9.0));
  vec2 cell = vec2(fract(along), fract(at.y / 0.375));
  vec2 edge = min(cell, 1.0 - cell) * vec2(wide, 0.375);
  float pixel = max(length(fwidth(at)), 1e-4);
  float joint = 1.0 - smoothstep(0.008, 0.016 + pixel, min(edge.x, edge.y));
  float block = 0.84 + 0.32 * hash(vec2(floor(along), row));
  return mix(block, 0.6, joint * clamp(0.05 / pixel, 0.0, 1.0));
}

void main() {
  vec3 p = vPosition;
  if (uMirror > 0.5 && p.z < uWater) discard;
  vec3 n = normalize(vNormal);
  // stains that run down the walls, and a finer grain over everything
  vec3 run = abs(n.z) > 0.5 ? p * 0.07 : p * vec3(0.11, 0.11, 0.028);
  float stain = texture(uNoise, run).r;
  float grain = texture(uNoise, p * 0.31).r * 0.6 + texture(uNoise, p * 1.13).r * 0.4;
  float damp = smoothstep(uWater + 2.6, uWater + 0.1, p.z + (stain - 0.5) * 2.4);
  vec3 stone = uStone * mix(1.0, (0.45 + 1.1 * stain) * (0.7 + 0.6 * grain), uWear);
  stone *= mix(vec3(1.0), vec3(0.42, 0.45, 0.38), damp * uWear);
  // joints on the walls only: the treads are single slabs. The palace and the arches are plastered.
  vec2 wall = abs(n.x) > 0.5 ? p.yz : p.xz;
  if (abs(n.z) < 0.5 && p.z < uRim) stone *= mix(1.0, masonry(wall), uWear);
  // treads are worn pale by feet
  stone *= mix(1.0, n.z > 0.5 ? 1.45 : 0.85, uWear);

  vec3 bump = vec3(
    texture(uNoise, p * 1.7).r, texture(uNoise, p.yzx * 1.7 + 0.3).r, texture(uNoise, p.zxy * 1.7 + 0.6).r) - 0.5;
  vec3 m = normalize(n + bump * 0.5 * uWear);
  float facing = dot(n, uSun);
  vec3 colour = ambient(p, n);
  if (facing > 0.0) colour += uSunColor * max(dot(m, uSun), 0.0) * smoothstep(0.0, 0.06, facing) * sunSoft(p + n * 0.03);
  oColor = vec4(min(colour * stone, vec3(40.0)), distance(uEye, p));
}`;

export const waterFrag = /* glsl */ `${head}
${light}
in vec3 vPosition;
uniform vec3 uEye;
uniform vec3 uDeep;
uniform vec2 uSize;
uniform float uTime;
uniform float uRipple;
uniform sampler2D uReflection;
out vec4 oColor;

const float TAU = 6.2831853;
vec2 slope(vec2 p) {
  // the noise is moved round a circle, so the ripples close with the loop
  vec2 turn = vec2(cos(uTime * TAU), sin(uTime * TAU));
  vec2 a = texture(uNoise, vec3(p * 0.13 + turn * 0.09, 0.2 + turn.x * 0.06)).rg - 0.5;
  vec2 b = texture(uNoise, vec3(p * 0.41 - turn.yx * 0.12, 0.7 + turn.y * 0.09)).rg - 0.5;
  return a + b * 0.6;
}
void main() {
  vec3 p = vPosition;
  vec3 v = normalize(uEye - p);
  vec3 n = normalize(vec3(slope(p.xy) * uRipple, 1.0));
  vec2 at = gl_FragCoord.xy / uSize + n.xy * vec2(0.35, 0.6);
  float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  // still, dark water mirrors more than its share, or the well would have no floor
  vec3 colour = texture(uReflection, at).rgb * (vec3(0.2, 0.25, 0.14) + fresnel);
  float lit = sunSoft(p);
  // algae, in slow drifts
  float bloom = texture(uNoise, vec3(p.xy * 0.09, 0.4)).r;
  colour += uDeep * (0.5 + bloom) * (ambient(p, vec3(0.0, 0.0, 1.0)) + uSunColor * lit * max(uSun.z, 0.0));
  float glint = pow(max(dot(reflect(-uSun, n), v), 0.0), 700.0);
  colour += uSunColor * lit * glint * 6.0;
  oColor = vec4(min(colour, vec3(40.0)), distance(uEye, p));
}`;

/** The air in front of everything, then the film. */
export const airFrag = /* glsl */ `${head}
${light}
in vec2 vUv;
uniform sampler2D uScene;
uniform mat4 uUnproject;
uniform vec3 uEye;
uniform vec2 uSize;
uniform float uTime;
uniform float uHaze;
uniform float uFade;
uniform float uRim;
uniform float uClouds;
uniform float uForward;
uniform float uExposure;
uniform float uContrast;
uniform float uGrain;
uniform int uSteps;
uniform vec3 uGlow;
out vec4 oColor;

const float TAU = 6.2831853;
const float FAR = ${FAR}.0;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** Dust hangs in drifts, thickest inside the well and gone a little way above it. */
float dust(vec3 p) {
  vec3 turn = vec3(cos(uTime * TAU), sin(uTime * TAU), sin(uTime * TAU)) * 0.05;
  float n = texture(uNoise, p * vec3(0.035, 0.035, 0.05) + turn).r * 0.6
    + texture(uNoise, p * 0.11 - turn * 1.7).r * 0.4;
  float thick = mix(1.0, 0.25 + 2.4 * smoothstep(0.32, 0.75, n), uClouds);
  return thick * exp(-max(p.z - uRim - 3.0, 0.0) * 0.45) * exp(-max(uRim - p.z, 0.0) * uFade);
}

vec3 film(vec3 x) {
  x *= uExposure;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec4 far = uUnproject * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 rd = normalize(far.xyz / far.w - uEye);
  vec4 scene = texture(uScene, vUv);
  float last = min(scene.a, FAR);
  float shuffle = floor(uTime * 600.0);
  vec2 at = gl_FragCoord.xy + mod(shuffle, 32.0) * 5.588238;
  float jitter = fract(52.9829189 * fract(dot(at, vec2(0.06711056, 0.00583715))));

  float c = dot(rd, uSun);
  float g = uForward;
  float phase = 0.3 + 0.7 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
  vec3 air = vec3(0.0);
  float seen = 1.0;
  float dt = last / float(uSteps);
  for (int i = 0; i < uSteps; i++) {
    vec3 p = uEye + rd * dt * (float(i) + jitter);
    float thick = uHaze * dust(p);
    if (thick < 1e-5) continue;
    vec4 sky = texture(uSky, clamp(inBox(p), 0.0, 1.0));
    vec3 got = uSunColor * sunAt(p) * phase + uGlow * sky.w;
    air += seen * got * thick * dt;
    seen *= exp(-thick * dt * 0.8);
  }
  vec3 colour = film(scene.rgb * seen + air);
  colour = pow(colour, vec3(1.0 / 2.2));
  // an S-curve about the middle grey, for deeper shade without burning the lit stairs
  colour = mix(colour, colour * colour * (3.0 - 2.0 * colour), uContrast);
  colour = mix(vec3(dot(colour, vec3(0.3, 0.6, 0.1))), colour, 0.82);
  float tone = dot(colour, vec3(0.3, 0.6, 0.1));
  float speck = hash(gl_FragCoord.xy + shuffle * vec2(17.3, 31.7)) + hash(gl_FragCoord.xy + shuffle * 13.1 + 57.0) - 1.0;
  colour += speck * uGrain * (0.3 + 2.0 * tone * (1.0 - tone));
  oColor = vec4(colour, 1.0);
}`;
