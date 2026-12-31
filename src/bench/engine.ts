// Flock, the benchmark: a sky with birds (prey) and one falcon (predator). The same file runs in the browser
// and in the judge, so anyone can replay a score. Everything random comes from the seed.
export const VERSION = "0.2"
export const DT = 1 / 60, SUBSTEPS = 3 // physics runs 60 times a second, both sides decide 20 times a second
export const NEAR = 6, PREY_OBS = 10 + 4 * NEAR, WATCHED = 24, WAYS = 16, FACTS = 12, OWN = 8 + 2 * WAYS, PREDATOR_OBS = OWN + WATCHED * FACTS

export type Rules = typeof OFFICIAL
// The world of the leaderboard, and the default everywhere
export const OFFICIAL = {
  birds: 240, // how many
  width: 2.4, height: 1.5, // half the size of the sky
  sight: 0.5, alarm: 1, // how far a bird sees other birds, and the falcon
  preySpeed: 0.78, agility: 7, // top speed, and turning in radians a second
  predatorSpeed: 1.12, diveSpeed: 1.9, diveWait: 1.8, // seconds between dives
  reach: 0.065, shelter: 0.35, // catching distance, and how much each close neighbour shrinks it
}
// Every leaderboard score comes from Official, which never changes within a version. The others show who only learned one world by heart
export const WORLDS: Record<string, { about: string; rules: Rules }> = {
  Official: { about: "The leaderboard's world", rules: OFFICIAL },
  Fog: { about: "Birds see half as far", rules: { ...OFFICIAL, sight: 0.25, alarm: 0.5 } },
  "No shelter": { about: "A group gives no protection", rules: { ...OFFICIAL, shelter: 0 } },
}

