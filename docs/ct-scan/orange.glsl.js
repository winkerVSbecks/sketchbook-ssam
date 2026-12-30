// The orange from the sketch (src/sketches/ct-scan/anatomy.wgsl.ts), moved to GLSL so that it
// runs on any phone. `layers` and `stretch` are only here to take it apart.
export const tools = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
#define TAU 6.2831853
uniform float layers, stretch, soft;
vec3 hash33(vec3 c){
  uvec3 v = uvec3(ivec3(floor(c)) + 131) * 1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v >> 16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return vec3(v) / 4294967296.0;
}
vec3 hash3(float n){ return hash33(vec3(n, 17.0, 5.0)); }
float h1(vec3 c){ return hash33(c).x; }
float noise(vec3 p){
  vec3 i = floor(p), f = p - i, w = f*f*(3.0 - 2.0*f); vec2 e = vec2(0, 1);
  return mix(mix(mix(h1(i), h1(i+e.yxx), w.x), mix(h1(i+e.xyx), h1(i+e.yyx), w.x), w.y),
             mix(mix(h1(i+e.xxy), h1(i+e.yxy), w.x), mix(h1(i+e.xyy), h1(i+1.0), w.x), w.y), w.z);
}
float fbm(vec3 p){ return noise(p)*0.55 + noise(p*2.1+7.0)*0.3 + noise(p*4.3+3.0)*0.15; }
float smax(float a, float b, float k){ float h = max(k-abs(a-b), 0.0)/k; return max(a,b) + h*h*k*0.25; }
float ellipsoid(vec3 p, vec3 r){ float a = length(p/r), b = length(p/(r*r)); return a*(a-1.0)/max(b,1e-4); }
vec3 facing(vec3 p, float a){ float c = cos(a), s = sin(a); return vec3(p.x*c+p.z*s, p.y, -p.x*s+p.z*c); }
float tone(float v){ v = clamp(v, 0.0, 1.0); return v*v*v; } // even steps to the eye
float lay(float under, float d, float tissue){ return mix(tissue, under, smoothstep(-soft, soft, d)); }
struct Cell { float wall; vec3 from; vec3 own; };
Cell cells(vec3 p, float jitter){
  vec3 home = floor(p), at = home, mid = home; float best = 1e9;
  for (int n = 0; n < 27; n++) {
    vec3 c = home + vec3(n%3, (n/3)%3, n/9) - 1.0, m = c + 0.5 + (hash33(c)-0.5)*jitter;
    float d = dot(p-m, p-m); if (d < best) { best = d; mid = m; at = c; }
  }
  Cell o; o.from = p - mid; o.own = hash33(at + 91.0); o.wall = 1e9;
  for (int n = 0; n < 125; n++) {
    vec3 c = at + vec3(n%5, (n/5)%5, n/25) - 2.0, m = c + 0.5 + (hash33(c)-0.5)*jitter, ab = m - mid;
    if (dot(ab,ab) > 1e-5) o.wall = min(o.wall, dot(0.5*(mid+m)-p, normalize(ab)));
  }
  return o;
}
struct Sector { float wall, id, mid; };
Sector sectors(vec3 p, float count, float uneven, float salt){
  float rho = length(p.xz), a = atan(p.z, p.x), below = -1e9, above = 1e9; Sector s = Sector(1e9, 0.0, 0.0);
  for (float k = 0.0; k < count; k += 1.0) {
    float turn = a - (k + (hash3(k+salt).x-0.5)*uneven)*TAU/count;
    s.wall = min(s.wall, cos(turn) > 0.0 ? abs(rho*sin(turn)) : rho);
    float behind = turn - TAU*floor(turn/TAU);
    if (-behind > below) { below = -behind; s.id = k; }
    above = min(above, TAU - behind);
  }
  s.mid = a + 0.5*(below+above); return s;
}
float orange(vec3 p){
  if (dot(p,p) > 1.5) return 0.0;
  float rho = length(p.xz); vec3 q = vec3(p.x, p.y*1.07, p.z); float r = length(q); vec3 dir = q/max(r,1e-4);
  float body = r - 1.0 - (noise(p*2.5)-0.5)*0.05 + 0.07*exp(-rho*rho/0.018);
  if (body > 0.05) return 0.0;
  // 1. peel, with oil glands
  Cell pit = cells(dir*21.0, 0.8); float away = length(pit.from)/21.0;
  float x = lay(0.0, body + 0.012*exp(-away*away*5000.0), 0.6);
  x = lay(x, length(vec2(away, (body+0.036)*0.8)) - 0.014 - 0.006*pit.own.x, 0.34);
  if (layers < 2.0) return x;
  // 2. pith
  float inner = r - 0.845 - (noise(p*4.0)-0.5)*0.03;
  x = lay(x, body + 0.062 + 0.012*noise(p*22.0), 0.17 + 0.2*fbm(p*17.0));
  if (layers < 3.0) return x;
  // 3. segments
  float count = 9.0 + floor(hash3(3.0).x*3.99);
  Sector s = sectors(facing(p, 0.16*sin(p.y*2.3+1.0)), count, 0.55, 40.0);
  float column = 0.1 + 0.05*smoothstep(0.35, 0.8, abs(p.y)) + 0.03*noise(p*6.0);
  float segment = smax(smax(inner+0.012, 0.013-s.wall, 0.09), column-rho, 0.07);
  x = lay(x, segment-0.011, 0.57);
  x = lay(x, segment, 0.47);
  if (layers < 4.0) return x;
  // 4. juice sacs
  vec3 l = vec3(p.x, p.y*0.8, p.z); float a2 = max(length(l), 0.02);
  Cell sac = cells(l/a2*pow(a2, stretch)*7.4 + s.id*19.0, 0.95);
  float juice = 0.47 + 0.09*sac.own.x + 0.05*(noise(p*30.0)-0.5);
  x = lay(x, segment, mix(0.22, juice, smoothstep(0.012, 0.055, sac.wall)));
  if (layers < 5.0) return x;
  // 5. pips
  for (float j = 0.0; j < 2.0; j += 1.0) {
    vec3 own = hash3(s.id*2.0+j+60.0);
    if (own.x < 0.55) {
      vec3 at = facing(p, s.mid) - vec3(0.27+0.05*own.y, (own.z-0.5)*0.3+(j-0.5)*0.34, 0.0);
      float pip = ellipsoid(at, vec3(0.052, 0.105, 0.042));
      x = lay(x, pip, 0.92); x = lay(x, pip+0.013, 0.7);
    }
  }
  return x;
}
`;
/** Flat pictures: a slice across, a slice down, and one voxel layer at a time for the scan. */
export const flatFrag = tools + `
uniform int mode; uniform vec2 size; uniform float y, voxels, low, high, grain, rings; uniform vec4 ray, plane; // plane: an upright sheet through (x, z), running along (x, z)
out vec4 o;
float faults(vec3 p){
  float speck = noise(p*190.0) + noise(p*97.0+31.0) - 1.0, ring = noise(vec3(length(p.xz)*75.0, 3.0, floor(p.y*9.0)));
  return speck*0.2*grain + (ring*ring-0.33)*0.09*rings;
}
void main(){
  vec2 uv = (gl_FragCoord.xy*2.0 - size)/size.y;
  if (mode == 2) { // the scan: one layer of voxels
    o = vec4(orange(vec3((gl_FragCoord.xy/size*2.0-1.0), y).xzy*1.12)); return;
  }
  if (mode == 3) { // density along the drawn ray, for the graph
    vec2 at = mix(ray.xy, ray.zw, gl_FragCoord.x/size.x); o = vec4(orange(vec3(plane.xy + plane.zw*at.x, at.y).xzy)); return;
  }
  vec3 p = mode == 1 ? vec3(plane.xy + plane.zw*uv.x*1.08, uv.y*1.08).xzy : vec3(uv.x*1.08, y, -uv.y*1.08);
  if (voxels > 0.0) p = (floor((p/1.12*0.5+0.5)*voxels)+0.5)/voxels*2.24 - 1.12;
  float v = orange(p), there = smoothstep(0.04, 0.16, v);
  v += faults(p)*there;
  v = tone((v-low)/(high-low))*there;
  o = vec4(vec3(pow(v, 1.0/2.2)), 1.0);
}`;
/** The 3D pictures: every pixel follows a ray through the voxels. */
export const rayFrag = tools + `
uniform sampler3D volume; uniform vec2 size; uniform vec2 turn;
uniform float cut, flesh, surface, seeds, ghost, plain, sharp, steps;
out vec4 o;
#define REACH 1.12
float at(vec3 p){ return texture(volume, (p/REACH*0.5+0.5).xzy).r; }
vec3 slope(vec3 p){ vec2 e = vec2(0.02, 0); return vec3(at(p+e.xyy)-at(p-e.xyy), at(p+e.yxy)-at(p-e.yxy), at(p+e.yyx)-at(p-e.yyx))*0.5; }
vec2 span(vec3 ro, vec3 rd, float lo, float hi){
  float b = dot(ro,rd), h = b*b - dot(ro,ro) + REACH*REACH; if (h < 0.0) return vec2(1,-1);
  float a = (lo-ro.y)/rd.y, c = (hi-ro.y)/rd.y; h = sqrt(h);
  return vec2(max(-b-h, min(a,c)), min(-b+h, max(a,c)));
}
void main(){
  vec2 uv = (gl_FragCoord.xy*2.0-size)/size.y;
  vec3 eye = 6.0*vec3(cos(turn.y)*cos(turn.x), sin(turn.y), cos(turn.y)*sin(turn.x)), f = -normalize(eye);
  vec3 r = normalize(cross(f, vec3(0,1,0))), u = cross(r, f), rd = normalize(f*4.9 + r*uv.x + u*uv.y);
  if (abs(rd.y) < 1e-4) rd.y = 1e-4;
  float dt = 2.0*REACH/steps, jit = hash33(vec3(gl_FragCoord.xy, 9.0)).x, col = 0.0, through = 1.0;
  if (plain > 0.5) {
    vec2 s = span(eye, rd, -REACH, REACH); float sum = 0.0;
    for (float t = s.x+jit*dt; t < s.y; t += dt) { float v = at(eye+rd*t); sum += (v + 2.2*smoothstep(0.62, 0.9, v))*dt; }
    col = tone((1.0 - exp(-sum*flesh*0.22))*1.1); o = vec4(vec3(pow(col, 1.0/2.2)), 1); return;
  }
  if (ghost > 0.0) {
    vec2 s = span(eye, rd, cut, REACH);
    for (float t = s.x+jit*dt; t < s.y; t += dt) {
      vec3 p = eye+rd*t, g = slope(p); float k = length(g);
      if (k > 0.004) col += (k*1.8*pow(1.0-abs(dot(g/k, rd)), 2.0))*ghost*dt;
    }
  }
  vec2 s = span(eye, rd, -REACH, cut);
  if (s.x < s.y) {
    vec3 p = eye+rd*s.x;
    if (abs(p.y-cut) < 1e-3 && cut < REACH) {
      float v = sharp > 0.5 ? orange(p) : at(p), a = smoothstep(0.04, 0.16, v);
      col += through*a*tone((v-0.02)/0.86); through *= 1.0-a;
    }
    vec3 light = normalize(r*-0.75 + vec3(0,0.85,0) - rd*0.55);
    for (float t = s.x+jit*dt; t < s.y && through > 0.01; t += dt) {
      p = eye+rd*t; float v = at(p); vec3 g = slope(p); float k = length(g);
      if (v < 0.03 && k < 0.004) continue;
      vec3 n = -g/max(k, 1e-4);
      float dens = smoothstep(0.08, 0.3, v)*flesh + k*surface*18.0 + smoothstep(0.66, 0.86, v)*seeds*60.0;
      float a = 1.0 - exp(-dens*dt);
      float lit = mix(1.0, 0.14 + 1.5*max(dot(n, light), 0.0) + 0.35*pow(1.0-abs(dot(n, rd)), 3.0), smoothstep(0.02, 0.12, k)*min(surface, 1.0));
      col += through*a*(tone((v-0.02)/0.86)*lit + 0.3*min(surface,1.0)*pow(max(dot(n, normalize(light-rd)), 0.0), 28.0));
      through *= 1.0-a;
    }
  }
  o = vec4(vec3(pow(clamp(col, 0.0, 1.0), 1.0/2.2)), 1);
}`;
