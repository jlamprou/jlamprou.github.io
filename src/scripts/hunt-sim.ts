// The game's physics, what each bird sees, and the neural network that flies it.
// A copy of env.py in the training code: the network only works if both agree.
import { fast } from "./fast"

export const DT = 1 / 60, SUBSTEPS = 3
export const H = 1.5 // half the height of the sky, in the birds' units
const K = 6, SEE = 0.5, SEE_FALCON = 1
const BIRD_MIN = 0.28, BIRD_CRUISE = 0.4, BIRD_MAX = 0.78, TURN = 7, THRUST = 2
const FALCON_MAX = 1.12, FALCON_ACC = 5.5
const DASH_MAX = 1.9, DASH_ACC = 14, DASH_TIME = 0.28
export const DASH_WAIT = 1.8
const CATCH = 0.065, CROWD = 0.35, CROWD_RANGE = 0.13, WALL = 0.35, CELL = SEE / 2
const PREY = 8 // birds the falcon watches
const SECTORS = 8 // and directions in which it knows how many birds there are
const FALCON_OBS = 6 + 5 * PREY + SECTORS
const FALCON = [FALCON_OBS, 64, 64, 3]
const count = (sizes: number[]) => sizes.slice(1).reduce((sum, n, i) => sum + n * sizes[i] + n, 0)
export const FALCON_WEIGHTS = count(FALCON)

// The champion sees more: the 24 easiest birds, and near and far how many there are in 16 directions.
// Every bird is read by the same small network, and four heads choose which of them matter (hawk.py)
const MANY = 24, WAYS = 16, FACTS = 12, OWN = 8 + 2 * WAYS, WIDTH = 48, HEADS = 4, MIXED = OWN + WIDTH * (HEADS + 1)
const HAWK = [[FACTS, WIDTH], [WIDTH, WIDTH], [WIDTH, HEADS], [MIXED, 128], [128, 64], [64, 3]]
const HAWK_START = HAWK.map((_, l) => HAWK.slice(0, l).reduce((sum, [m, n]) => sum + m * n + n, 0))
export const HAWK_WEIGHTS = HAWK.reduce((sum, [m, n]) => sum + m * n + n, 0)

// Layers of a bird's network: what it knows about itself, about each neighbour, and how much each
// neighbour matters to it (attention)
const ME = 10, WIDE = 48, MATE = 5, EACH = 24, KEY = 16, LAST = 64
const LAYERS = [[ME, WIDE], [MATE, EACH], [WIDE, KEY], [EACH, KEY], [WIDE + EACH, LAST], [LAST, 2]]
const START = LAYERS.map((_, l) => LAYERS.slice(0, l).reduce((sum, [m, n]) => sum + m * n + n, 0))
export const WEIGHTS = LAYERS.reduce((sum, [m, n]) => sum + m * n + n, 0)
export const OBS = ME + 4 * K

const clamp = (v: number, low: number, high: number) => (v < low ? low : v > high ? high : v)

// tanh from a table with straight lines between its points: several times faster, and right to 0.00001
const STEPS = 128, TANH = Float64Array.from({ length: 8 * STEPS + 2 }, (_, i) => Math.tanh(i / STEPS))
function tanh(x: number) {
  const a = Math.abs(x) * STEPS
  if (a >= 8 * STEPS) return x > 0 ? 1 : -1
  const i = a | 0, y = TANH[i] + (TANH[i + 1] - TANH[i]) * (a - i)
  return x > 0 ? y : -y
}

// What the network reads and writes, in memory that the fast version (fast.ts) shares; room for eight at a time
const memory = fast?.memory.buffer ?? new ArrayBuffer(2048)
let used = 0
const place = (n: number) => { const made = new Float32Array(memory, used, n); used += Math.ceil(n / 8) * 32; return made }
const eyes = place(ME), me = place(WIDE), mate = place(MATE), each = place(EACH), query = place(KEY), key = place(KEY), mixed = place(WIDE + EACH), last = place(LAST), reply = place(2)
const values = new Float32Array(K * EACH), scores = new Float32Array(K)

