import { tools } from './orange.glsl.js';
// The orange's shapes one at a time, drawn as distance fields. Every step returns the distance
// itself, and a second one for a thin outline that shows where the step sits in the fruit.
const steps = tools + `
uniform int step_; uniform float a, b, c;
float ball(vec3 p){ return length(vec3(p.x, p.y*1.07, p.z)); }
float body(vec3 p){
  float rho = length(p.xz);
  return ball(p) - 1.0 - (noise(p*2.5)-0.5)*0.05 + 0.07*exp(-rho*rho/0.018);
}
float round_(float x, float y, float k){ return k < 0.001 ? max(x, y) : smax(x, y, k); }
vec2 field(vec3 p){
  float rho = length(p.xz);
  if (step_ == 1) return vec2(length(p) - a, 9.0);
  if (step_ == 2) return vec2(length(vec3(p.x, p.y*a, p.z)) - 1.0 + b*exp(-rho*rho/0.018) - (noise(p*2.5)-0.5)*c, length(p) - 1.0);
  if (step_ == 3) return vec2(body(p) + a, body(p));
  if (step_ == 4) return vec2(0.013 - sectors(facing(p, 0.16*sin(c*2.3+1.0)), a, b, 40.0).wall, ball(p) - 0.845);
  if (step_ == 5) {
    Sector s = sectors(facing(p, 0.16*sin(p.y*2.3+1.0)), 11.0, 0.55, 40.0);
    float d = ball(p) - 0.857;
    if (a > 1.5) d = round_(d, 0.013 - s.wall, b);
    if (a > 2.5) d = round_(d, 0.13 - rho, b*0.78);
    return vec2(d, body(p));
  }
  if (step_ == 6) { Cell k = cells(vec3(p.x, 0.125, p.z)*4.0, a); return vec2((0.05 - k.wall)/4.0, length(k.from.xz)/4.0 - 0.012); }
  if (step_ == 7) {
    Cell k = cells(normalize(vec3(p.x, p.y*1.07, p.z))*21.0, 0.8); float away = length(k.from)/21.0, skin = body(p);
    float gland = length(vec2(away, (skin + a)*0.8)) - b*(0.7 + 0.6*k.own.x);
    return vec2(max(skin, -gland), gland);
  }
  Sector s = sectors(facing(p, 0.16*sin(p.y*2.3+1.0)), 11.0, 0.55, 40.0); float d = 9.0;
  for (float j = 0.0; j < 2.0; j += 1.0) {
    vec3 own = hash3(s.id*2.0+j+60.0);
    if (own.x < a) d = min(d, ellipsoid(facing(p, s.mid) - vec3(b+0.05*own.y, (own.z-0.5)*0.3+(j-0.5)*0.34, 0.0), vec3(0.052, 0.105, 0.042)));
  }
  return vec2(d, smax(smax(ball(p) - 0.857, 0.013 - s.wall, 0.09), 0.13 - rho, 0.07));
}
`;
export const fieldFrag = steps + `
uniform vec2 size, probe; uniform vec4 place; uniform float raw;
out vec4 o;
void main(){
  vec2 uv = (raw > 0.5 ? probe : (gl_FragCoord.xy*2.0-size)/size.y)*place.z + place.xy;
  vec3 p = place.w > 8.0 ? vec3(uv, 0.02) : vec3(uv.x, place.w, -uv.y);
  vec2 f = field(p); float d = f.x;
  if (raw > 0.5) { float v = clamp(d*0.25+0.5, 0.0, 1.0)*255.0; o = vec4(floor(v)/255.0, fract(v), 0, 1); return; }
  float px = 2.0*place.z/size.y, gap = 0.1*(place.z < 0.5 ? 0.2 : 1.0);
  vec3 col = d < 0.0 ? mix(vec3(0.62), vec3(0.34), clamp(-d/gap/5.0, 0.0, 1.0)) : mix(vec3(0.17, 0.2, 0.2), vec3(0.03), clamp(d/gap/6.0, 0.0, 1.0));
  float line = abs(fract(d/gap+0.5)-0.5)*gap;
  if (d < 8.0) col = mix(col, d < 0.0 ? vec3(0.1) : vec3(0.42, 0.47, 0.47), 0.55*(1.0-smoothstep(0.4*px, 1.4*px, line)));
  col = mix(col, vec3(1), 0.75*(1.0-smoothstep(0.5*px, 1.5*px, abs(f.y))));
  col = mix(col, vec3(1.0, 0.416, 0.302), 1.0-smoothstep(1.4*px, 2.6*px, abs(d)));
  o = vec4(col, 1);
}`;
/** The segments as solids. No voxels here: the ray steps forward by the distance itself. */
export const partsFrag = tools + `
uniform vec2 size, turn; uniform float gap, k, pips;
out vec4 o;
float seeds_;
float parts(vec3 p){
  Sector s = sectors(facing(p, 0.16*sin(p.y*2.3+1.0)), 11.0, 0.55, 40.0);
  float r = length(vec3(p.x, p.y*1.07, p.z)) - 0.857, rho = length(p.xz);
  float d = k < 0.001 ? max(max(r, gap-s.wall), 0.13-rho) : smax(smax(r, gap-s.wall, k), 0.13-rho, k*0.78);
  seeds_ = 9.0;
  for (float j = 0.0; j < 2.0; j += 1.0) {
    vec3 own = hash3(s.id*2.0+j+60.0);
    if (own.x < 0.55) seeds_ = min(seeds_, ellipsoid(facing(p, s.mid) - vec3(0.27+0.05*own.y, (own.z-0.5)*0.3+(j-0.5)*0.34, 0.0), vec3(0.052, 0.105, 0.042)));
  }
  return pips > 0.5 ? min(seeds_, max(s.wall*0.5, 0.01)) : d;
}
void main(){
  vec2 uv = (gl_FragCoord.xy*2.0-size)/size.y;
  vec3 eye = 6.0*vec3(cos(turn.y)*cos(turn.x), sin(turn.y), cos(turn.y)*sin(turn.x)), f = -normalize(eye);
  vec3 r = normalize(cross(f, vec3(0,1,0))), u = cross(r, f), rd = normalize(f*5.6 + r*uv.x + u*uv.y);
  float b = dot(eye, rd), h = b*b - dot(eye, eye) + 0.81; vec3 col = vec3(0);
  if (h > 0.0) {
    float t = -b - sqrt(h), end = -b + sqrt(h); bool hit = false;
    for (int i = 0; i < 140 && t < end; i++) {
      float d = parts(eye+rd*t);
      if ((pips > 0.5 ? seeds_ : d) < 0.0015) { hit = true; break; }
      t += max(d*0.7, 0.002);
    }
    if (hit) {
      vec3 p = eye+rd*t; vec2 e = vec2(0.003, 0); vec3 n;
      #define G(q) (parts(q), pips > 0.5 ? seeds_ : parts(q))
      n = normalize(vec3(G(p+e.xyy)-G(p-e.xyy), G(p+e.yxy)-G(p-e.yxy), G(p+e.yyx)-G(p-e.yyx)));
      vec3 light = normalize(r*-0.75 + vec3(0,0.85,0) - rd*0.55);
      float lit = 0.05 + 0.5*max(dot(n, light), 0.0) + 0.16*pow(1.0-abs(dot(n, rd)), 3.0);
      col = vec3(lit*(pips > 0.5 ? 1.7 : 1.0));
    }
  }
  o = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0/2.2)), 1);
}`;
