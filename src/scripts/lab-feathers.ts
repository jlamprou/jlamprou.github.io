import { beating, starling } from "./birds"
import type { Look } from "./sky-paint"
import { BAR, RING, Stamps } from "./stamps"
// A moment of a match with real birds: the same animals as on the rest of the site, flown by whoever plays in the lab.
// Everything follows from the moment itself, so a match can be seen again, or filmed, and looks the same

export type Moment = {
  n: number; width: number; height: number // half the size of the world
  pos: Float32Array; vel: Float32Array; fresh: Map<number, number> // who has just arrived, and for how many seconds
  falcon: { x: number; y: number; vx: number; vy: number; dive: boolean }
  trail: [number, number][] // where it was, the oldest first
  caught: { x: number; y: number; way: number; age: number; i: number }[] // in the last second and a half
  kind?: Uint8Array // what each bird reacts to: 0 nothing much, 1 the falcon, 2 its neighbours
}
// Where the world is on the screen: its middle, how large one unit is, and how far it is turned (a phone shows it standing up)
export type Place = { x: number; y: number; u: number; turn: number }
export const spot = ({ x, y, u, turn }: Place, a: number, b: number): [number, number] => { const c = Math.cos(turn), s = Math.sin(turn); return [x + u * (a * c - b * s), y - u * (a * s + b * c)] }
export const unspot = ({ x, y, u, turn }: Place, px: number, py: number): [number, number] => { const c = Math.cos(turn), s = Math.sin(turn), a = (px - x) / u, b = (y - py) / u; return [a * c + b * s, b * c - a * s] }
// The world in a picture of this size, with some room above and below
export function fit(w: number, h: number, m: { width: number; height: number }, above: number, below: number): Place {
  const tall = h > w * 1.05, [W, H] = tall ? [m.height, m.width] : [m.width, m.height], room = h - above - below
  return { x: w / 2, y: above + room / 2, u: Math.min((w * 0.96) / (2 * W), room / (2 * H)), turn: tall ? Math.PI / 2 : 0 }
}
// Whoever flies has to aim with a hand, so for them the animals are drawn larger. What is caught, and when, stays the same
export const LARGE = { bird: 1.7, falcon: 1.3 }

// Always the same numbers for the same animal
const luck = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v) }
const MOST = 700, beat = Float32Array.from({ length: MOST }, (_, i) => luck(i + 0.5)), near = Float32Array.from({ length: MOST }, (_, i) => luck(i + 9.3) ** 1.6)
const TINTS = 4, FLAPS = 21, LOW = -0.62, HIGH = 1.1, SEEN = 1.5
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t), css = (c: number[]) => `rgb(${c.map((v) => Math.round(Math.min(1, v) * 255)).join(" ")})`

export class Feathers {
  private key = ""; private dyed = 0
  private cell = 0; private quill = 0; private plus = 0; private below = 0
  private rolls = new Float32Array(MOST).fill(1); private roll = 1; private tuck = 0
  constructor(readonly stamps: Stamps) {}