// The fast version wants the weights in another order: for every eight neurons their biases, then their weights for each input
const EIGHTS = LAYERS.map(([, n]) => Math.ceil(n / 8)), FAST = LAYERS.map((_, l) => LAYERS.slice(0, l).reduce((sum, [m], k) => sum + EIGHTS[k] * (m + 1) * 32, 0))
const PACKED = LAYERS.reduce((sum, [m], k) => sum + EIGHTS[k] * (m + 1) * 32, 0), FIRST = used, ROOM = Math.floor((memory.byteLength - FIRST) / PACKED)
const packs = new Map<number, number>()
let source: ArrayBufferLike | undefined
function pack(w: Float32Array) {
  if (source !== w.buffer || packs.size >= ROOM) { source = w.buffer; packs.clear() }
  const known = packs.get(w.byteOffset)
  if (known !== undefined) return known
  const start = FIRST + packs.size * PACKED, to = new Float32Array(memory, start, PACKED / 4).fill(0)
  LAYERS.forEach(([m, n], l) => {
    for (let i = 0; i < n; i++) {
      const block = FAST[l] / 4 + (i >> 3) * (m + 1) * 8 + (i & 7)
      to[block] = w[START[l] + m * n + i]
      for (let j = 0; j < m; j++) to[block + (j + 1) * 8] = w[START[l] + i * m + j]
    }
  })
  packs.set(w.byteOffset, start)
  return start
}
let ordered = 0 // where the weights of the bird that thinks now begin
function layer(w: Float32Array, l: number, x: Float32Array, y: Float32Array, bend = true) {
  const [m, n] = LAYERS[l], at = START[l]
  if (fast) return fast.layer(ordered + FAST[l], x.byteOffset, y.byteOffset, m, n, bend ? 1 : 0)
  for (let i = 0; i < n; i++) {
    let a = w[at + m * n + i], b = 0, c = 0, d = 0, j = 0, row = at + i * m
    for (; j < m - 3; j += 4, row += 4) { a += w[row] * x[j]; b += w[row + 1] * x[j + 1]; c += w[row + 2] * x[j + 2]; d += w[row + 3] * x[j + 3] }
    for (; j < m; j++, row++) a += w[row] * x[j]
    const sum = a + b + c + d
    y[i] = bend ? tanh(sum) : sum
  }
}

export function fly(w: Float32Array, obs: Float32Array, out: Float32Array) {
  if (fast) ordered = pack(w)
  for (let j = 0; j < ME; j++) eyes[j] = obs[j]
  layer(w, 0, eyes, me)
  layer(w, 2, me, query, false)
  let total = 1 // a bird may also attend to nobody
  let seen = 0
  for (; seen < K; seen++) {
    const at = ME + seen * 4, d = Math.hypot(obs[at], obs[at + 1])
    if (d === 0) break
    for (let j = 0; j < 4; j++) mate[j] = obs[at + j]
    mate[4] = 1 - d / 2
    layer(w, 1, mate, each)
    values.set(each, seen * EACH)
    layer(w, 3, each, key, false)
    let score = 0
    for (let j = 0; j < KEY; j++) score += key[j] * query[j]
    total += scores[seen] = Math.exp(score / 4)
  }
  mixed.set(me)
  mixed.fill(0, WIDE)
  for (let k = 0; k < seen; k++) for (let j = 0; j < EACH; j++) mixed[WIDE + j] += (scores[k] / total) * values[k * EACH + j]
  layer(w, 4, mixed, last)
  layer(w, 5, last, reply, false)
  out[0] = clamp(reply[0], -1, 1)
  out[1] = clamp(reply[1], -1, 1)
  return total
}