const PACE = 0.4, SLOWEST = 0.28, THRUST = 2, WALL = 0.35, CLOSE = 0.13, PULL = 5.5, DIVE_PULL = 14, DIVE_TIME = 0.28
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export class Arena {
  n: number
  pos: Float64Array
  vel: Float64Array
  near: Int32Array // the six nearest birds of each bird, -1 where there is none in sight
  crowd: Float32Array // how many of them are close enough to give shelter
  born: Float64Array // when each bird last came into the sky
  falcon = { x: 0, y: 0, vx: 0, vy: 0, dive: 0, wait: 0 }
  preyObs: Float32Array
  predatorObs = new Float32Array(PREDATOR_OBS)
  watched = new Int32Array(WATCHED).fill(-1)
  time = 0
  catches = 0
  dives = 0
  hits = 0 // dives that caught something
  private struck = false
  private place: () => number
  private luck: () => number

  constructor(public rules: Rules, readonly seed = 1) {
    const n = (this.n = Math.round(rules.birds))
    this.place = random(seed * 2 + 1)
    this.luck = random(seed * 2 + 2)
    this.pos = new Float64Array(n * 2)
    this.vel = new Float64Array(n * 2)
    this.near = new Int32Array(n * NEAR)
    this.crowd = new Float32Array(n)
    this.born = new Float64Array(n)
    this.preyObs = new Float32Array(n * PREY_OBS)
    // Birds start in loose groups of twenty
    let x = 0, y = 0, a = 0
    for (let i = 0; i < n; i++) {
      if (i % 20 === 0) { x = (this.place() * 1.8 - 0.9) * rules.width; y = (this.place() * 1.8 - 0.9) * rules.height; a = this.place() * 2 * Math.PI }
      this.put(i, x, y, a + this.place() * 0.8 - 0.4)
    }
    this.falcon.x = (this.place() * 2 - 1) * rules.width
    this.falcon.y = (this.place() * 2 - 1) * rules.height
    this.look()
  }

  // Another world in the middle of a game, for training. The number of birds stays
  change(rules: Partial<Rules>) {
    this.rules = { ...this.rules, ...rules, birds: this.n }
    this.look()
  }

  // Everybody somewhere else, for a world whose physics is played outside. birds: x, y and speed for each. falcon: the same, then dive and wait
  move(birds: Float32Array, [x, y, vx, vy, dive, wait]: Float32Array) {
    for (let i = 0; i < this.n; i++) for (let k = 0; k < 2; k++) { this.pos[i * 2 + k] = birds[i * 4 + k]; this.vel[i * 2 + k] = birds[i * 4 + 2 + k] }
    this.falcon = { x, y, vx, vy, dive, wait }
    this.look()
  }

  private put(i: number, x: number, y: number, a: number) {
    const { width: W, height: H } = this.rules, loose = () => (this.place() + this.place() - 1) * 0.5
    this.pos[i * 2] = clamp(x + loose(), -W, W)
    this.pos[i * 2 + 1] = clamp(y + loose(), -H, H)
    this.vel[i * 2] = Math.cos(a) * PACE
    this.vel[i * 2 + 1] = Math.sin(a) * PACE
    this.born[i] = this.time
  }

  // What everybody sees. A bird sees the world turned so that it always flies towards +x
  private look() {
    const { rules: r, n, pos, vel, near, crowd, preyObs: o, falcon: f } = this, { width: W, height: H, sight } = r
    // Birds sorted into square cells, so that each one only looks at those nearby
    const cell = Math.max(0.1, sight / 2), cols = Math.floor((2 * W) / cell) + 1, rows = Math.floor((2 * H) / cell) + 1
    const col = (x: number) => clamp(Math.floor((x + W) / cell), 0, cols - 1), row = (y: number) => clamp(Math.floor((y + H) / cell), 0, rows - 1)
    const start = new Int32Array(cols * rows + 1), order = new Int32Array(n), home = new Int32Array(n), far = new Float64Array(NEAR)
    for (let i = 0; i < n; i++) start[(home[i] = row(pos[i * 2 + 1]) * cols + col(pos[i * 2]))]++
    for (let c = 1; c < start.length; c++) start[c] += start[c - 1]
    for (let i = n - 1; i >= 0; i--) order[--start[home[i]]] = i
    for (let i = 0; i < n; i++) {
      const x = pos[i * 2], y = pos[i * 2 + 1], vx = vel[i * 2], vy = vel[i * 2 + 1], who = i * NEAR
      far.fill(sight * sight)
      near.fill(-1, who, who + NEAR)
      const left = col(x - sight), right = col(x + sight), top = row(y + sight)
      for (let c = row(y - sight); c <= top; c++) for (let q = start[c * cols + left], end = start[c * cols + right + 1]; q < end; q++) {
        const j = order[q]
        if (j === i) continue
        const d = (pos[j * 2] - x) ** 2 + (pos[j * 2 + 1] - y) ** 2
        if (d >= far[NEAR - 1]) continue
        let k = NEAR - 1
        for (; k > 0 && far[k - 1] > d; k--) { far[k] = far[k - 1]; near[who + k] = near[who + k - 1] }
        far[k] = d
        near[who + k] = j
      }
      const speed = Math.max(1e-6, Math.hypot(vx, vy)), c = vx / speed, s = vy / speed, push = (d: number) => clamp(1 - d / WALL, 0, 1)
      let at = i * PREY_OBS
      const turned = (a: number, b: number) => { o[at++] = a * c + b * s; o[at++] = -a * s + b * c }
      o[at++] = (speed - PACE) / 0.3
      turned(push(x + W) - push(W - x), push(y + H) - push(H - y))
      const fx = f.x - x, fy = f.y - y, d = Math.max(1e-6, Math.hypot(fx, fy)), seen = Math.max(0, 1 - d / r.alarm), on = seen > 0 ? 1 : 0
      turned((fx / d) * on, (fy / d) * on)
      o[at++] = seen
      o[at++] = Math.exp(-d / 0.15) * on
      turned((f.vx - vx) * on, (f.vy - vy) * on)
      o[at++] = f.dive > 0 ? on : 0
      let close = 0
      for (let k = 0; k < NEAR; k++) {
        const j = near[who + k]
        if (j < 0) { turned(0, 0); turned(0, 0); continue }
        if (far[k] < CLOSE * CLOSE) close++
        turned(((pos[j * 2] - x) / sight) * 2, ((pos[j * 2 + 1] - y) / sight) * 2)
        turned(vel[j * 2] - vx, vel[j * 2 + 1] - vy)
      }
      crowd[i] = close
    }
    this.watch()
  }

  // The falcon sees the 24 easiest birds, and how many there are near and far in 16 directions
  private watch() {
    const { rules: r, n, pos, vel, crowd, falcon: f, predatorObs: o, watched } = this, { width: W, height: H } = r, best = new Float64Array(WATCHED).fill(1e9)
    o.fill(0)
    watched.fill(-1)
    for (let i = 0; i < n; i++) {
      const dx = pos[i * 2] - f.x, dy = pos[i * 2 + 1] - f.y, away = Math.hypot(dx, dy), d = away + 0.03 * crowd[i]
      const way = (Math.floor((Math.atan2(dy, dx) / (2 * Math.PI)) * WAYS) + WAYS) % WAYS
      o[8 + way] += Math.exp(-away / 0.35)
      o[8 + WAYS + way] += Math.exp(-away / 1.2)
      if (d >= best[WATCHED - 1]) continue
      let k = WATCHED - 1
      for (; k > 0 && best[k - 1] > d; k--) { best[k] = best[k - 1]; watched[k] = watched[k - 1] }
      best[k] = d
      watched[k] = i
    }
    for (let k = 8; k < OWN; k++) o[k] = Math.log1p(o[k]) / 3
    const wall = (d: number) => Math.exp(-d / 0.4), wait = clamp(f.wait / r.diveWait, 0, 1)
    o.set([f.vx, f.vy, wall(f.x + W), wall(W - f.x), wall(f.y + H), wall(H - f.y), clamp(f.dive / DIVE_TIME, 0, 1), wait])
    for (let k = 0; k < WATCHED && watched[k] >= 0; k++) {
      const i = watched[k], dx = pos[i * 2] - f.x, dy = pos[i * 2 + 1] - f.y, away = Math.hypot(dx, dy), pull = Math.exp(-away / 0.3) / Math.max(away, 1e-6), vx = vel[i * 2], vy = vel[i * 2 + 1]
      o.set([clamp(dx, -2, 2), clamp(dy, -2, 2), dx * pull, dy * pull, Math.exp(-away / 0.1), vx * 2, vy * 2, vx - f.vx, vy - f.vy, crowd[i] / NEAR, wait, 1], OWN + k * FACTS)
    }
  }

  // One decision of everybody, a twentieth of a second. prey: [turn, thrust] for each bird, from -1 to 1 (left is
  // positive). predator: [x, y, how likely it dives, before the sigmoid]. Returns the birds that were caught.
  step(prey: ArrayLike<number>, predator: ArrayLike<number>) {
    const { rules: r, n, pos, vel, crowd, falcon: f } = this, { width: W, height: H } = r, caught: number[] = [], gone = new Uint8Array(n)
    const px = clamp(predator[0] || 0, -1, 1), py = clamp(predator[1] || 0, -1, 1), dares = this.luck() < 1 / (1 + Math.exp(-(predator[2] || 0)))
    if (dares && f.wait <= 0) { f.dive = DIVE_TIME; f.wait = r.diveWait; this.dives++; this.struck = false }
    for (let t = 0; t < SUBSTEPS; t++) {
      const diving = f.dive > 0, top = diving ? r.diveSpeed : r.predatorSpeed, acc = diving ? DIVE_PULL : PULL
      let wx = px * 2.1, wy = py * 2.1
      const wish = Math.min(1, top / Math.max(1e-6, Math.hypot(wx, wy)))
      wx = wx * wish - f.vx
      wy = wy * wish - f.vy
      const gain = Math.min(1, (acc * DT) / Math.max(1e-6, Math.hypot(wx, wy)))
      f.vx += wx * gain
      f.vy += wy * gain
      f.x = clamp(f.x + f.vx * DT, -W, W)
      f.y = clamp(f.y + f.vy * DT, -H, H)
      f.dive -= DT
      f.wait -= DT
      for (let i = 0; i < n; i++) {
        const a = i * 2, b = a + 1, turn = clamp(prey[a] || 0, -1, 1), thrust = clamp(prey[b] || 0, -1, 1)
        let speed = Math.max(1e-6, Math.hypot(vel[a], vel[b]))
        const dx = vel[a] / speed, dy = vel[b] / speed
        let vx = vel[a] + (dx * thrust * THRUST - dy * turn * r.agility * speed) * DT, vy = vel[b] + (dy * thrust * THRUST + dx * turn * r.agility * speed) * DT
        speed = Math.max(1e-6, Math.hypot(vx, vy))
        const keep = clamp(speed, Math.min(SLOWEST, r.preySpeed), r.preySpeed) / speed
        vx *= keep
        vy *= keep
        let x = pos[a] + vx * DT, y = pos[b] + vy * DT
        if (Math.abs(x) > W) { vx = -Math.sign(x) * Math.abs(vx) * 0.6; x = Math.sign(x) * W }
        if (Math.abs(y) > H) { vy = -Math.sign(y) * Math.abs(vy) * 0.6; y = Math.sign(y) * H }
        vel[a] = vx
        vel[b] = vy
        pos[a] = x
        pos[b] = y
        if (!gone[i] && Math.hypot(x - f.x, y - f.y) < r.reach / (1 + r.shelter * crowd[i])) { gone[i] = 1; caught.push(i) }
      }
      this.time += DT
    }
    if (caught.length && !this.struck && f.wait > r.diveWait - DIVE_TIME - 0.15) { this.struck = true; this.hits++ }
    this.catches += caught.length
    this.lost = caught.map((i) => ({ x: pos[i * 2], y: pos[i * 2 + 1], age: this.time - this.born[i] }))
    // New birds arrive from the side that is further from the falcon
    for (const i of caught) { const side = f.x > 0 ? -1 : 1; this.put(i, side * W * 0.98, (this.place() * 1.6 - 0.8) * H, side > 0 ? Math.PI : 0) }
    this.look()
    return caught
  }
  lost: { x: number; y: number; age: number }[] = [] // where the last ones were caught, and how long they had lived
}