  // Every wing position once, in the colours of the sky: warm towards the light, cooler away from it
  private prepare(size: number, hunter: number, u: number, ratio: number, look: Look | undefined, dark: boolean) {
    const font = document.fonts.check("800 100px Archivo"), shape = `${size} ${hunter} ${dark} ${font}`, when = performance.now()
    if (this.key.startsWith(shape) && when - this.dyed < 250) return
    const tints = Array.from({ length: TINTS }, (_, k) => {
      if (!look) { const ink = dark ? "#ffc4ae" : "#a82c16"; return [ink, ink] }
      const t = k / (TINTS - 1), warm = dark ? mix(look.disc, [1, 1, 1], 0.12) : mix(look.near, look.sun, 0.12), cool = dark ? mix(mix(look.mid, [1, 1, 1], 0.6), look.disc, 0.35) : mix(look.near, look.top, 0.02).map((v) => v * 0.72), body = mix(cool, warm, t)
      return [css(body), css(mix(body, look.mid, dark ? 0.42 : 0.35))]
    })
    const now = `${shape} ${tints}`
    if (now === this.key) return
    this.key = now; this.dyed = when
    const { stamps } = this, sheet = stamps.sheet as HTMLCanvasElement, pen = sheet.getContext("2d")!
    const cell = (this.cell = Math.ceil(size * 2.8)), quill = (this.quill = Math.ceil(u * 0.1)), plus = (this.plus = Math.ceil(Math.max(18 * ratio, u * 0.1))), below = (this.below = cell * TINTS), span = (stamps.span = Math.ceil(hunter * 4.4))
    sheet.width = Math.max(cell * FLAPS, quill * 2 + plus * 2 + span + 8)
    sheet.height = below + Math.max(quill, plus * 2, span)
    stamps.corner = [quill * 2 + plus * 2 + 8, below]
    for (let f = 0; f < FLAPS; f++) for (let t = 0; t < TINTS; t++) { pen.setTransform(size, 0, 0, size, (f + 0.5) * cell, (t + 0.5) * cell); starling(pen, LOW + (f / (FLAPS - 1)) * (HIGH - LOW), tints[t]) }
    for (const [k, colour] of [tints[TINTS - 1][0], dark ? "#ffc56e" : "#875000"].entries()) {
      pen.setTransform(quill / 2.2, 0, 0, quill / 2.2, (k + 0.5) * quill, below + quill / 2)
      pen.fillStyle = colour; pen.beginPath(); pen.moveTo(-1, 0); pen.quadraticCurveTo(0, 0.55, 1, 0); pen.quadraticCurveTo(0, -0.55, -1, 0); pen.fill()
    }
    pen.resetTransform()
    pen.fillStyle = "#ff6a4d"; pen.textAlign = "center"; pen.font = `800 ${plus}px Archivo, sans-serif`
    pen.fillText("+1", quill * 2 + plus, below + plus * 1.3)
    stamps.gold = dark ? [1, 0.773, 0.431] : [0.529, 0.314, 0]
    stamps.drawn++
  }