// The falcon's network: fully connected, two hidden layers of 64
const layers = [0, 64, 64].map((n) => new Float32Array(n))
function run(sizes: number[], w: Float32Array, input: Float32Array, output: Float32Array) {
  let x = input, at = 0
  for (let l = 1; l < sizes.length; l++) {
    const m = sizes[l - 1], n = sizes[l], end = l === sizes.length - 1, y = end ? output : layers[l]
    for (let i = 0; i < n; i++) {
      let a = w[at + m * n + i], b = 0, c = 0, d = 0, j = 0, row = at + i * m
      for (; j < m - 3; j += 4, row += 4) { a += w[row] * x[j]; b += w[row + 1] * x[j + 1]; c += w[row + 2] * x[j + 2]; d += w[row + 3] * x[j + 3] }
      for (; j < m; j++, row++) a += w[row] * x[j]
      const sum = a + b + c + d
      y[i] = end ? sum : tanh(sum)
    }
    at += m * n + n
    x = y
  }
}

const hidden = HAWK.map(([, n]) => new Float32Array(n)), join = new Float32Array(MIXED), read = new Float32Array(MANY * WIDTH), marks = new Float32Array(MANY * HEADS)
function dense(w: Float32Array, l: number, x: Float32Array, bend = true) {
  const [m, n] = HAWK[l], at = HAWK_START[l], y = hidden[l]
  for (let i = 0; i < n; i++) {
    let sum = w[at + m * n + i]
    for (let j = 0, row = at + i * m; j < m; j++) sum += w[row + j] * x[j]
    y[i] = bend ? tanh(sum) : sum
  }
  return y
}
export function hawk(w: Float32Array, own: Float32Array, birds: Float32Array, n: number) {
  join.fill(0)
  join.set(own)
  join.fill(-1, OWN + HEADS * WIDTH)
  for (let k = 0; k < n; k++) {
    const e = dense(w, 1, dense(w, 0, birds.subarray(k * FACTS, (k + 1) * FACTS)))
    read.set(e, k * WIDTH)
    marks.set(dense(w, 2, e, false), k * HEADS)
    for (let j = 0, at = OWN + HEADS * WIDTH; j < WIDTH; j++) join[at + j] = Math.max(join[at + j], e[j])
  }
  for (let h = 0; h < HEADS; h++) {
    let high = -Infinity, total = 0
    for (let k = 0; k < n; k++) high = Math.max(high, marks[k * HEADS + h])
    for (let k = 0; k < n; k++) total += marks[k * HEADS + h] = Math.exp(marks[k * HEADS + h] - high)
    for (let k = 0; k < n; k++) for (let j = 0, share = marks[k * HEADS + h] / total; j < WIDTH; j++) join[OWN + h * WIDTH + j] += share * read[k * WIDTH + j]
  }
  return dense(w, 5, dense(w, 4, dense(w, 3, join)), false)
}

export type Thought = { say: number[]; without: number[][]; neurons: Float32Array; whom: number[]; cares: number[]; target: number; around: number[] }

export class Sky {
  pos: Float32Array
  vel: Float32Array
  act: Float32Array
  crowd: Float32Array
  falcon = { x: 0, y: 0, vx: 0, vy: 0, dash: 0, wait: 0 }
  obs = new Float32Array(OBS)
  tick = 0
  // One bird can be watched (brains.ts): whom it sees, and how much it attends to each
  watch = -1
  whom = new Int32Array(K).fill(-1)
  cares = new Float32Array(K)
  private near = new Float32Array(K)
  private who = new Int32Array(K)
  // Birds sorted into square cells, so that each one only looks at those nearby
  private cols = 0
  private rows = 0
  private start = new Int32Array(1)
  private order: Int32Array
  private cell: Int32Array

  constructor(public n: number, public W: number, public H: number) {
    this.pos = new Float32Array(n * 2)
    this.vel = new Float32Array(n * 2)
    this.act = new Float32Array(n * 2)
    this.crowd = new Float32Array(n)
    this.order = new Int32Array(n)
    this.cell = new Int32Array(n)
  }

