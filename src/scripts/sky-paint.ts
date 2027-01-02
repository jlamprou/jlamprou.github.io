import { STAMP_FRAGMENT, STAMP_VERTEX, stamper, type Stamps } from "./stamps"
// Paints the site background: mountains under a sky whose sun and moon move as they do outside. It works in the background
// (sky-back.ts), so that the page never waits for it, and knows the page only from what sky.ts says. The birds come from hunt.ts.

const VERTEX = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`

const HASH = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform float time, aspect, sink;
// Always 1, but the compiler does not know that. On Windows it writes loops out in full if it can, which takes long
uniform int once;
// With whole numbers, so that every graphics card gives the same value on both sides of a border
float hash(vec2 p) {
  uvec2 v = uvec2(ivec2(floor(p)) + 40000) * uvec2(1597334677u, 3812015801u);
  uint n = (v.x ^ v.y) * 1597334677u; n ^= n >> 15; n *= 2246822519u;
  return float(n >> 8) / 16777216.;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}`

// Puts a finished picture on the screen
const COPY = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D view;
void main() { color = vec4(texture(view, uv).rgb, 1.); }`

// Clouds are soft and take the most work, so they are drawn small and stretched
const CLOUDS = `${HASH}
float clouds(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return v; }
void main() {
  vec2 p = vec2((uv.x - .5) * aspect, uv.y + sink);
  float drift = clouds(vec2(p.x * .55 + time * .008, p.y * 7.) + noise(p * vec2(1.2, 4.) + time * .01) * .5);
  color = vec4((.55 * smoothstep(.55, .6, drift) + .45 * smoothstep(.66, .71, drift)) * smoothstep(.95, .4, p.y), 0., 0., 1.);
}`

// The landscape is a real one: a 3D height map seen by a camera that never moves. Each column of the map
// is one column of the screen, and its rows go from 2.5 to 45 units away, finer near the camera.
const SPACE = `${HASH}
const float NEAR = 2.5, DEEP = 2.89, EYE = .95, HORIZON = .15, LENS = 1.5, TALL = .5;
float side(float x) { return (x - .5) * aspect - aspect * .24 + .30; }
float away(float v) { return NEAR * exp(v * DEEP); }`

const HEIGHTS = `${SPACE}
float hills(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 2; i++) { v += a * noise(p); p = mat2(.8, .6, -.6, .8) * p * 2.07 + 11.; a *= .47; } return v; }
// Rounded pillars of rock standing close together, like Montserrat's
float pillars(vec2 p, float row) {
  vec2 at = floor(p); float top = 0.;
  for (int i = 0; i < 9 * once; i++) {
    vec2 cell = at + vec2(i % 3 - 1, i / 3 - 1), mid = cell + .5 + .36 * (vec2(hash(cell + row), hash(cell + row + 40.)) - .5) * 2.;
    float wide = .46 + .26 * hash(cell + row + 80.), d = length(p - mid) / wide;
    top = max(top, (.3 + .7 * hash(cell + row + 120.)) * pow(max(0., 1. - d * d * d * d), .5));
  }
  return top;
}
vec2 land(vec2 p) {
  // Foothills: long rounded ridges that get higher towards the mountain
  float roll = noise(p * vec2(.22, .42) + 4.), h = roll * roll * mix(.45, 1.25, smoothstep(3., 10., p.y)) + .22 * noise(p * vec2(.5, .8) + 20.) - .2;
  h += smoothstep(26., 42., p.y) * 2.4 * hills(p * .16 + 9.);
  // The main range climbs towards the sun and then breaks off; a lower one stands far behind it
  float along = (p.x + 1.4) / 6.2, body = smoothstep(1., .25, length(vec2(along, (p.y - 14.5) / 2.6)) + .25 * (noise(p * .7 + 30.) - .5));
  float rise = mix(.35, 1.25, smoothstep(-1., .55, along)) * (.7 + .5 * noise(vec2(p.x * .75, 7.)));
  float stone = 0., distant = 0.;
  for (int i = 0; i < 4 * once; i++) {
    vec4 kind = i == 0 ? vec4(1.7, 1.1, 1., 1.) : i == 1 ? vec4(2.9, 1.7, 7., .8) : i == 2 ? vec4(1., .8, 13., .75) : vec4(1.1, .7, 21., 1.);
    float top = pillars(p * kind.xy, kind.z) * kind.w;
    if (i < 3) stone = max(stone, top); else distant = top;
  }
  h += body * .35 + smoothstep(.12, .75, body) * rise * (.55 + 1.55 * stone);
  float rock = smoothstep(.1, .3, body);
  vec2 q = (p - vec2(-17., 27.)) / vec2(9., 3.); body = smoothstep(1., .3, length(q) + .3 * (noise(p * .5) - .5));
  h += body * (.7 + 2.1 * distant * (.5 + .6 * noise(vec2(p.x * .4, 2.))));
  rock = max(rock, smoothstep(.1, .3, body));
  return vec2(h, rock);
}
void main() {
  float z = away(uv.y), e = .0016 * z; vec2 p = vec2(side(uv.x) * z / LENS, z); vec3 high; float rock = 0.;
  for (int i = 0; i < 3 * once; i++) {
    vec2 h = land(p + (i == 0 ? vec2(0.) : i == 1 ? vec2(e, 0.) : vec2(0., e)));
    if (i == 0) { high.x = h.x; rock = h.y; } else if (i == 1) high.y = h.x; else high.z = h.x;
  }
  color = vec4(high.x, (high.yz - high.x) / e, rock);
}`

const FIR = `float fir(vec2 q, float wild) { // one tree: 1 tall, foot at 0, branches in steps
  if (q.y < -.4 || q.y > 1.) return 0.;
  float step_ = fract(q.y * 6.5 + wild), wide = (1. - q.y) * (.13 + .15 * (1. - step_)) + .012;
  return step(abs(q.x + .02 * sin(q.y * 9. + wild * 20.)), q.y < .06 ? .03 : wide);
}`

// Traces the view into that landscape, and from every spot that it hits another ray to the sun.
// The result is light, not colour: sunlight, light from the sky, haze, and how much land is in the pixel.
const LAND = `${SPACE}
uniform vec3 sunward;
uniform sampler2D heights;
vec4 ground(vec2 p) { return textureLod(heights, vec2((p.x * LENS / p.y + aspect * .24 - .30) / aspect + .5, log(p.y / NEAR) / DEEP), 0.); }
// In front of the mountain: flat layers of forest, each nearer one darker and with bigger trees.
// They dip towards the sun, so that the valley frames it.
float edge(float x, float k) {
  float off = x - aspect * .24 - .02, open = smoothstep(.05, 1.1, abs(off));
  float base = k < 1. ? .012 : .03 + .034 * k, wave = noise(vec2(x * (2.6 - .25 * k) + 13. * k, k)) + .3 * noise(vec2(x * 9. + 5. * k, k + 9.));
  return base + (.03 + .008 * k) * wave + open * (.018 + .014 * k) * (off > 0. ? 1.2 : .35);
}
${FIR}
float forest(vec2 p, float k, float tall) {
  float cell = tall * .34, first = floor(p.x / cell) - 1., foot = edge(p.x, k), hit = step(p.y, foot);
  if (hit < .5 && p.y < foot + tall * 1.7) for (int i = 0; i < 3 * once; i++) {
    float n = first + float(i), a = hash(vec2(n, 60. + k)), b = hash(vec2(n, 70. + k)), x = (n + .2 + .6 * b) * cell;
    float thick = smoothstep(.25, .7, noise(vec2(x * 5. + 3. * k, 20. + k))), size = tall * (.5 + .75 * b * (.5 + thick));
    hit = max(hit, fir((p - vec2(x, edge(x, k) - .002)) / size, b) * step(a, .35 + .6 * thick));
  }
  return hit;
}
float box(vec2 p, vec2 at, vec2 half_) { vec2 d = abs(p - at) - half_; return step(max(d.x, d.y), 0.); }
// What the flat layers show here: light, open sky, depth (0 near, 1 far), 1, or nothing
vec4 front(vec2 p) {
  float left = p.x + aspect * .5, right = aspect * .5 - p.x, y = p.y;
  float hit = 0.;
  // The nearest: tall trees on the left, and on the right a rock where a falcon watches the flock
  hit = max(hit, fir((p - vec2(.075 - aspect * .5, -.01)) / .34, .3));
  hit = max(hit, fir((p - vec2(.165 - aspect * .5, -.01)) / .23, .7));
  float ledge = .155 - .012 * noise(vec2(right * 40., 4.)), cliff = .1 + .05 * noise(vec2(y * 30., 5.)) + .035 * smoothstep(.1, .155, y) + .12 * smoothstep(.09, .0, y);
  if (aspect > 1.) {
    hit = max(hit, step(y, ledge) * step(right, cliff));
    vec2 q = (p - vec2(aspect * .5 - .125, .155)) / .036; q.x = -q.x; // looks to the left, at the birds
    vec2 lean = mat2(.93, .36, -.36, .93) * (q - vec2(-.02, .42)); // upright and slender, tail towards the ground
    float bird = step(length(lean / vec2(.2 + .05 * smoothstep(-.3, .3, lean.y), .46)), 1.);
    bird = max(bird, step(length((q - vec2(.13, .83)) / vec2(.165, .155)), 1.));
    bird = max(bird, step(length((q - vec2(.27, .79)) / vec2(.1, .07)), 1.) * step(q.y - .85, 0.));
    bird = max(bird, step(abs(q.x + .27 + (q.y - .1) * -.42), .06) * step(-.02, q.y) * step(q.y, .3));
    bird = max(bird, step(abs(q.x - .02), .06) * step(-.1, q.y) * step(q.y, .2));
    hit = max(hit, bird);
  }
  if (hit > .5) return vec4(0., .5, 0., 1.);
  float k = 9.;
  for (int i = 0; i < 5 * once; i++) if (forest(p, float(i), i == 0 ? .1 : i == 1 ? .068 : i == 2 ? .046 : i == 3 ? .03 : .017) > .5) { k = float(i); break; }
  // A hermitage on the hill behind the third layer, with a light in the window
  float x = aspect * .24 - .17; vec2 q = p - vec2(x, edge(x, 3.) + .004);
  if (k > 2.5 && abs(q.x) < .03 && abs(q.y) < .06) {
    float house = max(box(q, vec2(0., .006), vec2(.014, .012)), step(abs(q.x) * .55 + q.y, .0265) * step(.017, q.y) * step(abs(q.x), .0165));
    house = max(house, max(box(q, vec2(-.0165, .014), vec2(.0048, .022)), step(abs(q.x + .0165) * 1.6 + q.y, .0455) * step(.035, q.y)));
    if (max(box(q, vec2(.003, .009), vec2(.0021, .0035)), box(q, vec2(-.0165, .027), vec2(.0014, .003))) > .5) return vec4(1., 1., .02, 1.);
    if (house > .5) return vec4(0., .5, .33, 1.);
  }
  return k > 8. ? vec4(0.) : vec4(0., .5, .05 + .115 * k + .07 * smoothstep(0., .07, edge(p.x, k) - y), 1.);
}
vec4 look(vec2 at) {
  vec4 near = front(vec2((at.x - .5) * aspect, at.y * TALL));
  if (near.a > .5) return near;
  float slope = (at.y * TALL - HORIZON) / LENS, a = 0., b = -1.;
  for (int i = 1; i <= 420 * once; i++) {
    float v = float(i) / 420.;
    if (textureLod(heights, vec2(at.x, v), 0.).r > EYE + slope * away(v)) { b = v; break; }
    a = v;
  }
  if (b < 0.) return vec4(0.);
  for (int i = 0; i < 6 * once; i++) { float m = (a + b) * .5; if (textureLod(heights, vec2(at.x, m), 0.).r > EYE + slope * away(m)) b = m; else a = m; }
  float z = away(b); vec3 spot = vec3(side(at.x) * z / LENS, EYE + slope * z, z);
  vec4 g = textureLod(heights, vec2(at.x, b), 0.);
  vec3 n = normalize(vec3(-g.g, 1., -g.b));

  float lit = 1.;
  for (int i = 0; i < 60 * once; i++) {
    float t = .015 * z * pow(1.075, float(i)) - .012 * z; vec3 q = spot + sunward * t;
    lit = min(lit, .5 + 9. * (q.y - ground(q.xz).r + .012) / t);
    if (lit < 0. || q.y > 4.2) break;
  }
  float open = 0.;
  for (int i = 0; i < 10 * once; i++) { float w = float(i) * 2.4, l = .06 + .07 * float(i); open += clamp(.5 - (ground(spot.xz + l * vec2(cos(w), sin(w))).r - spot.y) / l * .5, 0., 1.); }
  open = pow(open / 10., 1.3);
  // Few, clean tones: shadow, half light and full light, with narrow borders between them
  float sun = max(0., dot(n, sunward)) * smoothstep(.2, .8, lit);
  // One clean step between shadow and light
  float tones = (.75 * smoothstep(.06, .1, sun) + .25 * smoothstep(.6, .65, sun)) * smoothstep(.15, .5, g.a);
  float depth = mix(.62, .84, smoothstep(17., 22., z)) + .1 * exp(-max(0., spot.y - .5) * 1.6);
  return vec4(tones * (z > 20. ? .5 : 1.), open * (.6 + .4 * n.y), depth, 1.);
}
void main() {
  vec2 px = vec2(dFdx(uv.x), dFdy(uv.y)); vec4 sum = vec4(0.);
  for (int i = 0; i < 4 * once; i++) sum += look(uv + px * (vec2(i & 1, i >> 1) * .5 - .25 + vec2(.12, -.12) * (i == 0 || i == 3 ? 1. : -1.)));
  color = vec4(sum.rgb / max(sum.a, 1.), sum.a / 4.);
}`

// Where everything stands at the lake. All of it is measured from the sides, in one size that shrinks with the window:
// every window shows the same picture, and only the lake in the middle gets wider
const SHORE = `float roomy() { return smoothstep(.45, 1.35, aspect); }
float scale() { return mix(.55, 1., roomy()); }
float rim() { return min(aspect * .5, 1.); } // very wide windows show more wood outside of it
float camp() { return rim() - mix(.165, .26, roomy()) * scale(); } // the tent; the fire burns to the left of it
float fireside() { return camp() - mix(.13, .155, roomy()) * scale(); }
float ground() { return .2 + .014 * scale(); } // under both
float home() { return mix(.13, .27, roomy()) * scale() - rim(); } // the deer, and where it drinks
float beach() { return mix(.19, .39, roomy()) * scale() - rim(); }
// How high the near bank is, and where it gives way to the lake
vec2 shoreline(float x) {
  float s = scale(), tip = x < 0. ? beach() + .03 * s : fireside() - .035 * s, in_ = (x < 0. ? tip - x : x - tip) / s, edge = (rim() - abs(x)) / s;
  float open = smoothstep(-.11, .01, in_ + .05 * noise(vec2(x * 11., 2.)) - .025), high = x < 0. ? .014 + .042 * smoothstep(.02, .36, in_) : .014 + .04 * smoothstep(.13, -.1, edge);
  return vec2(mix(.185, .2 + high * s + .006 * noise(vec2(x * 14., 8.)) * smoothstep(.0, .2, x < 0. ? in_ : .1 - edge), open), open);
}`

// The wood below the hills, where the page ends: three flat layers of trees around a small lake. Red is the far
// shore, green the banks with the camp, blue the trees next to you; alpha is what the fire lights up.
// One picture, WOOD screens tall; each layer rises at its own speed, so that you sink into the wood.
const WOOD = 2.15
const TREES = `${HASH}
${FIR}
${SHORE}
float box(vec2 p, vec2 at, vec2 half_) { vec2 d = abs(p - at) - half_; return step(max(d.x, d.y), 0.); }
// A stroke that gets thinner (or wider) from a to b, an ellipse, and a triangle
float line(vec2 p, vec2 a, vec2 b, float w, float v) { vec2 d = b - a; float t = clamp(dot(p - a, d) / dot(d, d), 0., 1.); return step(length(p - a - d * t), mix(w, v, t)); }
float round_(vec2 p, vec2 at, vec2 r) { return step(length((p - at) / r), 1.); }
float turn(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
float tri(vec2 p, vec2 a, vec2 b, vec2 d) { float x = turn(b - a, p - a), y = turn(d - b, p - b), z = turn(a - d, p - d); return step(0., min(x, min(y, z))) + step(max(x, max(y, z)), -1e-9); }
// A big fir seen from close by: branches that hang down, with a ragged edge of needles
float crown(vec2 p, float size, float wild) {
  vec2 q = p / size; float x = abs(q.x), part = 0.;
  if (q.y < -.12 || q.y > 1.) return 0.;
  q.y += .012 * noise(vec2(q.x * 34., wild * 90.)) - .006;
  for (float n = 0.; n < 2. * float(once); n++) {
    float hang = q.y + x * (.42 - .16 * n) + x * x * .5 * n, v = hang * 9. + wild * 3. + n * .5, at = floor(v), up = fract(v);
    float reach = (.27 - .05 * n) * (.82 + .36 * hash(vec2(at + n * 30. + step(0., q.x) * 9., wild * 77.)));
    part = max(part, step(x, max(0., 1.02 - (at + .3 - wild * 3. - n * .5) / 9.) * reach * pow(1. - up, .75) + .008) * step(0., hang) * step(x, .003 + .4 * (1. - q.y)));
  }
  return part;
}
float bank(float x) { return .2 + .012 * noise(vec2(x * 9., 3.)); }
vec4 trees(vec2 p) {
  vec4 hit = vec4(0.); float x = p.x, y = p.y, side = abs(x) / max(.36, aspect * .5);
  // Far: a dense wood, its crowns closed above thin trunks
  float low = .93 + .05 * noise(vec2(x * 7., 1.)) + .035 * abs(fract(x * 23.) - .5) + .02 * abs(fract(x * 51.) - .5);
  hit.r = max(step(y, bank(x)), step(low, y) * step(y, 1.1));
  float cell = .062, i = floor(x / cell);
  for (float n = i - 3.; n <= i + 3.; n++) {
    float a = hash(vec2(n, 5.)), b = hash(vec2(n, 6.)), at = (n + .15 + .7 * a) * cell;
    if (y > .98 && y < 1.32) hit.r = max(hit.r, crown(p - vec2(at, 1.03), .13 + .15 * b, a));
    hit.r = max(hit.r, step(abs(x - at + .006 * sin(y * 5. + a * 20.)), (.0022 + .0075 * b * b * b) * (1.2 - .4 * y) + .004 * exp(-(y - .2) * 40.)) * step(y, 1.1) * step(.25, a));
  }
  // The banks, higher towards the sides, with big trees; the lake lies open in the middle
  vec2 edge = shoreline(x); float shore = edge.x, open = edge.y, small = scale();
  hit.g = step(y, shore) * step(.001, open);
  if (y > .15 && y < .32) for (float n = floor(x / .011) - 2.; n <= floor(x / .011) + 2.; n++) { // grass, some of it long
    float a = hash(vec2(n, 45.)), b = hash(vec2(n, 46.)), size = .006 + .026 * b * b * b, v = (y - shore + .002) / size;
    hit.g = max(hit.g, step(abs(x - (n + a) * .011 - (a - .5) * .012 * v * v), .0022 * (1. - v)) * step(v, 1.) * step(0., v) * step(.8, open));
  }
  // One behind the tent and one behind the deer, the others further out
  cell = .3 * small;
  for (float k = -1.; k < 2.; k += 2.) for (float d = rim() - k * x, n = floor(d / cell) - 1., m = n + 2.; n <= min(m, 0.); n++) {
    float a = hash(vec2(n * k + 3. * k, 15.)), b = hash(vec2(n * k + 3. * k, 16.)), at = k * (rim() - (n + (n < 0. ? .2 + .6 * a : k > 0. ? .7 : mix(.1, .48, roomy()))) * cell);
    if (abs(x - at) > .3) continue;
    float foot = .72 + .22 * b, size = .55 + .25 * a, lean = at + .012 * sin(y * 3. + b * 9.);
    if (y > foot - .15) hit.g = max(hit.g, crown(p - vec2(lean, foot), size, b));
    hit.g = max(hit.g, step(abs(x - lean), (.0075 + .007 * a) * (1.25 - .4 * y) + .012 * exp(-(y - .2) * 28.)) * step(y, foot + .1) * step(.19, y));
    if (y > .36 && y < .82 && abs(x - at) < .16) for (float k = 0.; k < 4. * float(once); k++) { // dead branches below the crown
      float s = hash(vec2(n, 20. + k)), v = .4 + .09 * k + .05 * s, d = (x - lean) * (s > .5 ? 1. : -1.);
      vec2 o = vec2(d, y - v), tip = vec2(.04 + .05 * s, .012 + .02 * s);
      hit.g = max(hit.g, max(line(o, vec2(0.), tip, .0035, .001), line(o, tip * .55, tip * .55 + vec2(.018, .02), .002, .0008)));
    }
  }
  // The camp on the right
  float k = x < 0. ? -1. : 1., d = rim() - abs(x); cell = .11 * small;
  if (y < .32) for (float n = floor(d / cell) - 1.; n <= floor(d / cell) + 1.; n++) { // stones along the water
    float a = hash(vec2(n * k, 55.)), b = hash(vec2(n * k, 56.)), at = k * (rim() - (n + .2 + .6 * a) * cell); vec2 by = shoreline(at);
    if (b < .45 || by.y < .9 || at * k < 0. || abs(at - fireside()) < .07 * small) continue;
    hit.g = max(hit.g, step(length((p - vec2(at, by.x)) / vec2(.012 + .016 * a, .008 + .01 * b * a) / small), 1.));
  }
  if (y < .45 && y > ground() - .03 && abs(x - camp()) < .33) {
    vec2 t = (p - vec2(camp(), ground() - .003)) / 1.15 / small;
    vec2 A = vec2(-.062, 0.), B = vec2(.038, -.002), C = vec2(-.012, .094), D = vec2(.082, .083), E = vec2(.128, .004);
    float face = tri(t, A, B, C), wall = max(tri(t, B, E, D), tri(t, B, D, C)), door = tri(t, vec2(-.034, 0.), vec2(.012, 0.), vec2(-.012, .074));
    hit.g = max(hit.g, max(face, wall));
    hit.g = max(hit.g, max(line(t, C, C + vec2(.006, .012), .0014, .001), max(line(t, C, vec2(-.1, 0.), .0007, .0007), line(t, D, vec2(.165, .002), .0007, .0007))));
    hit.a = max(door, max(.62 * face, .36 * wall)) * step(.0013, abs(turn(normalize(C - B), t - B)));
    hit.a = mix(hit.a, .15, step(abs(t.x + .012 + .02 * (.074 - t.y) * sin(t.y * 60.)), .0011) * door);
    vec2 f = (p - vec2(fireside(), ground() - .003)) / small;
    for (float n = 0.; n < 5.; n++) { float stone = round_(f, vec2(-.024 + .012 * n, .003), vec2(.0068, .0055 + .002 * hash(vec2(n, 66.)))); hit.ga = max(hit.ga, stone * vec2(1., .3 + .06 * mod(n, 2.))); }
    hit.g = max(hit.g, max(line(f, vec2(-.018, .006), vec2(.014, .016), .0032, .0028), line(f, vec2(.018, .006), vec2(-.014, .016), .0032, .0028)));
  }
  // Next to you: a huge tree on the left, one more on the right of very wide windows, grass and ferns along the bottom
  for (float k = -1.; k < 2.; k += 2.) {
    float a = k > 0. ? .35 : .7, b = k > 0. ? .3 : .6, at = k * (aspect * .5 + (k > 0. ? .1 - clamp(aspect * .4 - .8, 0., .18) : mix(.09, -.034, smoothstep(1.2, 1.6, aspect))));
    if (y > 1.) hit.b = max(hit.b, crown(p - vec2(at, 1.12 + .1 * b), .7 + .2 * a, b));
    hit.b = max(hit.b, step(abs(x - at - .02 * sin(y * 2. + a * 9.)), (.02 + .014 * b) * (1.2 - .3 * y) + .05 * exp(-y * 16.)) * step(y, 1.3));
  }
  float tall = .022 + .06 * smoothstep(.35, 1., side) * (.6 + .4 * noise(vec2(x * 6., 40.))), blade = .012, m = floor(x / blade);
  hit.b = max(hit.b, step(y, tall * .55));
  if (y < .2) for (float n = m - 3.; n <= m + 3.; n++) {
    float a = hash(vec2(n, 35.)), b = hash(vec2(n, 36.)), size = tall * (.7 + .8 * b), v = y / size;
    hit.b = max(hit.b, step(abs(x - (n + a) * blade - (a - .5) * .05 * v * v), .0026 * (1. - v)) * step(v, 1.));
  }
  float reeds = fireside() - .17 * small;
  if (y < .2 && abs(x - reeds) < .2) for (float n = 0.; n < 4. * float(once); n++) { // bulrushes in the shallow water
    float a = hash(vec2(n, 75.)), b = hash(vec2(n, 76.)), at = reeds + (n + a) * .032 * small, high = (.07 + .075 * b) * small, bend = (a - .5) * .03 * (y / high) * (y / high);
    vec2 q = vec2(x - at - bend, y);
    hit.b = max(hit.b, max(step(abs(q.x), .0012) * step(y, high), step(length((q - vec2(0., high - .012)) / vec2(.0034, .013)), 1.)));
    hit.b = max(hit.b, line(vec2(x - at, y), vec2(0.), vec2((b - .65) * .09, high * .75), .0024, .0004));
  }
  return hit;
}
void main() {
  vec2 px = vec2(dFdx(uv.x), dFdy(uv.y)); vec4 sum = vec4(0.);
  for (int i = 0; i < 4 * once; i++) {
    vec2 at = uv + px * (vec2(i & 1, i >> 1) * .5 - .25 + vec2(.12, -.12) * (i == 0 || i == 3 ? 1. : -1.));
    sum += trees(vec2((at.x - .5) * aspect, at.y * ${WOOD.toFixed(2)}));
  }
  color = sum / 4.;
}`

// How much light gets to every point of the air, past rock and cloud: red from the sun, green from the moon
const RAYS = `${HASH}
uniform float moonlit, lift;
uniform vec2 place, lune;
uniform sampler2D cloudy, land;
void main() {
  vec2 p = vec2((uv.x - .5) * aspect, uv.y + sink), light = vec2(0.);
  for (int k = 0; k < 2 * once; k++) {
    if (k == 0 ? place.y < 0. : moonlit < .01) continue; // it is far below the horizon, and most of the time one of them is
    vec2 s = k == 0 ? place : lune; s.x *= aspect;
    float sum = 0., all = 0.;
    for (int i = 0; i < 56 * once; i++) {
      float t = (float(i) + .5) / 56.;
      vec2 q = mix(s, p, t), at = vec2(q.x / aspect + .5, q.y - sink);
      float weight = 1.3 - t;
      sum += weight * (1. - textureLod(land, vec2(at.x, (q.y - lift) / .5), 0.).a * step(q.y - lift, .5)) * (1. - .9 * smoothstep(.1, .7, textureLod(cloudy, at, 0.).r));
      all += weight;
    }
    light[k] = sum / all;
  }
  color = vec4(light, 0., 1.);
}`

// Everything with an edge is drawn at the full resolution of the screen. A page opens with the sky and the hills
// alone: the wood below them takes the graphics driver much longer to prepare, and nobody sees it yet.
// fall goes from 0, up in the sky, to 1, down at the lake
const BELOW = `vec4 trees(float x, float y) { return y > ${WOOD.toFixed(2)} ? vec4(0.) : texture(wood, vec2(x, max(y, 0.) / ${WOOD.toFixed(2)})); }
${SHORE}
// The deer, facing right, one unit tall: how far a point is inside it. bow goes from 0 (looks around) to 1 (drinks)
float rod(vec2 p, vec2 a, vec2 b, float w, float v) { vec2 d = b - a; float t = clamp(dot(p - a, d) / dot(d, d), 0., 1.); return mix(w, v, t) - length(p - a - d * t); }
float egg(vec2 p, vec2 at, vec2 r) { return (1. - length((p - at) / r)) * min(r.x, r.y); }
float leg(vec2 q, vec2 hip, vec2 knee, float foot, float step_, float walk, float thick) {
  float swing = sin(step_) * walk, lift = max(0., cos(step_)) * walk; vec2 k = hip + knee + vec2(swing * .07, lift * .03);
  return max(rod(q, hip, k, thick, .024), rod(q, k, vec2(hip.x + foot + swing * .13, lift * .07), .022, .016));
}
float deer(vec2 q, float bow, float walk, float pace) {
  q.y -= walk * .012 * abs(sin(pace));
  vec2 b = q; b.y += bow * .06 * smoothstep(-.3, .3, q.x); // the shoulders go down with the head
  float d = max(egg(b, vec2(0., .6), vec2(.27, .115)), max(egg(b, vec2(.17, .61), vec2(.13, .14)), egg(b, vec2(-.19, .61), vec2(.12, .125))));
  d = max(d, max(leg(q, vec2(.2, .54), vec2(.015, -.25), 0., pace, walk, .05), leg(q, vec2(.11, .53), vec2(-.01, -.24), .01, pace + 3.1, walk, .045)));
  d = max(d, max(leg(q, vec2(-.21, .58), vec2(-.07, -.27), -.025, pace + 2.2, walk, .085), leg(q, vec2(-.14, .56), vec2(-.03, -.25), .02, pace + 5.3, walk, .07)));
  d = max(d, rod(b, vec2(-.3, .66), vec2(-.35, .55 + .03 * sin(time * 2.) * step(.8, noise(vec2(time * .5, 4.)))), .03, .008));
  float turn = mix(1.12, -.98, bow); vec2 neck = vec2(.2, .65 - .05 * bow), top = neck + mix(.35, .5, bow) * vec2(cos(turn), sin(turn));
  d = max(d, rod(q, neck, top, .095, .05));
  float nod = -.8 * bow; q = mat2(cos(nod), -sin(nod), sin(nod), cos(nod)) * (q - top) + vec2(.35, .97); // the head, in its own frame
  d = max(d, max(rod(q, vec2(.35, .98), vec2(.52, .91), .055, .026), rod(q, vec2(.32, 1.), vec2(.22, 1.06 + .03 * step(.7, noise(vec2(time * 1.3, 8.)))), .03, .006)));
  for (float i = 0.; i < 2. * float(once); i++) { // antlers
    vec2 a = vec2(.34 + .03 * i, 1.02), e = a + mix(vec2(-.13, .16), vec2(.02, .2), i), f = e + mix(vec2(-.01, .18), vec2(.12, .13), i);
    d = max(d, max(rod(q, a, e, .017, .014), rod(q, e, f, .014, .006)));
    d = max(d, rod(q, mix(a, e, .45), mix(a, e, .45) + vec2(.09, .09), .012, .005));
    d = max(d, rod(q, mix(e, f, .25), mix(e, f, .25) + mix(vec2(.09, .1), vec2(-.03, .13), i), .011, .005));
  }
  return d;
}
// Where the light comes from: the sun, and at night the moon
float shining() { return mix(place.x, lune.x, moonlit); }
// The air between the trees, brighter towards it
vec3 haze(vec2 p, float pale) {
  vec3 c = mix(mix(near, low, .34 + .16 * smoothstep(.1, .8, p.y)), mix(low, mid, .45), pale);
  vec3 light = mix(sun, pearl, night * .6);
  return mix(c, light, exp(-length((p - vec2(aspect * shining(), .62)) * vec2(.75, 1.1)) * 2.6) * (glow * .42 + moonlit * .12));
}
float ripple(float px, float d) { return (noise(vec2(px * 7. + time * .12, floor(d * (260. - 500. * d)) * 1.7 + time * .25)) - .5) * (.004 + .06 * d); }
vec3 wooded(vec3 c, float pale) {
  float fine0 = fwidth(uv.y), small = scale(), fine = fine0 / small, up = 1. - fall, x = uv.x, px = (x - .5) * aspect, level = .197;
  float y1 = uv.y + up * 1.3, y2 = uv.y + up * 1.9, y3 = uv.y + up * 2.4;
  // The lake mirrors what stands around it, broken up by long ripples. On the way down the near bank is lower on the
  // screen than the far shore, so it has a waterline of its own; between the two lies open water
  float water = step(y1, level), under = step(y2, level), wave = 0., below = level - y2;
  float shine = smoothstep(.72, .78, noise(vec2(px * 5. + time * .1, y1 * 210.))) * .22 * (glow + .4 * moonlit + .2) * smoothstep(0., .02, level - y1);
  vec4 a = trees(x + (water > .5 ? ripple(px, level - y1) : 0.) / aspect, water > .5 ? 2. * level - y1 : y1);
  if (water > .5) y1 = 2. * level - y1;
  if (under > .5) { wave = ripple(px, below); y2 = 2. * level - y2; }
  vec4 b = trees(x + wave / aspect, under > .5 ? y2 + .012 : y2);
  vec3 air = haze(vec2(px, y1), pale), back = pale > .5 ? mix(far, near, .75) : near;
  vec3 one = mix(air, back, pale > .5 ? .27 : .4), two = mix(air, back, pale > .5 ? mix(.4, .55, roomy()) : .78), three = pale > .5 ? mix(near, back, .15) : near;
  one = mix(one, mix(air, back, pale > .5 ? .5 : .88), smoothstep(.86, 1.04, y1)); // the crowns, seen from outside
  // Light falls in long beams between the trunks
  float u = px - aspect * shining() + (y1 - 1.3) * .62;
  float beam = smoothstep(.5, .8, noise(vec2(u * 4.5 + time * .006, 2.)) * .75 + noise(vec2(u * 13. - time * .01, 9.)) * .3) * smoothstep(1.05, .75, y1) * smoothstep(.1, .5, y1) * (glow * .3 + moonlit * .13);
  vec3 light = mix(sun, disc, .4);
  float inside = step(y1, 1.05);
  c = mix(c, mix(air, light, beam * .8), inside);
  // Still further away, where the trees almost dissolve in the light
  if (water < .5) c = mix(c, mix(air, back, pale > .5 ? .12 : .17), trees(fract(x * .83 + .11), y1).r * inside * (1. - .6 * beam));
  c = mix(c, mix(one, light, beam * .45 * inside), a.r * (water > .5 ? step(.21, y1) + .55 * step(y1, .21) : 1.));
  // Mist that drifts low over the lake
  float mist = smoothstep(.12, 0., abs(y1 - .235)) * smoothstep(.3, .75, noise(vec2(px * 1.6 + time * .025, 5.)) * .7 + noise(vec2(px * 4. - time * .02, y1 * 16.)) * .35);
  c = mix(c, mix(air, light, .16), mist * .6);
  if (water > .5 && under < .5) c = mix(mix(c, air, .12), light, shine);
  vec2 f = vec2(px + wave - fireside(), y2 - ground() - .006) / small;
  float flick = .85 + .15 * noise(vec2(time * 6., 1.)), fire = (pale > .5 ? .5 : 1.) * smoothstep(.5, .8, fall);
  vec3 ember = vec3(1., .55, .2), flame = vec3(1., .8, .45);
  // It lights the ground around it
  vec3 warm = mix(two, ember, exp(-length(f * vec2(1., 1.3)) * 11.) * mix(.6, .16, smoothstep(-.006, .05, f.y)) * mix(.5, 1., smoothstep(-.03, -.004, f.y)) * flick * fire);
  c = mix(c, warm, b.g);
  c = mix(c, mix(ember, flame, .2 + .6 * smoothstep(.7, 1., b.a)), b.a * mix(.9, .95, pale) * b.g);
  // The deer walks down to the lake, drinks, and walks back, again and again. Every other round is a quiet one
  float s = mod(day, 44.), quiet = mod(floor(day / 44.), 2.), size = .1 * small;
  float there = smoothstep(4., 12.5, s) - smoothstep(29., 37.5, s), hurry = smoothstep(4., 5., s) * smoothstep(12.5, 11.5, s) + smoothstep(29., 30., s) * smoothstep(37.5, 36.5, s);
  float bow = smoothstep(13., 15., s) * (1. - smoothstep(25.9, 26.5, s - quiet * .8)), way = 1. - 2. * smoothstep(28., 28.8, s) + 2. * smoothstep(38.5, 39.3, s);
  way = (way < 0. ? -1. : 1.) * max(.12, abs(way)); // it turns around like a paper figure
  float stag = mix(home(), beach(), there); vec2 q = (vec2(px + wave, y2) - vec2(stag, min(shoreline(stag).x, shoreline(stag + .2 * size).x) - .002)) / size;
  if (abs(q.x) < .8 && q.y > -.2 && q.y < 1.6) {
    q.x /= way; bow *= 1. - .05 * (.5 + .5 * sin(time * 5.)) * step(.99, bow);
    c = mix(c, two, clamp(deer(q, bow, hurry, there * (beach() - home()) / size * 9.) * size * abs(way) / fine0 + .5, 0., 1.));
  }
  // The fire: three flat flames inside each other that never stand still, and sparks
  for (float k = 0.; k < 3. * float(once); k++) {
    float high = (.058 - .017 * k) * (.82 + .3 * noise(vec2(time * 2.6, k * 7.))), v = f.y / high;
    if (v < -.05 || v > 1.) continue;
    float bend = (noise(vec2(time * 1.9 - v * 1.6, 3.)) - .5) * .026 * v * v, lick = 1. + .45 * (noise(vec2(v * 3.5 - time * 3., k * 5. + step(0., f.x))) - .5);
    float wide = (.0185 - .0052 * k) * pow(max(0., v + .05), .45) * pow(1. - v, .8) * 1.7 * lick;
    c = mix(c, k == 0. ? ember * vec3(1., .8, .7) : k == 1. ? mix(ember, flame, .55) : vec3(1., .93, .7), clamp((wide - abs(f.x - bend)) / fine + .5, 0., 1.));
  }
  for (float k = 0.; k < 6. * float(once); k++) {
    float t = fract(time * .22 + k * .37), s = hash(vec2(k, floor(time * .22 + k * .37)));
    vec2 q = f - vec2((s - .5) * .03 + .014 * sin(t * 7. + k * 2.), .04 + .17 * t);
    c = mix(c, mix(ember, flame, .5), clamp((.0017 * (1. - t) - length(q)) / fine + .5, 0., 1.) * step(.001, 1. - t) * fire);
  }
  c += ember * exp(-length(f) * 7.) * .3 * flick * fire * (1. - pale);
  if (under > .5) c = mix(mix(c, air, .12), light, shine); // the water catches some light of its own
  // Rings on the water where the deer drinks
  if (water > .5 && bow > .9) for (float k = 0.; k < 3. * float(once); k++) {
    float t = fract(time * .45 + k / 3.), away = length(vec2(px - stag - size * .56, (below - .006) * 4.5));
    c = mix(c, mix(air, light, .5), clamp((.0016 - abs(away - .075 * t)) / fine0 + .5, 0., 1.) * (1. - t) * .7 * (under > .5 ? 1. : 1. - b.g));
  }
  // Something long swims up to the deer under the water. It leaves a wake, and for a moment it looks out.
  // In a quiet round it only passes by, far away
  float seen = smoothstep(12.5, 15., s) * smoothstep(29.5, 28., s) * (1. - .45 * quiet);
  if (water > .5 && seen > 0.) {
    float swim = smoothstep(11., 27., s), head = mix(aspect * .42, mix(stag + size * 1.55, -aspect * .12, quiet), swim), deep = mix(mix(.085, .05, swim), .034, quiet) + .006 * sin(time * .7);
    small *= 1. - .4 * quiet; float back = (px - head) / (.5 * small), v = below - deep;
    if (back > -.1 && back < 1.6) {
      float u = clamp(back, 0., 1.), body = .019 * small * pow(u + .02, .35) * sqrt(min(1., u * 22.)) * pow(1. - u, .7) * (1. + .3 * sin(u * 16. - time * 2.));
      float coil = v - .007 * u * sin(u * 11. - time * 2.6);
      c = mix(c, pale > .5 ? mix(near, c, .25) : near * .7, clamp((body - abs(coil)) / (fine0 * 3.) + .5, 0., 1.) * step(0., back) * step(back, 1.) * .62 * seen);
      for (float k = 0.; k < 3. * float(once); k++) { // the wake: lines that spread out behind it
        float o = back - .02 - .16 * k, wide = .008 + .05 * o, thin = .0011 * (1. - .22 * k) * smoothstep(1.35, .2, o);
        float broken = smoothstep(.3, .5, noise(vec2(px * 16. + k * 5., time * .8 + k)));
        c = mix(c, mix(air, light, .6), clamp((thin - abs(abs(v) - wide)) / fine0 + .5, 0., 1.) * step(0., o) * broken * seen * .75);
      }
      // Its head comes up, two eyes open, blink once, and it is gone
      float rise = smoothstep(25.2, 26.2, s) * smoothstep(28.8, 28., s) * (1. - quiet), stare = (1. - quiet) * smoothstep(26.2, 26.35, s) * smoothstep(28.1, 27.95, s) * step(.09, abs(s - 27.25));
      vec2 h = vec2(px - head - .02 * small, -v) / small; float dome = (.026 * sqrt(max(0., 1. - h.x * h.x / 7.8e-4)) * rise - h.y) * step(0., h.y + .002);
      c = mix(c, pale > .5 ? mix(near, c, .1) : near * .7, clamp(min(dome, .028 - abs(h.x)) * small / fine0 + .5, 0., 1.) * step(.01, rise) * step(-.002, h.y));
      for (float k = -1.; k < 2.; k += 2.) {
        vec2 e = h - vec2(k * .0085 - .003, .0125); e.y += e.x * k * .35; // slanted
        c = mix(c, pale > .5 ? vec3(1., .5, .15) : vec3(1., .82, .4), clamp((.0042 - length(e * vec2(1., 1.7))) * small / fine0 + .5, 0., 1.) * stare);
        c += ember * exp(-length(e) * 110.) * .45 * stare * (1. - pale);
      }
    }
  }
  // Fireflies, once it is dark enough to see them
  vec2 cell = vec2(px, y2) * 7., at = floor(cell); float who = hash(at + 300.), when = time * (.25 + .4 * who) + who * 40.;
  q = fract(cell) - .5 - .3 * vec2(sin(when * 1.3), cos(when * 1.7 + who * 9.));
  float fly = step(.6, who) * pow(max(0., sin(when * 2.1)), 3.) * smoothstep(.8, .65, y2) * step(level, uv.y + up * 1.3) * (1. - pale) * min(1., stars * 1.6);
  c += vec3(1., .85, .45) * (smoothstep(.035, .012, length(q)) + .22 * exp(-length(q) * 14.)) * fly;
  c = mix(c, three, trees(x, y3).b);
  // Leaves tumble down from the crowns, the nearest ones largest. Those that land on the lake float for a while
  for (float k = 0.; k < 3. * float(once); k++) {
    float apart = .19 + .11 * k, y = uv.y + up * (1.5 + .4 * k), big = (.0075 + .004 * k) * mix(.75, 1., roomy()), n0 = floor(px / apart);
    for (int i = 0; i < 3 * once; i++) {
      float n = n0 + float(i) - 1., h = hash(vec2(n, 110. + k)), turns = time * (.045 + .018 * k) * (.75 + .5 * h) + h * 7., t = fract(turns), g = hash(vec2(n + 50. * k, floor(turns) + 200.));
      if (g < .25) continue;
      float land = level - .02 - .05 * k - .05 * g, high = mix(1.08, land - .32, t), rest = smoothstep(land + .015, land, high);
      vec2 l = vec2(px - (n + g) * apart - .035 * sin(t * 13. + h * 9.) * (1. - rest) - .02 * t, y - max(high, land));
      if (abs(l.x) > .03 || abs(l.y) > .03) continue;
      float a = mix(sin(t * 13. + h * 9.) * 1.1 + h * 6., 0., rest); l = mat2(cos(a), -sin(a), sin(a), cos(a)) * l / big;
      float flat_ = mix(.2 + .4 * abs(sin(time * (1.3 + h) + h * 20.)), .2, rest), leaf = (1. - l.x * l.x) * flat_ * (.8 + .25 * l.x) - abs(l.y + .1 * l.x * l.x);
      vec3 tint = pale > .5 ? mix(near, sun, .35 + .5 * g) : mix(mix(near, sun, .55 + .4 * g), ember, .35);
      c = mix(c, tint, clamp(leaf * big / fine0 + .5, 0., 1.) * (.65 + .15 * k) * smoothstep(1., .9, t) * smoothstep(0., .04, t) * step(abs(l.x), 1.));
    }
  }
  return c;
}`
const SCENE = (below: boolean) => `${HASH}
uniform float glow, stars, moon, moonlit, night, veil, lift, fall, phase, lean, bright, spin, day, turned;
uniform vec2 place, lune;
uniform vec3 top, mid, low, sun, disc, far, near, pearl;
uniform sampler2D cloudy, land, before, rays, wood;
float cover(float inside) { return clamp(inside / max(fwidth(inside), 1e-6) + .5, 0., 1.); }
${below ? BELOW : ""}
void main() {
  float y = uv.y + sink; // the sky, which rises slowly as you scroll down; the land rises faster (lift)
  vec2 p = vec2((uv.x - .5) * aspect, y), s = vec2(aspect * place.x, place.y), m = p - vec2(aspect * lune.x, lune.y);
  float d = length(p - s), wide = length((p - s) * vec2(.42, 1.));

  vec3 c = mix(low, mid, smoothstep(.1, .42, y));
  c = mix(c, top, smoothstep(.35, 1., y));
  c = mix(c, sun, exp(-wide * 4.2) * glow * .85);
  c = mix(c, disc, exp(-wide * 11.) * glow * .55);
  c = mix(c, pearl, exp(-length(m) * 6.) * moonlit * .22);

  // Long streaks of cloud, lit from below near the sun, and stars high up between them, which turn with the night
  float cloud = texture(cloudy, uv).r, lit = exp(-wide * 2.6); vec2 beam = texture(rays, uv).rg;
  float turn = spin * .3; vec2 cell = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * (p + vec2(0., 1.2)) * 26., at = floor(cell);
  float r = hash(at), away = length(fract(cell) - .2 - .6 * vec2(hash(at + 3.), hash(at + 7.)));
  float star = step(.8, r) * (smoothstep(.055, .015, away) + .25 * smoothstep(.16, .0, away)) * (.6 + .4 * sin(time * (.6 + r) + r * 90.));
  c += max(0., star) * step(.06, length(m) + 1. - step(.01, moon)) * smoothstep(mix(.5, .2, night), .95, y) * stars * (1. - .4 * moonlit) * (1. - cloud);
  c = mix(c, mix(mix(mid, low, .3), sun, lit * .85), cloud * (.25 + .5 * lit) * min(1., glow * 1.6));

  // The sun, and three layers of land with haze between them
  // The sun is brightest in the middle, and its light spills over the edge
  float seen = min(1., glow * 1.6) * mix(1., veil, smoothstep(.3, .5, s.y));
  c = mix(c, mix(sun, disc, .7), (exp(-max(0., d - .036) * 26.) * .5 + exp(-max(0., d - .036) * 9.) * .22) * seen);
  c = mix(c, mix(disc, vec3(1., .98, .92), .75 * smoothstep(.04, .0, d)), smoothstep(.04, .036, d) * seen);
  // The moon: a flat disc with a few spots. Its shadow is a second, faint tone, as large as it really is today.
  // It leans over on its way, and its bright side always looks towards the sun
  vec2 ball = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * m / .05, face = mat2(cos(bright), sin(bright), -sin(bright), cos(bright)) * m / .05;
  float shine = cover(face.x - cos(phase) * sqrt(max(0., 1. - face.y * face.y)));
  float spots = max(cover(.24 - length(ball - vec2(-.38, .3))), max(cover(.15 - length(ball - vec2(-.5, -.32))), max(cover(.19 - length(ball - vec2(.36, -.36))), cover(.11 - length(ball - vec2(.3, .42))))));
  c = mix(c, mix(mix(c, pearl, .14), mix(pearl, mix(mid, pearl, .6), spots * .55), shine), cover(.05 - length(m)) * moon * mix(1., veil, smoothstep(.3, .5, lune.y)));
  // Daylight in the light theme is paler, so its land keeps its distance from the text
  float pale = smoothstep(.3, .7, top.g);
  float hill = y - lift;
  vec2 on = vec2(uv.x, max(hill, .002) / .5);
  vec4 g = hill < .5 ? mix(texture(before, on), texture(land, on), turned) : vec4(0.); // the shadows move with the light
  vec3 air = mix(mix(low, mid, .15), mix(sun, disc, .15), (.12 + .6 * lit) * min(1., glow * 1.2));
  vec3 body = g.b < .5 ? mix(near, far, g.b / .5) : mix(far, air, (g.b - .5) * 1.75);
  float window = step(.6, g.r) * step(g.b, .1);
  body = mix(body, mix(sun, disc, .3), max(g.r * .36 * min(1., .2 + glow + .14 * moonlit), window));
  body = mix(body, vec3(1., .78, .42), window * (1. - pale) * .9);
  body = mix(body, mix(mid, low, .5), pale * .25 * smoothstep(.05, .3, fall)); // kept light behind the text
  c = mix(c, body, g.a);
  // Light that hangs in the air: more of it where there is more air in between
  vec2 air_light = beam * beam * mix(1., g.b * .8, g.a);
  c = mix(c, sun, air_light.r * exp(-d * 2.6) * glow * .5);
  c = mix(c, pearl, air_light.g * exp(-length(m) * 3.2) * moonlit * .12);
  ${below ? "if (fall > .001) c = wooded(c, pale);" : ""}
  color = vec4(c + (hash(gl_FragCoord.xy) - .5) / 160., 1.);
}`

const mix = (a: number, b: number, t: number) => a + (b - a) * t
// The sky at a moment. theme.js works it out, and colours the page to match: see there for what everything means
const COLOURS = ["top", "mid", "low", "sun", "disc", "far", "near", "pearl"] as const, NUMBERS = ["glow", "stars", "x", "y", "moonX", "moonY", "night", "moonlit", "risen", "moon"] as const, ANGLES = ["phase", "lean", "bright", "spin"] as const
export type Look = Record<(typeof COLOURS)[number], number[]> & Record<(typeof NUMBERS)[number] | (typeof ANGLES)[number], number>

// The land and the wood are drawn in narrow strips, one per frame, to go easy on small graphics chips
const STRIPS = 24, ROWS = 96

// What the painter knows about the page: how large the picture is and how sharp the screen, how far the page is scrolled
// and how far it goes, how high the window is, its theme, and the sky at the moment that it shows
export type World = {
  width: number; height: number; ratio: number; scroll: number; down: number; screen: number; aspect: number
  dark: boolean; paused: boolean; hidden: boolean; game: boolean; sky: Look; moment: number
}
// And what the page and the birds need to know about the picture: its colours, where the light is (0 to 1, from the top
// left), and how far the land and the birds have risen
export type View = { look: Look; light: [number, number]; sink: number; rise: number }
// How sharp the sky could be on this computer, and the last sky, from the page before
export type Memory = { sharp: number; clock?: number }
export type Host = {
  stamps: Stamps
  fly?: (now: number) => boolean // brings new birds, if there are any
  staged(view: View): void // it will be drawn
  none(): void // it cannot be drawn, or no longer
  ready(): void // the first whole picture is there
  lost(): void // the graphics card has lost it for a moment
  told(view: View): void
  hold(job?: Promise<void>): void // Firefox prepares the programs, and the page would wait for the birds
  sharp(value: number): void
  picture(last: { dark: boolean; aspect: number; when: number; moment: number; clock: number; picture: string }): void
}
type Canvas = HTMLCanvasElement | OffscreenCanvas
const blank = (w: number, h: number) => (typeof document === "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h })) as OffscreenCanvas

export function paintSky(canvas: Canvas, world: World, host: Host, memory: Memory) {
  let change = (_: Partial<World>) => {}, wake = () => {}, still: Still = () => undefined
  const start = () => drawSky(canvas, world, host, memory, (c, w, s) => { change = c; wake = w; still = s }, start)
  start()
  return { change: (next: Partial<World>) => { Object.assign(world, next); change(next) }, wake: () => wake(), still: () => still() }
}
type Still = () => Promise<ImageBitmap> | undefined // the sky as it is now, without birds
async function drawSky(canvas: Canvas, world: World, host: Host, memory: Memory, listen: (change: (next: Partial<World>) => void, wake: () => void, still: Still) => void, again: () => void) {
  const none = () => host.none()
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false }) as WebGL2RenderingContext | null
  if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) return none()

  const program = (fragment: string, vertex = VERTEX) => {
    const made = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, code)
      gl.compileShader(s)
      if (import.meta.env.DEV && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error("sky:", gl.getShaderInfoLog(s))
      gl.attachShader(made, s)
    }
    gl.linkProgram(made)
    return { made, at: (name: string) => gl.getUniformLocation(made, name) }
  }
  // The graphics driver works on them while the page goes on. Asking for the result too early would hold everything up:
  // in Firefox for seconds, because it cannot tell when it is done. There a marker follows the work, and comes back after it
  const side = gl.getExtension("KHR_parallel_shader_compile")
  let finished = () => {}, held: Promise<void> | undefined
  const hold = () => {
    if (side || held) return
    const job = held = new Promise<void>((done) => {
      finished = () => { if (held === job) { held = undefined; host.hold() } done() }
      setTimeout(finished, 8000) // whatever happens, the birds will fly
    })
    host.hold(job)
  }
  hold()
  // From a worker, Firefox shows the canvas once while it is still empty. That has to be over before the work starts, or the whole page waits for it
  await new Promise((r) => setTimeout(r))
  let building = false // and nothing may be drawn meanwhile: the picture would wait for it, and the whole page for the picture
  async function build(...sources: string[][]) {
    building = !side
    const made = sources.map(([fragment, vertex]) => program(fragment, vertex))
    // Resolves when the graphics card has done everything so far
    const done = async () => {
      const marker = side ? null : gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl!.flush()
      const busy = () => marker ? gl!.clientWaitSync(marker, 0, 0) === gl!.TIMEOUT_EXPIRED : !made.every((p) => gl!.getProgramParameter(p.made, side!.COMPLETION_STATUS_KHR))
      for (let k = 0; k < 600 && !gl!.isContextLost() && (!k || busy()); k++) await new Promise((r) => setTimeout(r, 16))
      gl!.deleteSync(marker)
    }
    await done()
    const right = made.every((p) => gl!.getProgramParameter(p.made, gl!.LINK_STATUS))
    if (right && building) { // the driver only finishes a program when it is used, so each one draws a single dot
      const dot = gl!.createRenderbuffer(), target = gl!.createFramebuffer()
      gl!.bindRenderbuffer(gl!.RENDERBUFFER, dot)
      gl!.renderbufferStorage(gl!.RENDERBUFFER, gl!.RGBA8, 1, 1)
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, target)
      gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.RENDERBUFFER, dot)
      gl!.viewport(0, 0, 1, 1)
      for (const p of made) {
        gl!.useProgram(p.made)
        gl!.drawArrays(gl!.TRIANGLES, 0, 3)
      }
      gl!.deleteFramebuffer(target)
      gl!.deleteRenderbuffer(dot)
      await done()
    }
    building = false
    if (!right) return
    for (const p of made) {
      gl!.useProgram(p.made)
      gl!.uniform1i(p.at("once"), 1)
    }
    return made
  }
  const first = await build([CLOUDS], [RAYS], [HEIGHTS], [LAND], [COPY], [STAMP_FRAGMENT, STAMP_VERTEX], [SCENE(false)])
  if (!first) { finished(); return none() }
  const [cloudy, traced, heights, land, copy, stamped] = first
  let scene = first[6], wood: typeof scene | undefined
  const texture = (unit: number, filter: number) => {
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value)
    return t
  }
  const cloudTexture = texture(0, gl.LINEAR), buffer = gl.createFramebuffer()
  // Three pictures of the land: one turns into the next, while another is being traced for a new position of the sun
  const lands = [texture(1, gl.LINEAR), texture(1, gl.LINEAR), texture(7, gl.LINEAR)], landBuffer = gl.createFramebuffer()
  const heightTexture = texture(3, gl.LINEAR), heightBuffer = gl.createFramebuffer()
  const rayTexture = texture(2, gl.LINEAR), rayBuffer = gl.createFramebuffer()
  const woodTexture = texture(4, gl.LINEAR), woodBuffer = gl.createFramebuffer()
  // The sky itself changes slowly. It is kept as a picture, and the birds are put on a copy of it
  const viewTexture = texture(6, gl.LINEAR), viewBuffer = gl.createFramebuffer(), stamp = stamper(gl, stamped, 5, 1)
  const SET = ["stars", "moon", "moonlit", "night", ...ANGLES] as const
  let at: Record<string, WebGLUniformLocation | null> = {}
  function use(p: typeof scene) {
    gl!.useProgram(p.made)
    for (const [k, name] of ["cloudy", "land", "rays", "heights", "wood"].entries()) if (k !== 3) gl!.uniform1i(p.at(name), k)
    if (p === traced) return
    gl!.uniform1i(p.at("before"), 7)
    scene = p
    at = Object.fromEntries(["time", "aspect", "sink", "glow", "veil", "lift", "fall", "day", "place", "lune", "turned", ...SET, ...COLOURS].map((name) => [name, p.at(name)]))
  }
  use(traced)
  use(scene)
  gl.useProgram(copy.made)
  gl.uniform1i(copy.at("view"), 6)
  // Once the page is there: the wood, and the scene that shows it. The game page does not go down there
  let growing = false
  const grow = () => {
    if (growing || !ready) return
    if (world.game) return finished()
    growing = true
    hold()
    below().finally(finished)
  }
  async function below() {
    const trees = await build([TREES]), whole = trees && await build([SCENE(true)])
    if (!whole) return
    wood = trees[0]
    use(whole[0])
    // More to draw from here on, so what has been measured no longer counts
    times = []
    tried = 0
    settled = false
    if (world.paused) wake()
  }
  const cloudAt = [cloudy.at("time"), cloudy.at("aspect"), cloudy.at("sink")]
  const rayAt = Object.fromEntries(["aspect", "sink", "lift", "moonlit", "place", "lune"].map((name) => [name, traced.at(name)]))
  let planted = ROWS, woods = [1, 1], small = [1, 1], tiny = [1, 1], size = [1, 1], shown = 0, turned = 1, strip = STRIPS, light = [0, 0, 0], ready = false, bare = true, area = [1, 1], empty = true
  // Where things are in the picture. The sun and the moon stay beside the text, over the valley, and on a phone below the scores
  const places = () => {
    const wide = area[0] / area[1], roomy = Math.min(1, Math.max(0, (wide - 0.8) / 0.7)), high = wide < 0.8 ? 0.6 : 0.74
    const put = (x: number, y: number) => [mix(0.2, 0.33, roomy) + mix(0.2, 0.1, roomy) * x, 0.205 + (high - 0.205) * y]
    const sun = put(look.x, look.y), moon = put(look.moonX, look.moonY), day = Math.min(1, Math.max(0, (look.y + 0.3) / 0.25))
    // What lights the land and the birds. In a night without a moon it comes from high up
    const lamp = sun.map((v, i) => mix(mix([0.33, high][i], moon[i], look.risen), v, day))
    return { sun, moon, lamp }
  }
  const sunward = () => {
    const [x, y] = places().lamp, v = [0.85 + (x - 0.33) * 2.2, Math.max(0.36, y * 1.05), -0.12], l = Math.hypot(...v)
    return v.map((x) => x / l)
  }
  // The wood never changes, so it is drawn once for every window size, also in strips
  function plant() {
    if (planted >= ROWS || !ready || !wood) return
    gl!.useProgram(wood.made)
    gl!.uniform1f(wood.at("aspect"), area[0] / area[1])
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, woodBuffer)
    gl!.viewport(0, 0, woods[0], woods[1])
    gl!.enable(gl!.SCISSOR_TEST)
    const from = Math.floor((woods[0] * planted) / ROWS)
    gl!.scissor(from, 0, Math.floor((woods[0] * (planted + 1)) / ROWS) - from, woods[1])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    gl!.disable(gl!.SCISSOR_TEST)
    planted++
  }
  // Traces one strip of the land per frame, so that the page stays smooth
  function trace() {
    const next = sunward()
    if (strip >= STRIPS) {
      if (Math.hypot(...next.map((v, i) => v - light[i])) < 0.012) return
      light = next
      strip = 0
    }
    const width = area[0] / area[1]
    gl!.useProgram(land.made)
    gl!.uniform1i(land.at("heights"), 3)
    gl!.uniform1f(land.at("aspect"), width)
    gl!.uniform3fv(land.at("sunward"), light)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, landBuffer)
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, lands[(shown + 1) % 3], 0)
    gl!.viewport(0, 0, size[0], size[1])
    gl!.enable(gl!.SCISSOR_TEST)
    const from = Math.floor((size[0] * strip) / STRIPS)
    gl!.scissor(from, 0, Math.floor((size[0] * (strip + 1)) / STRIPS) - from, size[1])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    gl!.disable(gl!.SCISSOR_TEST)
    if (++strip < STRIPS) return
    gl!.activeTexture(gl!.TEXTURE7)
    gl!.bindTexture(gl!.TEXTURE_2D, lands[shown])
    shown = (shown + 1) % 3
    gl!.activeTexture(gl!.TEXTURE1)
    gl!.bindTexture(gl!.TEXTURE_2D, lands[shown])
    turned = bare ? 1 : 0
    bare = false
    if (!ready) {
      ready = true
      host.ready()
      setTimeout(grow, side ? 400 : 150)
    }
  }
  // The graphics card sends over what it has drawn while the page goes on
  async function fetched(w: number, h: number, pixels: Uint8Array) {
    const store = gl!.createBuffer()
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, store)
    gl!.bufferData(gl!.PIXEL_PACK_BUFFER, pixels.length, gl!.STREAM_READ)
    gl!.readPixels(0, 0, w, h, gl!.RGBA, gl!.UNSIGNED_BYTE, 0)
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, null)
    const sent = gl!.fenceSync(gl!.SYNC_GPU_COMMANDS_COMPLETE, 0)!
    gl!.flush()
    do await new Promise((r) => setTimeout(r, 12)); while (!gl!.isContextLost() && gl!.clientWaitSync(sent, 0, 0) === gl!.TIMEOUT_EXPIRED)
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, store)
    gl!.getBufferSubData(gl!.PIXEL_PACK_BUFFER, 0, pixels)
    gl!.bindBuffer(gl!.PIXEL_PACK_BUFFER, null)
    gl!.deleteBuffer(store)
    gl!.deleteSync(sent)
  }
  const look = structuredClone(world.sky), view: View = { look, light: [0.74, 0.76], sink: 0, rise: 0 }
  let clock = memory.clock ?? 40 + Math.random() * 200, visit = 0, dusk = 1, fall = 0, moving = false

  // How much of the way there is to go: the whole page, or one screen on a short one. The lake is always at the very bottom
  const goal = () => Math.min(1, Math.max(0, world.scroll / (world.down > world.screen / 2 ? world.down : world.screen)))
  // seconds since the last time; 0 without animation, which finishes everything at once
  function draw(seconds: number) {
    const still = !seconds, ease = still ? 1 : 1 - 0.92 ** (seconds * 60), aspect = area[0] / area[1], now = performance.now()
    const to = world.sky
    gl!.useProgram(scene.made)
    for (const key of COLOURS) {
      look[key] = look[key].map((v, i) => v + (to[key][i] - v) * ease)
      gl!.uniform3fv(at[key], look[key])
    }
    for (const key of NUMBERS) look[key] += (to[key] - look[key]) * ease
    for (const key of ANGLES) { const off = to[key] - look[key]; look[key] += (off - 2 * Math.PI * Math.round(off / (2 * Math.PI))) * ease } // the short way round
    turned = still ? 1 : Math.min(1, turned + 1 / STRIPS) // as long as the next picture of the land takes
    // Calmer once you scroll down to read
    const read = Math.min(1, world.scroll / (world.screen * 0.7))
    dusk += (1 - 0.35 * read - dusk) * ease
    // Down through the scene: the end of the page is the lake
    fall += (goal() - fall) * (still ? 1 : 1 - 0.86 ** (seconds * 60))
    if (fall < 0.0005) fall = 0
    const sink = -0.3 * fall, lift = 0.6 * fall
    gl!.uniform1f(at.glow, look.glow * dusk)
    const { sun, moon, lamp } = places()
    view.sink = 0.9 * fall
    view.rise = 1.7 * fall
    gl!.uniform1f(at.lift, lift)
    gl!.uniform1f(at.turned, turned)
    gl!.uniform1f(at.day, visit)
    gl!.uniform1f(at.fall, planted < ROWS ? 0 : fall)
    view.light = [0.5 + lamp[0], 1 - lamp[1] + sink]
    for (const key of SET) gl!.uniform1f(at[key], look[key])
    // A high sun or moon is faint where it would be behind text: on narrow pages, and once you read on
    gl!.uniform1f(at.veil, (aspect < 1.25 && !world.game ? 0.25 : 1) * (1 - 0.6 * read))
    gl!.uniform2f(at.place, sun[0], sun[1])
    gl!.uniform2f(at.lune, moon[0], moon[1])
    for (const [i, value] of [clock, aspect, sink].entries()) {
      gl!.useProgram(cloudy.made)
      gl!.uniform1f(cloudAt[i], value)
      gl!.useProgram(scene.made)
      gl!.uniform1f([at.time, at.aspect, at.sink][i], value)
    }
    // Without animation there is only this one frame, so finish the land at once
    if (still) { do trace(); while (strip < STRIPS); while (wood && planted < ROWS) plant() }
    else if (ready && wood && planted < ROWS) plant()
    else for (let k = bare ? 4 : 1; k > 0; k--) trace() // faster while there is no land yet
    host.told(view)
    if (!ready) return // nothing can be seen yet
    gl!.useProgram(cloudy.made)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, buffer)
    gl!.viewport(0, 0, small[0], small[1])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    gl!.useProgram(traced.made)
    gl!.uniform1f(rayAt.aspect, aspect)
    gl!.uniform1f(rayAt.sink, sink)
    gl!.uniform1f(rayAt.lift, lift)
    gl!.uniform1f(rayAt.moonlit, look.moonlit)
    gl!.uniform2f(rayAt.place, sun[0], sun[1])
    gl!.uniform2f(rayAt.lune, moon[0], moon[1])
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, rayBuffer)
    gl!.viewport(0, 0, tiny[0], tiny[1])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    gl!.useProgram(scene.made)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, viewBuffer)
    gl!.viewport(0, 0, area[0], area[1])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    empty = false
    if (!pictured && !fall && (still ? wood : now - started > 2200)) { pictured = true; picture() }
  }

  // What the visitor sees: the sky as it was drawn last, and on it the birds where they are now
  function show(birds = true) {
    if (!ready || empty) return
    gl!.useProgram(copy.made)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null)
    gl!.viewport(0, 0, canvas.width, canvas.height)
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)
    if (birds) stamp(host.stamps, view.rise, view.sink)
  }
  // The birds are back before anybody can see that they were gone
  function still() {
    if (!ready || empty) return
    show(false)
    const taken = createImageBitmap(canvas)
    show()
    return taken
  }

  // A picture of this sky, for the moment before the next page has drawn its own (see theme.js)
  let pictured = false
  const started = performance.now()
  async function picture() {
    try {
      const theme = world.dark, { moment } = world, top = look.top, w = Math.min(1600, area[0]), h = Math.round((w * area[1]) / area[0]), pixels = new Uint8Array(w * h * 4)
      const less = gl!.createRenderbuffer(), target = gl!.createFramebuffer()
      gl!.bindRenderbuffer(gl!.RENDERBUFFER, less)
      gl!.renderbufferStorage(gl!.RENDERBUFFER, gl!.RGBA8, w, h)
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, target)
      gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.RENDERBUFFER, less)
      gl!.viewport(0, 0, w, h)
      gl!.drawArrays(gl!.TRIANGLES, 0, 3)
      await fetched(w, h, pixels)
      gl!.deleteFramebuffer(target)
      gl!.deleteRenderbuffer(less)
      const small = blank(w, h), pen = small.getContext("2d", { willReadFrequently: true })!
      const image = pen.createImageData(w, h)
      for (let y = 0; y < h; y++) image.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
      pen.putImageData(image, 0, 0)
      // Some browsers hand out made-up pictures, for privacy
      const [red, green, blue] = pen.getImageData(3, 3, 1, 1).data
      if (Math.abs(red / 255 - top[0]) + Math.abs(green / 255 - top[1]) + Math.abs(blue / 255 - top[2]) > 0.25) return
      const file = await (small.convertToBlob?.({ type: "image/jpeg", quality: 0.82 }) ?? new Promise<Blob | null>((r) => (small as unknown as HTMLCanvasElement).toBlob(r, "image/jpeg", 0.82))), reader = new FileReader()
      if (!file) return
      reader.onload = () => host.picture({ dark: theme, aspect: world.aspect, when: Date.now(), moment, clock, picture: reader.result as string })
      reader.readAsDataURL(file)
    } catch { /* the same */ }
  }

  function fit() {
    area = sizes.map((v) => Math.round(v * sharp))
    empty = true
    gl!.activeTexture(gl!.TEXTURE6)
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, area[0], area[1], 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, viewBuffer)
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, viewTexture, 0)
  }

  // A graphics card that cannot keep up gets a sky with fewer pixels, unless that does not help
  let sharp = memory.sharp, sizes = [1, 1], times: number[] = [], before = 0, tried = 0, was = sharp, settled = false
  function watch(now: number) {
    if (before && now > before) times.push(Math.min(200, now - before))
    before = now
    const all = times.reduce((a, b) => a + b, 0), mean = all / times.length
    if (times.length < 8 || all < 1500) return
    times = []
    if (tried && mean > tried * 0.88) { settled = true; sharp = was }
    else if (mean > 21 && sharp > 0.3) { tried = mean; was = sharp; sharp = Math.max(0.3, sharp * Math.min(0.8, Math.max(0.5, Math.sqrt(16 / mean)))) }
    else { settled = tried > 0; return }
    fit()
    memory.sharp = sharp
    host.sharp(sharp)
  }

  // Without animation the sky stands still, but in the game the birds still fly
  // While somebody moves the time it follows by hand
  let lively = 0
  const running = () => (!world.paused || world.game || performance.now() < lively) && !world.hidden
  let frame = 0, last = 0, once = 0
  function loop(now: number) {
    frame = running() ? requestAnimationFrame(loop) : 0
    const busy = !ready || strip < STRIPS || (wood && planted < ROWS), pushed = now < lively, still = world.paused && !pushed
    if (!still) moving = pushed || Math.abs(goal() - fall) > 0.0004
    if (!ready || building || pushed) before = 0
    else if (!settled) watch(now)
    if (building && ready) return
    // Every new picture makes the browser put the whole page together again, so the sky waits for the birds. It drifts
    // slowly: about 30 pictures a second are enough until the page is scrolled, and then half of a fast screen's
    const flown = ready && !!host.fly?.(now)
    if (!still && now - last >= (busy ? 0 : moving ? 10.5 : 27) && (busy || flown || !host.fly)) {
      const seconds = Math.min(0.1, Math.max(0.001, (now - last) / 1000))
      last = now
      if (!world.paused) clock += seconds
      if (fall > 0.7) visit += seconds // the deer waits until you are there
      draw(seconds)
    } else if (!flown) return
    show()
  }
  const wake = () => {
    if (world.paused) once ||= requestAnimationFrame(() => { once = 0; draw(0); show() })
    if (!running()) { cancelAnimationFrame(frame); frame = 0 }
    else if (!frame) { last = performance.now(); before = 0; frame = requestAnimationFrame(loop) }
  }
  let drawnAt = "", later: ReturnType<typeof setTimeout> | undefined
  const resize = () => {
    const { width: clientWidth, height: clientHeight } = world, now = `${clientWidth} ${clientHeight} ${world.ratio}`
    if (now === drawnAt || !clientWidth || !clientHeight) return
    drawnAt = now
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE)
    const ratio = Math.min(2, world.ratio, most / clientWidth), less = Math.min(ratio, Math.sqrt(5e6 / (clientWidth * clientHeight)))
    canvas.width = Math.round(clientWidth * ratio)
    canvas.height = Math.round(clientHeight * ratio)
    sizes = [clientWidth * less, clientHeight * less]
    fit()
    bare = true
    const share = Math.min(0.5, Math.sqrt(4e5 / (clientWidth * clientHeight)))
    small = [Math.ceil(clientWidth * share), Math.ceil(clientHeight * share)]
    gl.activeTexture(gl.TEXTURE0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, small[0], small[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cloudTexture, 0)
    tiny = small.map((v) => Math.ceil(v / 2))
    gl.activeTexture(gl.TEXTURE2)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, tiny[0], tiny[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, rayBuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rayTexture, 0)
    size = [area[0], Math.ceil(area[1] / 2)]
    gl.activeTexture(gl.TEXTURE1)
    for (const t of [lands[(shown + 1) % 3], lands[(shown + 2) % 3], lands[shown]]) {
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size[0], size[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    const columns = Math.min(2048, area[0]), rows = 1024
    gl.activeTexture(gl.TEXTURE3)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, columns, rows, 0, gl.RGBA, gl.HALF_FLOAT, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, heightBuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, heightTexture, 0)
    gl.viewport(0, 0, columns, rows)
    gl.useProgram(heights.made)
    gl.uniform1f(heights.at("aspect"), area[0] / area[1])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    woods = [area[0], Math.min(most, Math.round(area[1] * WOOD))]
    gl.activeTexture(gl.TEXTURE4)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, woods[0], woods[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, woodBuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, woodTexture, 0)
    planted = 0
    light = [0, 0, 0]
    strip = STRIPS
    if (world.paused) wake()
  }
  resize()
  host.staged(view)
  wake()
  listen((next) => {
    // Time itself goes on so slowly that nobody sees a step
    if (next.sky && Math.abs(next.sky.x - look.x) + Math.abs(next.sky.y - look.y) + Math.abs(next.sky.moonX - look.moonX) + Math.abs(next.sky.moonY - look.moonY) > 0.004 && ready) { lively = performance.now() + 1200; if (!frame) wake() }
    if (next.width ?? next.height ?? next.ratio) { clearTimeout(later); later = setTimeout(resize, 150) }
    if ("game" in next) grow()
    if (world.paused || "paused" in next || "hidden" in next || "game" in next) wake()
  }, wake, still)

  // After a graphics reset everything starts again on the same canvas
  const lost = (e: Event) => {
    e.preventDefault()
    canvas.removeEventListener("webglcontextlost", lost)
    listen(() => {}, () => {}, () => undefined)
    cancelAnimationFrame(frame)
    frame = -1 // nothing wakes it
    clearTimeout(later)
    cancelAnimationFrame(once)
    finished()
    memory.clock = clock
    host.lost()
    const back = () => { clearTimeout(over); again() }, over = setTimeout(() => { canvas.removeEventListener("webglcontextrestored", back); none() }, 5000)
    canvas.addEventListener("webglcontextrestored", back, { once: true })
  }
  canvas.addEventListener("webglcontextlost", lost)
}