  // place in pixels of the picture, now in milliseconds, dt in seconds. light: where it comes from. mine: somebody plays, and is told what they catch
  draw(m: Moment, place: Place, o: { width: number; height: number; ratio: number; now: number; dt: number; look?: Look; dark: boolean; light: [number, number]; mine: boolean }) {
    const { stamps, rolls } = this, { u } = place, { width, height, now, dark } = o, c = Math.cos(place.turn), s = Math.sin(place.turn), sixtieths = Math.min(6, o.dt * 60), nearer = (v: number) => 1 - (1 - v) ** sixtieths, turning = nearer(0.14)
    const X = (a: number, b: number) => place.x + u * (a * c - b * s), Y = (a: number, b: number) => place.y - u * (a * s + b * c)
    const real = Math.max(0.031 * u, 6.5 * o.ratio), small = real * (o.mine ? LARGE.bird : 1), hunter = real * (o.mine ? LARGE.falcon : 1), { lx, ly } = { lx: o.light[0] * width, ly: o.light[1] * height }
    stamps.clear(); stamps.width = width; stamps.height = height; stamps.veil = 1
    this.prepare(Math.ceil(small * 1.7), Math.ceil(hunter * 2.6), u, o.ratio, o.look, dark)
    // An animal is seen from the side, and rolls over when it turns around, so it is never upside down
    const upright = (roll: number, vx: number, vy: number) => { const across = (vx * c - vy * s) / (Math.hypot(vx, vy) || 1); return Math.abs(across) < 0.12 ? roll : roll + (Math.sign(across) - roll) * turning }
    const flat = (roll: number) => Math.sign(roll || 1) * Math.max(0.5, Math.abs(roll))
    const { cell, quill, below, plus } = this
    for (let i = 0; i < m.n; i++) {
      const close = near[i % MOST], x = m.pos[i * 2], y = m.pos[i * 2 + 1], vx = m.vel[i * 2], vy = m.vel[i * 2 + 1], long = (small * (0.95 + 0.62 * close)) / (Math.hypot(vx, vy) || 1), px = X(x, y), py = Y(x, y), new_ = m.fresh.get(i)
      const roll = (rolls[i % MOST] = new_ !== undefined && new_ < 0.1 ? Math.sign(vx * c - vy * s) || 1 : upright(rolls[i % MOST], vx, vy))
      // A few beats, then a glide with the wings a little raised
      const beats = Math.sin(now / 700 + beat[i % MOST] * 7) > -0.3, angle = beats ? beating(now / 55 + beat[i % MOST] * 40) : 0.2, lit = Math.max(0, 1 - Math.hypot(px - lx, py - ly) / (height * 0.95))
      stamps.add(px, py, long * (vx * c - vy * s), -long * (vx * s + vy * c), flat(roll), Math.round(((angle - LOW) / (HIGH - LOW)) * (FLAPS - 1)) * cell, Math.round(lit * (TINTS - 1)) * cell, cell, cell, (0.66 + 0.34 * close) * (new_ === undefined ? 1 : Math.min(1, new_ / 0.4)))
    }
    const ring = (x: number, y: number, r: number, wide: number, alpha: number) => stamps.add(x, y, r + wide + 1, 0, -1, r + wide + 1, r, wide / 2, 0, alpha, RING)
    for (const p of m.caught) {
      const x = X(p.x, p.y), y = Y(p.x, p.y), grown = p.age / 0.35, out = 1 - Math.exp(-p.age * 6), fade = Math.min(1, (SEEN - p.age) / 0.7)
      if (grown < 1) ring(x, y, u * (0.045 + grown * 0.13), u * 0.011, 1 - grown)
      // Feathers burst out, most of them on the way the falcon was going, slow down in the air and sink
      for (let k = 0; k < (o.mine ? 14 : 8); k++) {
        const r = (q: number) => luck(p.i * 31 + k * 7 + q), a = -(p.way + place.turn) + (r(1) + r(2) - 1) * 2.6, t = a + (r(3) * 6 - 3) * p.age, long = u * (0.028 + r(4) * 0.03), far = 0.09 + r(5) * 0.34
        stamps.add(x + u * (Math.cos(a) * far * out + Math.sin(p.age * 6 + k) * 0.018 * p.age), y + u * (Math.sin(a) * far * out + 0.1 * p.age * p.age), Math.cos(t) * long, Math.sin(t) * long, 1, k % 3 ? 0 : quill, below, quill, quill, fade)
      }
      if (o.mine) stamps.add(x, y - u * (0.12 + 0.17 * out) - plus * 0.3, plus, 0, -1, quill * 2, below, plus * 2, plus * 2, Math.min(1, fade * 1.2))
    }
    const f = m.falcon, path = [...m.trail, [f.x, f.y] as [number, number]]
    for (let i = 1; i < path.length; i++) {
      const x0 = X(...path[i - 1]), y0 = Y(...path[i - 1]), x1 = X(...path[i]), y1 = Y(...path[i]), wide = (u * 0.012 * i) / path.length, long = Math.hypot(x1 - x0, y1 - y0) / 2
      if (long > 0.01) stamps.add((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (wide + 1) / long, wide, wide + 1, 0, 0, (i / path.length) * (f.dive ? 0.8 : 0.3), BAR)
    }
    this.tuck += (+f.dive - this.tuck) * nearer(f.dive ? 0.3 : 0.1)
    this.roll = upright(this.roll, f.vx || 1, f.vy)
    const long = (hunter * 2.6) / (Math.hypot(f.vx || 1, f.vy) || 1), half = stamps.span / 2, vx = f.vx || 1
    stamps.pose = [long * (vx * c - f.vy * s), -long * (vx * s + f.vy * c), flat(this.roll), Math.sin(now / 900) > -0.2 ? beating(now / 100) : 0.16, this.tuck, +dark]
    stamps.add(X(f.x, f.y), Y(f.x, f.y), half, 0, -1, stamps.corner[0], stamps.corner[1], half * 2, half * 2, 1)
  }
}
