// Learning in the browser: PPO with a small network, in the same sky that the judge uses. Several workers each fly
// their own games and learn from them; after every round their networks are averaged into one
import { Arena, OFFICIAL, OWN, PREDATOR_OBS, PREY_OBS, WORLDS } from "./engine"
import type { Pilot, Side } from "./play"
import { simd, type Simd } from "./simd"

export type Plan = {
  side: Side
  hidden: [number, number] // neurons in the two layers, multiples of four
  reward: { catch: number; near: number; miss: number; edge: number; friends: number }
  ahead: number // how much the next moment counts, compared with this one
  pace: number // how big a step it learns
  wild: number // how much it is rewarded for trying things
  loose: number // how much it tries at first, as a logarithm
  worlds?: string[] // which worlds it practises in. Without any, the official one
}
export const GAMES = { predator: 42, prey: 6 }, BIRDS = 60, STEPS = 64
const LAMBDA = 0.95, TRICKS = 0.2
export const SEES = { prey: PREY_OBS, predator: PREDATOR_OBS }, SAYS = { prey: 2, predator: 3 }
// Fewer birds in a smaller sky, with as much room for each
const small = (r: typeof OFFICIAL) => ({ ...r, birds: BIRDS, width: r.width * Math.sqrt(BIRDS / r.birds), height: r.height * Math.sqrt(BIRDS / r.birds) })
export const SKY = small(OFFICIAL)

const padded = (n: number) => Math.ceil(n / 4) * 4
export const WIDE = { prey: padded(PREY_OBS), predator: padded(PREDATOR_OBS) } // what they see, filled up with zeros to a multiple of four
const layers = (p: Plan, out: number) => [WIDE[p.side], ...p.hidden, out]
const count = (l: number[]) => l.slice(1).reduce((s, h, k) => s + (l[k] + 1) * h, 0)
// All numbers of a model in one row: the network that acts, the one that guesses how good a moment is, and how freely it tries things
export const sizes = (p: Plan) => { const acts = count(layers(p, SAYS[p.side])), all = acts + count(layers(p, 1)) + 2; return { acts, all } }
export function fresh(p: Plan) {
  const w = new Float32Array(sizes(p).all), out = SAYS[p.side]
  let at = 0
  for (const l of [layers(p, out), layers(p, 1)]) for (let k = 1; k < l.length; k++) { const n = l[k - 1] * l[k], wide = (k === 3 && l[k] === out ? 0.01 : 1) / Math.sqrt(l[k - 1]); for (let i = 0; i < n; i++) w[at + i] = (Math.random() * 2 - 1) * wide; at += n + l[k] }
  w.fill(p.loose, at)
  return w
}