// What the flock looks like as a whole
export function shape(a: Arena) {
  const { n, pos, vel, near, crowd } = a, group = new Int32Array(n).map((_, i) => i)
  const root = (i: number) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i }
  let alike = 0, pairs = 0, gap = 0, tight = 0, sx = 0, sy = 0
  for (let i = 0; i < n; i++) {
    const vx = vel[i * 2], vy = vel[i * 2 + 1], v = Math.hypot(vx, vy) || 1
    sx += vx / v
    sy += vy / v
    if (crowd[i] >= 3) tight++
    for (let k = 0; k < NEAR; k++) {
      const j = near[i * NEAR + k]
      if (j < 0) break
      const d = Math.hypot(pos[j * 2] - pos[i * 2], pos[j * 2 + 1] - pos[i * 2 + 1])
      if (k === 0) gap += d
      alike += (vx * vel[j * 2] + vy * vel[j * 2 + 1]) / v / (Math.hypot(vel[j * 2], vel[j * 2 + 1]) || 1)
      pairs++
      if (d < 0.2) group[root(i)] = root(j)
    }
  }
  const sizes = new Map<number, number>()
  for (let i = 0; i < n; i++) sizes.set(root(i), (sizes.get(root(i)) ?? 0) + 1)
  return { alignment: pairs ? alike / pairs : 0, order: Math.hypot(sx, sy) / n, tight: tight / n, gap: gap / n, groups: [...sizes.values()].sort((x, y) => y - x) }
}