  private sort() {
    const { pos, cell, order, W, H } = this
    this.cols = Math.floor((2 * W) / CELL) + 1
    this.rows = Math.floor((2 * H) / CELL) + 1
    const cells = this.cols * this.rows
    if (this.start.length !== cells + 1) this.start = new Int32Array(cells + 1)
    const start = this.start.fill(0)
    for (let i = 0; i < this.n; i++) start[(cell[i] = this.row(pos[i * 2 + 1]) * this.cols + this.col(pos[i * 2]))]++
    for (let c = 1; c <= cells; c++) start[c] += start[c - 1]
    for (let i = this.n - 1; i >= 0; i--) order[--start[cell[i]]] = i
  }
  private col(x: number) { return clamp(Math.floor((x + this.W) / CELL), 0, this.cols - 1) }
  private row(y: number) { return clamp(Math.floor((y + this.H) / CELL), 0, this.rows - 1) }

  see(i: number) {
    const { pos, vel, near, who, obs, falcon: f, W, H, order, start, cols } = this
    const x = pos[i * 2], y = pos[i * 2 + 1], vx = vel[i * 2], vy = vel[i * 2 + 1]
    near.fill(SEE * SEE)
    who.fill(-1)
    const left = this.col(x - SEE), right = this.col(x + SEE), top = this.row(y + SEE)
    for (let r = this.row(y - SEE); r <= top; r++) for (let o = start[r * cols + left], end = start[r * cols + right + 1]; o < end; o++) {
      const j = order[o]
      if (j === i) continue
      const dx = pos[j * 2] - x, dy = pos[j * 2 + 1] - y, d = dx * dx + dy * dy
      if (d >= near[K - 1]) continue
      let k = K - 1
      for (; k > 0 && near[k - 1] > d; k--) { near[k] = near[k - 1]; who[k] = who[k - 1] }
      near[k] = d
      who[k] = j
    }
    const speed = Math.max(1e-6, Math.hypot(vx, vy)), c = vx / speed, s = vy / speed
    const push = (d: number) => clamp(1 - d / WALL, 0, 1)
    let at = 0
    const turned = (a: number, b: number) => { obs[at++] = a * c + b * s; obs[at++] = -a * s + b * c }
    obs[at++] = (speed - BIRD_CRUISE) / 0.3
    turned(push(x + W) - push(W - x), push(y + H) - push(H - y))
    const fx = f.x - x, fy = f.y - y, fd = Math.max(1e-6, Math.hypot(fx, fy)), seen = Math.max(0, 1 - fd / SEE_FALCON), on = seen > 0 ? 1 : 0
    turned((fx / fd) * on, (fy / fd) * on)
    obs[at++] = seen
    obs[at++] = Math.exp(-fd / 0.15) * on
    turned((f.vx - vx) * on, (f.vy - vy) * on)
    obs[at++] = f.dash > 0 ? on : 0
    let crowd = 0
    for (let k = 0; k < K; k++) {
      const j = who[k]
      if (j < 0) { turned(0, 0); turned(0, 0); continue }
      if (near[k] < CROWD_RANGE * CROWD_RANGE) crowd++
      turned(((pos[j * 2] - x) / SEE) * 2, ((pos[j * 2 + 1] - y) / SEE) * 2)
      turned(vel[j * 2] - vx, vel[j * 2 + 1] - vy)
    }
    this.crowd[i] = crowd
  }

  // Each bird looks around and decides every third step, and holds its course in between.
  // A big flock takes turns, to spread the work.
  private decide(weights: Float32Array) {
    const two = new Float32Array(2)
    this.sort()
    for (let i = 0; i < this.n; i++) {
      if (this.n > 150 ? i % SUBSTEPS !== this.tick % SUBSTEPS : this.tick % SUBSTEPS) continue
      this.see(i)
      const total = fly(weights, this.obs, two)
      if (i === this.watch) for (let k = 0; k < K; k++) { this.whom[k] = this.who[k]; this.cares[k] = this.who[k] < 0 ? 0 : scores[k] / total }
      this.act[i * 2] = two[0]
      this.act[i * 2 + 1] = two[1]
    }
  }