// Two layers of tanh. It reads four rows of x at a time
class Net {
  readonly out: Float32Array
  readonly slope: Float32Array // of the loss, for every answer: fill this in before learn()
  private a: Float32Array
  private b: Float32Array
  private da: Float32Array
  private db: Float32Array
  private second: number
  private third: number
  constructor(readonly k: Simd, readonly l: number[], readonly at: number, readonly x: Float32Array, readonly w: Float32Array, readonly g?: Float32Array) {
    this.a = k.room(4 * l[1]); this.b = k.room(4 * l[2]); this.da = k.room(4 * l[1]); this.db = k.room(4 * l[2])
    this.out = new Float32Array(4 * l[3]); this.slope = new Float32Array(4 * l[3])
    this.second = at + (l[0] + 1) * l[1]; this.third = this.second + (l[1] + 1) * l[2]
  }
  run(rows: number) {
    const { k, l: [n, h, m, z], w, a, b, out, at, second, third, x } = this, W = w.byteOffset, A = a.byteOffset, X = x.byteOffset
    for (let q = 0; q < rows; q++) {
      const p = q * h, r = q * m
      for (let i = 0, s = at + n * h; i < h; i++) a[p + i] = w[s + i]
      k.mul(A + p * 4, W + at * 4, X + q * n * 4, X + (q + 1) * n * 4, h * 4)
      k.tanh(A + p * 4, A + p * 4, A + (p + h) * 4)
      for (let i = 0, s = second + h * m; i < m; i++) b[r + i] = w[s + i]
      k.mul(b.byteOffset + r * 4, W + second * 4, A + p * 4, A + (p + h) * 4, m * 4)
      k.tanh(b.byteOffset + r * 4, b.byteOffset + r * 4, b.byteOffset + (r + m) * 4)
      for (let j = 0; j < z; j++) { let s = w[third + m * z + j]; for (let i = 0; i < m; i++) s += b[r + i] * w[third + i * z + j]; out[q * z + j] = s }
    }
    return out
  }
  learn() {
    const { k, l: [n, h, m, z], w, a, b, da, db, slope, at, second, third, x } = this, g = this.g!, W = w.byteOffset, G = g.byteOffset
    for (let q = 0; q < 4; q++) {
      const p = q * h, r = q * m
      for (let j = 0; j < z; j++) g[third + m * z + j] += slope[q * z + j]
      for (let i = 0; i < m; i++) { const y = b[r + i]; let s = 0; for (let j = 0; j < z; j++) { const d = slope[q * z + j]; s += w[third + i * z + j] * d; g[third + i * z + j] += y * d } g[second + h * m + i] += db[r + i] = s * (1 - y * y) }
      k.back(da.byteOffset + p * 4, da.byteOffset + (p + h) * 4, W + second * 4, db.byteOffset + r * 4, m * 4)
      for (let i = 0; i < h; i++) g[at + n * h + i] += da[p + i] *= 1 - a[p + i] * a[p + i]
    }
    k.outer(G + second * 4, a.byteOffset, a.byteOffset + h * 4, db.byteOffset, m * 4, h * 4)
    k.outer(G + at * 4, x.byteOffset, x.byteOffset + n * 4, da.byteOffset, h * 4, n * 4)
  }
}
export function desk(p: Plan, learns: boolean) {
  const { acts, all } = sizes(p), D = WIDE[p.side], k = simd(padded(all) * (learns ? 2 : 1) + 4 * D + 16 * (p.hidden[0] + p.hidden[1]) + 64)
  const w = k.room(all), g = learns ? k.room(all) : undefined, x = k.room(4 * D)
  return { w, g, x, actor: new Net(k, layers(p, SAYS[p.side]), 0, x, w, g), critic: new Net(k, layers(p, 1), acts, x, w, g) }
}
// The part that flies, without the one that guesses
export const acting = (p: Plan, w: Float32Array) => w.slice(0, sizes(p).acts)
// Lets a model fly while it is still learning. Without the tries: it does what it thinks is best.
// Browsers give out only so many memories, and an arms race has many models. So those of the same shape share a few desks:
// whoever flies sits down at the one that nobody used for the longest time, unless it still has its own
type Desk = ReturnType<typeof desk> & { who?: object; last: number }
const desks = new Map<string, Desk[]>()
let clock = 0
export function flies(p: Plan): Pilot & { set(w: Float32Array): void } {
  const see = SEES[p.side], D = WIDE[p.side], Z = SAYS[p.side], key = `${p.side} ${p.hidden}`, all_ = desks.get(key) ?? desks.set(key, []).get(key)!, w = new Float32Array(sizes(p).acts), me = {}
  function sit() {
    let d = all_.find((d) => d.who === me)
    if (!d) { if (all_.length < 4) all_.push((d = { ...desk(p, false), last: 0 })); else d = all_.reduce((a, b) => (a.last < b.last ? a : b)); d.who = me; d.w.set(w) }
    d.last = ++clock
    return d
  }
  return {
    set(now) { w.set(now.subarray(0, w.length)); for (const d of all_) if (d.who === me) d.who = undefined },
    act(o, rows) { const d = sit(), all = new Float32Array(rows * Z); for (let i = 0; i < rows; i += 4) { const n = Math.min(4, rows - i); for (let q = 0; q < n; q++) d.x.set(o.subarray((i + q) * see, (i + q + 1) * see), q * D); d.actor.run(n); all.set(d.actor.out.subarray(0, n * Z), i * Z) } return all },
  }
}

