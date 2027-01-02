import { dart } from "./lab-draw"
import { LARGE, spot, type Moment, type Place } from "./lab-feathers"
// The sheet of grid paper that the lab is drawn on, on its way to the sky and back. It lifts off the page, and paint
// spreads over it from the falcon, like water colour: a dark edge where it stops, some of it running on into the dry
// paper, drops ahead of it. Where it is wet, one still sees the lines. Where it has settled, the sky is there.

export type Colours = Record<"ink" | "soft" | "line" | "red" | "blue" | "sheet", string>
export type Sheet = {
  width: number; height: number; ratio: number // of the picture, and how many of its pixels make one of the page
  edge: [number, number, number, number] // of the sheet: left, top, right, bottom
  place: Place; world: [number, number]; fine: number // how far apart the lines are
  lift: number; spread: number // above the page, from 0 to 1, and how far the lines go on outside of the world
  front: number; from: [number, number] // how far the paint has come: 0 none, 1 all of it
  paint: number[]; deep: number[]
}
// How far a point is from where the paint begins, as a share of the longest way
const reach = ({ width, height, from: [x, y] }: Sheet) => Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
const spreads = (front: number) => front * 2 - 0.2
// How much of a place is still paper, from 1 to 0, without the small bends of the edge
export const dry = (s: Sheet, x: number, y: number) => (s.front > 0 ? Math.min(1, Math.max(0, (Math.hypot(x - s.from[0], y - s.from[1]) / reach(s) - spreads(s.front)) * 9 + 0.6)) : 1)