  // The learned falcon: looks at the eight easiest birds, and at how many there are in each direction, then says where to fly and whether to dive.
  // It decides as often as the birds do. league.py in the training code has the same view.
  private view = new Float32Array(FALCON_OBS)
  private say = new Float32Array(3)
  private picked = new Int32Array(PREY)
  private ease = new Float32Array(PREY)
  private far = new Float32Array(SECTORS)
  private own = new Float32Array(OWN)
  facts = new Float32Array(MANY * FACTS)
  private best = new Float32Array(MANY)
  private prey = new Int32Array(MANY)
  private lookFar() {
    const { falcon: f, pos, vel, crowd, own, facts, best, prey: whom, W, H } = this
    own.fill(0)
    best.fill(1e9)
    let n = 0
    for (let i = 0; i < this.n; i++) {
      const dx = pos[i * 2] - f.x, dy = pos[i * 2 + 1] - f.y, away = Math.hypot(dx, dy), d = away + 0.03 * crowd[i]
      const way = (Math.floor((Math.atan2(dy, dx) / (2 * Math.PI)) * WAYS) + WAYS) % WAYS
      own[8 + way] += Math.exp(-away / 0.35)
      own[8 + WAYS + way] += Math.exp(-away / 1.2)
      if (d >= best[MANY - 1]) continue
      let k = MANY - 1
      for (; k > 0 && best[k - 1] > d; k--) { best[k] = best[k - 1]; whom[k] = whom[k - 1] }
      best[k] = d
      whom[k] = i
      n = Math.min(MANY, n + 1)
    }
    for (let k = 8; k < OWN; k++) own[k] = Math.log1p(own[k]) / 3
    const wall = (d: number) => Math.exp(-d / 0.4), wait = clamp(f.wait / DASH_WAIT, 0, 1)
    own.set([f.vx, f.vy, wall(f.x + W), wall(W - f.x), wall(f.y + H), wall(H - f.y), clamp(f.dash / DASH_TIME, 0, 1), wait])
    for (let k = 0; k < n; k++) {
      const i = whom[k], dx = pos[i * 2] - f.x, dy = pos[i * 2 + 1] - f.y, away = Math.hypot(dx, dy), pull = Math.exp(-away / 0.3) / Math.max(away, 1e-6), vx = vel[i * 2], vy = vel[i * 2 + 1]
      facts.set([clamp(dx, -2, 2), clamp(dy, -2, 2), dx * pull, dy * pull, Math.exp(-away / 0.1), vx * 2, vy * 2, vx - f.vx, vy - f.vy, crowd[i] / 6, wait, 1], k * FACTS)
    }
    return n
  }

  private lookNear() {
    const { falcon: f, pos, vel, crowd, view, picked, ease, far, W, H } = this
    ease.fill(1e9)
    picked.fill(-1)
    far.fill(0)
    for (let i = 0; i < this.n; i++) {
      const dx = pos[i * 2] - f.x, dy = pos[i * 2 + 1] - f.y, away = Math.hypot(dx, dy), d = away + 0.03 * crowd[i]
      far[(Math.floor((Math.atan2(dy, dx) / (2 * Math.PI)) * SECTORS) + SECTORS) % SECTORS] += Math.exp(-away)
      if (d >= ease[PREY - 1]) continue
      let k = PREY - 1
      for (; k > 0 && ease[k - 1] > d; k--) { ease[k] = ease[k - 1]; picked[k] = picked[k - 1] }
      ease[k] = d
      picked[k] = i
    }
    const wall = (d: number) => clamp(1 - d / WALL, 0, 1)
    view.fill(0)
    view.set([f.vx, f.vy, wall(f.x + W) - wall(W - f.x), wall(f.y + H) - wall(H - f.y), f.dash > 0 ? 1 : 0, clamp(f.wait / DASH_WAIT, 0, 1)])
    for (let k = 0; k < PREY; k++) {
      const i = picked[k]
      if (i < 0) break
      view.set([clamp(pos[i * 2] - f.x, -1.5, 1.5) * 2, clamp(pos[i * 2 + 1] - f.y, -1.5, 1.5) * 2, vel[i * 2] - f.vx, vel[i * 2 + 1] - f.vy, crowd[i] / K], 6 + k * 5)
    }
    for (let k = 0; k < SECTORS; k++) view[6 + 5 * PREY + k] = Math.log1p(far[k]) / 3
  }