const chance = (l: number) => 1 / (1 + Math.exp(-l)), gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
export type Round = { w: Float32Array; dives: number; hits: number; each: [caught: number, seconds: number][] } // for every opponent
// foes: whom it meets. One opponent can be several models, such as all the older versions of a rival: then each game takes one of
// them, and another one the next time. who: the opponent in every game, and it may change on the way
export function trainer(p: Plan, foes: Pilot[][], who: number[]) {
  const games = who.length, falcon = p.side === "predator", see = SEES[p.side], D = WIDE[p.side], Z = SAYS[p.side], each = falcon ? 1 : BIRDS, M = games * each, S = M * STEPS, EPOCHS = falcon ? 4 : 3, BATCH = falcon ? 672 : 5760, { all: N } = sizes(p), { w, g: g_, x, actor, critic } = desk(p, true), g = g_!
  const worlds = (p.worlds?.length ? p.worlds : ["Official"]).map((n) => small(WORLDS[n as keyof typeof WORLDS].rules)), sky = Array.from({ length: games }, (_, k) => new Arena(worlds[k % worlds.length], (Math.random() * 1e9) | 0)), foe: Pilot[] = []
  const X = new Float32Array(S * D), did = new Float32Array(S * Z), was = new Float32Array(S), R = new Float32Array(S), last = new Uint8Array(S), V = new Float32Array(S + M), G = new Float32Array(S), order = Int32Array.from({ length: S }, (_, i) => i)
  const m = new Float32Array(N), v = new Float32Array(N), now = new Float32Array(M * D), said = new Float32Array(M * Z)
  let turns = 0
  const seen = () => sky.forEach((a, q) => { const o = falcon ? a.predatorObs : a.preyObs; for (let i = 0; i < each; i++) now.set(o.subarray(i * see, (i + 1) * see), (q * each + i) * D) })
  function fly() {
    const sum = { dives: 0, hits: 0, each: foes.map(() => [0, 0] as [number, number]) }, c = p.reward, e = [Math.exp(w[N - 2]), Math.exp(w[N - 1])]
    sky.forEach((a, q) => { const all = foes[who[q]]; foe[q] = all[(Math.random() * all.length) | 0]; sum.each[who[q]][0] -= a.catches; sum.each[who[q]][1] += STEPS * 0.05; sum.dives -= a.dives; sum.hits -= a.hits })
    seen()
    for (let s = 0; s <= STEPS; s++) {
      const row = s * M
      for (let i = 0; i < M; i += 4) {
        const n = Math.min(4, M - i)
        x.set(now.subarray(i * D, (i + n) * D))
        const worth = critic.run(n)
        for (let q = 0; q < n; q++) V[row + i + q] = worth[q]
        if (s === STEPS) continue
        const out = actor.run(n)
        for (let q = 0; q < n; q++) {
          const k = row + i + q, y = k * Z
          let l = -w[N - 2] - w[N - 1]
          for (let j = 0; j < 2; j++) { const t = gauss(); l -= 0.5 * t * t; said[(i + q) * Z + j] = did[y + j] = out[q * Z + j] + e[j] * t }
          if (falcon) { const dares = chance(out[q * Z + 2]), yes = Math.random() < dares; l += Math.log(Math.max(1e-12, yes ? dares : 1 - dares)); did[y + 2] = +yes; said[(i + q) * Z + 2] = yes ? 20 : -20 } // a sure yes, a sure no
          was[k] = l
        }
      }
      if (s === STEPS) break
      X.set(now, row * D)
      sky.forEach((a, q) => {
        const mine = said.subarray(q * each * Z, (q + 1) * each * Z), other = foe[q].act(falcon ? a.preyObs : a.predatorObs, falcon ? a.n : 1), d0 = a.dives, h0 = a.hits
        const got = falcon ? a.step(other, mine) : a.step(mine, other)
        if (falcon) {
          const o = row * D + q * D
          // A dive that starts now is a miss until it catches something
          R[row + q] = c.catch * got.length + c.near * Math.exp(-Math.hypot(X[o + OWN], X[o + OWN + 1]) / 0.2) - c.miss * (a.dives - d0 - (a.hits - h0))
        } else {
          for (let i = 0; i < each; i++) {
            const k = row + q * each + i, o = k * D
            let near = 0
            for (let j = o + 10; j < o + PREY_OBS; j += 4) if (X[j] || X[j + 1]) near += Math.exp(-Math.hypot(X[j], X[j + 1]) / 2 / 0.25) / 6
            R[k] = c.friends * near - c.near * Math.sqrt(X[o + 6]) - c.edge * (Math.abs(X[o + 1]) + Math.abs(X[o + 2])); last[k] = 0
          }
          for (const i of got) { const k = row + q * each + i; R[k] -= c.catch; last[k] = 1 }
        }
      })
      seen()
    }
    sky.forEach((a, q) => { sum.each[who[q]][0] += a.catches; sum.dives += a.dives; sum.hits += a.hits })
    for (let i = 0; i < M; i++) { let gain = 0; for (let s = STEPS - 1; s >= 0; s--) { const k = s * M + i, on = last[k] ? 0 : p.ahead; gain = R[k] + on * V[k + M] - V[k] + on * LAMBDA * gain; G[k] = gain } }
    return sum
  }
  function learn(pace: number) {
    let mean = 0, wide = 0
    for (let i = 0; i < S; i++) mean += G[i] / S
    for (let i = 0; i < S; i++) wide += (G[i] - mean) ** 2 / S
    wide = Math.sqrt(wide) + 1e-8
    const slope = actor.slope, guess = critic.slope, n = Math.min(BATCH, S)
    for (let e = 0; e < EPOCHS; e++) {
      for (let i = S - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0, t = order[i]; order[i] = order[j]; order[j] = t }
      for (let b = 0; b + n <= S; b += n) {
        g.fill(0)
        const ix = Math.exp(-w[N - 2]), iy = Math.exp(-w[N - 1])
        let gx = -p.wild, gy = -p.wild
        for (let j = b; j < b + n; j += 4) {
          for (let q = 0; q < 4; q++) { const k = order[j + q] * D; x.set(X.subarray(k, k + D), q * D) }
          const out = actor.run(4), worth = critic.run(4)
          for (let q = 0; q < 4; q++) {
            const k = order[j + q], y = q * Z, dx = (did[k * Z] - out[y]) * ix, dy = (did[k * Z + 1] - out[y + 1]) * iy, good = (G[k] - mean) / wide
            let l = -0.5 * (dx * dx + dy * dy) - w[N - 2] - w[N - 1], dares = 0
            if (falcon) { dares = chance(out[y + 2]); l += Math.log(Math.max(1e-12, did[k * Z + 2] ? dares : 1 - dares)) }
            const ratio = Math.exp(l - was[k]), f = ratio * good <= Math.min(1 + TRICKS, Math.max(1 - TRICKS, ratio)) * good ? (-ratio * good) / n : 0
            slope[y] = f * dx * ix; slope[y + 1] = f * dy * iy
            if (falcon) slope[y + 2] = f * (did[k * Z + 2] - dares) + (p.wild / n) * out[y + 2] * dares * (1 - dares)
            gx += f * (dx * dx - 1); gy += f * (dy * dy - 1)
            guess[q] = (worth[q] - G[k] - V[k]) / n
          }
          actor.learn(); critic.learn()
        }
        g[N - 2] = gx; g[N - 1] = gy
        let long = 0
        for (let i = 0; i < N; i++) long += g[i] * g[i]
        const cut = Math.min(1, 0.5 / (Math.sqrt(long) + 1e-6)), c1 = 1 - 0.9 ** ++turns, c2 = 1 - 0.999 ** turns
        for (let i = 0; i < N; i++) { const t = g[i] * cut; m[i] = 0.9 * m[i] + 0.1 * t; v[i] = 0.999 * v[i] + 0.001 * t * t; w[i] -= (pace * (m[i] / c1)) / (Math.sqrt(v[i] / c2) + 1e-8) }
      }
    }
  }
  // One round: fly with these numbers, learn from it, and give back better ones. done: how much of the time is over, from 0 to 1
  return (from: Float32Array, done = 0, meets?: number[]): Round => { if (meets) who = meets; w.set(from); const sum = fly(); learn(p.pace * (1 - 0.8 * done)); return { w: w.slice(), ...sum } }
}
export const average = (all: Float32Array[]) => { const out = new Float32Array(all[0].length); for (const w of all) for (let i = 0; i < out.length; i++) out[i] += w[i] / all.length; return out }
// Shares the games out: everybody gets at least one, and nobody more than a game too many
export function shareOut(shares: number[], games: number): number[] {
  const all = shares.reduce((a, s) => a + s, 0) || 1, want = shares.map((s) => (s / all) * games), n = want.map((v, k) => (shares[k] > 0 ? Math.max(1, Math.floor(v)) : 0))
  for (let left = games - n.reduce((a, v) => a + v, 0); left; left -= Math.sign(left)) { let best = -1; for (let k = 0; k < n.length; k++) if (shares[k] > 0 && (left > 0 || n[k] > 1) && (best < 0 || (want[k] - n[k]) * left > (want[best] - n[best]) * left)) best = k; if (best < 0) break; n[best] += Math.sign(left) }
  const who = n.flatMap((v, k) => new Array<number>(v).fill(k)).slice(0, games)
  for (let i = who.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0, x = who[i]; who[i] = who[j]; who[j] = x }
  return who
}