const CODE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform vec2 size, world, from, turn; uniform vec4 edge; uniform vec3 place, paper, line, rim, paint, deep; uniform float fine, spread, lift, front, far, px;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float slope(vec2 i, vec2 f) { float a = 6.2832 * hash(i); return dot(vec2(cos(a), sin(a)), f); }
// Soft hills between about -1 and 1, without corners
float waves(vec2 p) { vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.); return 1.5 * mix(mix(slope(i, f), slope(i + vec2(1, 0), f - vec2(1, 0)), u.x), mix(slope(i + vec2(0, 1), f - vec2(0, 1)), slope(i + 1., f - 1.), u.x), u.y); }
float drawn(float off) { return clamp(.5 * px + .5 - off, 0., 1.); }
float grid(vec2 w, float gap) { vec2 d = abs(fract(w / gap + .5) - .5) * gap * place.z; return max(drawn(d.x), drawn(d.y)); }
void main() {
  vec2 p = vec2(uv.x, 1. - uv.y) * size, q = vec2(p.x - place.x, place.y - p.y) / place.z, w = vec2(q.x * turn.x + q.y * turn.y, q.y * turn.x - q.x * turn.y);
  // The sheet and its lines
  vec2 off = abs(w) - world; float inside = step(max(off.x, off.y), 0.), some = mix(spread, 1., inside);
  vec3 c = mix(paper, line, .28 * some * grid(w, fine)); c = mix(c, line, .75 * some * grid(w, fine * 5.));
  float border = max(off.x, off.y) * place.z; c = mix(c, rim, drawn(abs(border)) * mix(1., .6, spread));
  vec2 b = max(edge.xy - p, p - edge.zw); float out_ = length(max(b, 0.)) + min(max(b.x, b.y), 0.);
  // The paint
  vec2 k = p / px, k2 = mat2(.8, .6, -.6, .8) * k; float d = distance(p, from) / far;
  float wet = (front - d) * far / px + (110. * waves(k / 250.) + 46. * waves(k2 / 92. + 7.)) * (.2 + .8 * smoothstep(0., .22, d));
  if (abs(wet) < 90.) wet += 11. * waves(k / 31. + 3.) + 4. * waves(k2 / 11.) + 1.2 * waves(k / 3.7);
  vec2 cell = floor(k / 120.), mid = (cell + .25 + .5 * vec2(hash(cell + 2.), hash(cell + 5.))) * 120.;
  float when = distance(mid * px, from) / far - .07 - .16 * hash(cell + 11.), drop = (4. + 22. * pow(hash(cell + 17.), 2.)) * clamp((front - when) * 16., 0., 1.) - distance(k, mid) + 3. * waves(k / 13.);
  if (front > max(when, .02) && hash(cell + 23.) > .35) wet = max(wet, drop);
  float covers = smoothstep(0., 1.6, wet), thin = exp(-max(wet, 0.) / 70.) * (1.02 - smoothstep(150., 260., wet));
  float grain = noise(k / 3.1) * .5 + noise(k / 1.3) * .5;
  c = mix(c, paint, .34 * exp(min(wet, 0.) / 20.) * step(-120., wet) * (.55 + .9 * grain) * step(.0001, front + .2));
  float stays = mix(1., thin * (.66 + .3 * (grain - .5)), covers), stain = covers * exp(-max(wet, 0.) / 4.5) * .75;
  color = vec4(mix(c, deep, stain), max(stays, stain));
  color.rgb *= color.a;
  // What it throws on the page while it is lifted
  float on = clamp(.5 - out_, 0., 1.), shade = lift * .34 * exp(-max(out_ - 4. * px, 0.) / (26. * px));
  color = color * on + vec4(0., 0., 0., shade) * (1. - on);
}`
const EVERYWHERE = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`
const numbers = (colour: string) => { const v = colour.match(/^#(..)(..)(..)$/); return v ? v.slice(1).map((x) => parseInt(x, 16) / 255) : [0, 0, 0] }

export function paper(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false })
  if (!gl) return
  const made = gl.createProgram()!
  for (const [type, code] of [[gl.VERTEX_SHADER, EVERYWHERE], [gl.FRAGMENT_SHADER, CODE]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, code); gl.compileShader(s)
    if (import.meta.env.DEV && !gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error("paper:", gl.getShaderInfoLog(s))
    gl.attachShader(made, s)
  }
  gl.linkProgram(made)
  const at: Record<string, WebGLUniformLocation | null> = {}, where = (name: string) => (at[name] ??= gl.getUniformLocation(made, name))
  return (s: Sheet, c: Colours) => {
    const w = Math.round(s.width), h = Math.round(s.height)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    gl.viewport(0, 0, w, h)
    gl.useProgram(made)
    const put = { size: [w, h], world: s.world, from: s.from, turn: [Math.cos(s.place.turn), Math.sin(s.place.turn)], edge: s.edge, place: [s.place.x, s.place.y, s.place.u], paper: numbers(c.sheet), line: numbers(c.line), rim: numbers(c.soft), paint: s.paint, deep: s.deep, fine: [s.fine], spread: [s.spread], lift: [s.lift], front: [s.front > 0 ? spreads(s.front) : -9], far: [reach(s)], px: [s.ratio] }
    for (const [name, v] of Object.entries(put)) [gl.uniform1fv, gl.uniform2fv, gl.uniform3fv, gl.uniform4fv][v.length - 1].call(gl, where(name), v)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}

// Everybody in ink, as in the lab: what the paint has not reached yet
export function ink(g: CanvasRenderingContext2D, m: Moment, place: Place, c: Colours, ratio: number, sheet?: Sheet, mine = false) {
  const left = (x: number, y: number) => (sheet ? dry(sheet, x, y) : 1)
  const size = Math.min(Math.max(0.034 * place.u, 4 * ratio), Math.max(12 * ratio, 0.03 * place.u)), groups = new Map<string, [number, number, number][]>()
  for (let i = 0; i < m.n; i++) {
    const [x, y] = spot(place, m.pos[i * 2], m.pos[i * 2 + 1]), seen = Math.round(left(x, y) * 8) / 8
    if (!seen) continue
    const key = `${m.kind?.[i] ?? 0}${seen}`, all = groups.get(key) ?? []
    all.push([x, y, Math.atan2(m.vel[i * 2 + 1], m.vel[i * 2]) + place.turn]); groups.set(key, all)
  }
  for (const [key, all] of groups) { g.globalAlpha = +key.slice(1); g.fillStyle = [c.ink, c.red, c.blue][+key[0]]; g.beginPath(); for (const b of all) dart(g, ...b, size * (mine ? LARGE.bird : 1)); g.fill() }
  const f = m.falcon, [x, y] = spot(place, f.x, f.y), seen = left(x, y)
  g.globalAlpha = seen
  if (seen) {
    const way = m.trail.map((p) => spot(place, ...p))
    g.strokeStyle = c.red; g.lineWidth = 2 * ratio
    for (let i = 1; i <= way.length; i++) { const to = way[i] ?? [x, y]; g.globalAlpha = seen * 0.7 * (i / way.length); g.beginPath(); g.moveTo(...way[i - 1]); g.lineTo(to[0], to[1]); g.stroke() }
    g.globalAlpha = seen; g.fillStyle = c.red; g.strokeStyle = c.sheet; g.lineWidth = 3 * ratio
    g.beginPath(); dart(g, x, y, Math.atan2(f.vy, f.vx) + place.turn, size * (f.dive ? 2.7 : 2.3) * (mine ? LARGE.falcon : 1)); g.stroke(); g.fill()
  }
  // What was just caught: a cross that fades
  g.strokeStyle = c.red; g.lineWidth = 2.5 * ratio
  for (const p of m.caught) { const [x, y] = spot(place, p.x, p.y), r = size * (0.7 + p.age * 0.5); g.globalAlpha = left(x, y) * Math.max(0, 1 - p.age / 1.1); g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); g.stroke() }
  g.globalAlpha = 1
}