  hunt(weights: Float32Array, aim: { x: number; y: number }) {
    const { falcon: f, view, say } = this
    if (weights.length === HAWK_WEIGHTS) {
      if (this.tick % SUBSTEPS === 0) {
        say.set(hawk(weights, this.own, this.facts, this.lookFar()))
        if (Math.random() < 1 / (1 + Math.exp(2 - say[2]))) this.dive()
      }
    } else if (this.tick % SUBSTEPS === 0) {
      this.lookNear()
      run(FALCON, weights, view, say)
      if (Math.random() < 1 / (1 + Math.exp(2 - say[2]))) this.dive()
    }
    aim.x = f.x + clamp(say[0], -1, 1) * 0.3
    aim.y = f.y + clamp(say[1], -1, 1) * 0.3
  }

  // Why does an animal decide what it does? Its network is asked again with one thing hidden at a time: how much
  // the answer changes is how much that thing matters. Hidden means what the network sees when it is not there.
  // A bird's answer is [turn, speed up, 0], a falcon's [x, y, chance to dive in the next half second].
  birdThought(i: number, w: Float32Array): Thought {
    this.see(i)
    const { obs } = this, all = obs.slice(), out = new Float32Array(2)
    const ask = (from: number, to: number) => { obs.set(all); obs.fill(0, from, to); fly(w, obs, out); return [out[0], out[1], 0] }
    const say = ask(0, 0), neurons = last.slice()
    // The falcon, the neighbours, the edges of the sky, and its own speed
    return { say, without: [ask(3, ME), ask(ME, OBS), ask(1, 3), ask(0, 1)], neurons, whom: [], cares: [], target: -1, around: [] }
  }
  falconThought(w: Float32Array): Thought {
    const dive = (v: number) => (this.falcon.wait > 0 ? 0 : 1 - (1 - 1 / (1 + Math.exp(2 - v))) ** 10), answer = (v: Float32Array) => [clamp(v[0], -1, 1), clamp(v[1], -1, 1), dive(v[2])]
    const change = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.abs(a[2] - b[2]) * 0.5
    if (w.length === HAWK_WEIGHTS) {
      const n = this.lookFar(), whom = [...this.prey.subarray(0, n)], own = this.own.slice(), facts = this.facts.slice(0, n * FACTS)
      const say = answer(hawk(w, own, facts, n)), neurons = hidden[4].slice()
      const cares = whom.map((_, k) => { let sum = 0; for (let h = 0; h < HEADS; h++) sum += marks[k * HEADS + h]; return sum })
      const total = cares.reduce((a, b) => a + b, 0) || 1
      for (const k of cares.keys()) cares[k] /= total
      const only = (keep: (k: number) => boolean) => {
        const some = new Float32Array(facts.length)
        let m = 0
        for (let k = 0; k < n; k++) if (keep(k)) some.set(facts.subarray(k * FACTS, (k + 1) * FACTS), m++ * FACTS)
        return answer(hawk(w, own, some, m))
      }
      // Its target is the bird that changes its mind the most; the five it attends to most are tried
      let target = 0, most = -1
      for (const k of [...cares.keys()].sort((a, b) => cares[b] - cares[a]).slice(0, 5)) { const d = change(say, only((j) => j !== k)); if (d > most) { most = d; target = k } }
      const blind = (from: number, to: number) => answer(hawk(w, own.slice().fill(0, from, to), facts, n))
      return { say, without: [only((k) => k !== target), only((k) => k === target), blind(8, OWN), blind(2, 6)], neurons, whom, cares, target: whom[target] ?? -1, around: [...own.subarray(8 + WAYS, OWN)] }
    }
    this.lookNear()
    const all = this.view.slice(), out = new Float32Array(3), n = this.picked.indexOf(-1) < 0 ? PREY : this.picked.indexOf(-1), whom = [...this.picked.subarray(0, n)]
    const ask = (...hide: [number, number][]) => { const v = all.slice(); for (const [a, b] of hide) v.fill(0, a, b); run(FALCON, w, v, out); return answer(out) }
    const say = ask(), neurons = layers[2].slice(), slot = (k: number): [number, number] => [6 + k * 5, 11 + k * 5]
    // This smaller network has no attention, so every bird is hidden once
    const cares = whom.map((_, k) => change(say, ask(slot(k)))), total = cares.reduce((a, b) => a + b, 0) || 1, target = cares.indexOf(Math.max(...cares))
    return { say, without: [ask(slot(Math.max(0, target))), ask(...whom.map((_, k) => slot(k)).filter((_, k) => k !== target)), ask([6 + 5 * PREY, FALCON_OBS]), ask([2, 4])], neurons, whom, cares: cares.map((v) => v / total), target: whom[target] ?? -1, around: [...all.subarray(6 + 5 * PREY)] }
  }

  dive() {
    const f = this.falcon
    if (f.wait > 0) return false
    f.dash = DASH_TIME
    f.wait = DASH_WAIT
    return true
  }

  // One 60th of a second. Returns the birds caught in it.
  step(weights: Float32Array, aimX: number, aimY: number) {
    this.decide(weights)
    this.tick++
    const { falcon: f, pos, vel, act, W, H } = this, caught: number[] = []
    const top = f.dash > 0 ? DASH_MAX : FALCON_MAX, acc = f.dash > 0 ? DASH_ACC : FALCON_ACC
    let wx = (aimX - f.x) * 7, wy = (aimY - f.y) * 7
    const wish = Math.min(1, top / Math.max(1e-6, Math.hypot(wx, wy)))
    wx = wx * wish - f.vx; wy = wy * wish - f.vy
    const gain = Math.min(1, (acc * DT) / Math.max(1e-6, Math.hypot(wx, wy)))
    f.vx += wx * gain; f.vy += wy * gain
    f.x = clamp(f.x + f.vx * DT, -W, W)
    f.y = clamp(f.y + f.vy * DT, -H, H)
    f.dash -= DT; f.wait -= DT

    for (let i = 0; i < this.n; i++) {
      const a = i * 2, b = a + 1
      let sp = Math.max(1e-6, Math.hypot(vel[a], vel[b]))
      const dx = vel[a] / sp, dy = vel[b] / sp
      let vx = vel[a] + (dx * act[b] * THRUST - dy * act[a] * TURN * sp) * DT
      let vy = vel[b] + (dy * act[b] * THRUST + dx * act[a] * TURN * sp) * DT
      sp = Math.max(1e-6, Math.hypot(vx, vy))
      const keep = clamp(sp, BIRD_MIN, BIRD_MAX) / sp
      vx *= keep; vy *= keep
      let x = pos[a] + vx * DT, y = pos[b] + vy * DT
      if (Math.abs(x) > W) { vx = -Math.sign(x) * Math.abs(vx) * 0.6; x = Math.sign(x) * W }
      if (Math.abs(y) > H) { vy = -Math.sign(y) * Math.abs(vy) * 0.6; y = Math.sign(y) * H }
      vel[a] = vx; vel[b] = vy; pos[a] = x; pos[b] = y
      // A bird in a tight group is harder to catch
      if (Math.hypot(x - f.x, y - f.y) < CATCH / (1 + CROWD * this.crowd[i])) caught.push(i)
    }
    return caught
  }
}
