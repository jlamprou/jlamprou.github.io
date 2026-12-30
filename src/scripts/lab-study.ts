import { Arena, OFFICIAL, FACTS, OWN, PREDATOR_OBS, PREY_OBS, WATCHED } from "../bench/engine"
import type { Model } from "../bench/onnx"
import { RULES, network, type Pilot, type Side } from "../bench/play"

// What a model has learned, measured by asking it questions: the same real moments, with one thing changed at a time.
// Runs in a worker, so nothing here may touch the page
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), mean = (v: ArrayLike<number>) => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]; return v.length ? s / v.length : 0 }
export const PARTS: Record<Side, { name: string; hue: "red" | "blue" | "soft"; at: [number, number][] }[]> = {
  prey: [{ name: "The falcon", hue: "red", at: [[3, 10]] }, { name: "Neighbours", hue: "blue", at: [[10, 34]] }, { name: "Edges", hue: "soft", at: [[1, 3]] }, { name: "Own speed", hue: "soft", at: [[0, 1]] }],
  predator: [{ name: "Easiest birds", hue: "blue", at: [[OWN, PREDATOR_OBS]] }, { name: "Crowds", hue: "soft", at: [[8, OWN]] }, { name: "Edges", hue: "soft", at: [[2, 6]] }, { name: "Itself", hue: "soft", at: [[0, 2], [6, 8]] }],
}
// Falcons may answer for one row only, as in a match; here we ask about many. So those get their rows one by one
// One row passes through untouched: in a match, even the rounding must be the same as the judge's
const single = (act: Pilot["act"]): Pilot => ({ act: (obs, rows) => { if (rows === 1) return act(obs, 1); const out = new Float32Array(rows * 3); for (let k = 0; k < rows; k++) out.set(Array.from(act(obs.subarray(k * PREDATOR_OBS, (k + 1) * PREDATOR_OBS), 1)), k * 3); return out } })
export const rule = (side: Side, id: string): Pilot => { const { act } = RULES[side][id].pilot; return side === "prey" ? { act } : single(act) }
export function flier(model: Model, side: Side): Pilot {
  const pilot = network(model, side)
  if (side === "predator") try { pilot.act(new Float32Array(2 * PREDATOR_OBS), 2) } catch { return single(pilot.act) }
  return pilot
}
export const answer = (side: Side, a: ArrayLike<number>, i: number) => (side === "prey" ? [clamp(a[i * 2], -1, 1), clamp(a[i * 2 + 1], -1, 1), 0] : [clamp(a[i * 3], -1, 1), clamp(a[i * 3 + 1], -1, 1), 1 / (1 + Math.exp(-a[i * 3 + 2]))])
// The falcon as a bird sees it, at (x, y) from it and coming straight at it
export function falconAt(all: Float32Array, at: number, x: number, y: number, own: number, alarm = OFFICIAL.alarm, speed = OFFICIAL.predatorSpeed) {
  const d = Math.max(0.02, Math.hypot(x, y)), seen = Math.max(0, 1 - d / alarm), on = seen > 0 ? 1 : 0
  all.set([(x / d) * on, (y / d) * on, seen, Math.exp(-d / 0.15) * on, ((-x / d) * speed - own) * on, (-y / d) * speed * on, 0], at + 3)
}
export type Profile = { matters: number[]; far?: [number, number][]; attack: Attack; pull?: [number, number][]; copy?: [number, number][]; dive?: [number, number][]; lead?: [number, number][]; rank?: [number, number][] }
// The same attack for every model: twelve birds flying right, and a falcon from behind, from the side or from the front
export type Flight = { birds: [number, number][][]; falcon: [number, number][]; lost: [number, number, number][] }
type Attack = { flights: Flight[]; caught: number }
export const FROM = [Math.PI, Math.PI / 2, 0], TWELVE = 12, LONG = 40
function fly(prey: Pilot, predator: Pilot, way: number, seed: number): Flight {
  const a = new Arena({ ...OFFICIAL, birds: TWELVE }, seed), f: Flight = { birds: Array.from({ length: TWELVE }, () => []), falcon: [], lost: [] }, gone = new Set<number>(), shake = (k: number) => Math.sin(seed * 91.7 + k * 12.9) * 0.025
  for (let i = 0; i < TWELVE; i++) { a.pos.set([((i % 4) - 1.5) * 0.09 + shake(i), (Math.floor(i / 4) - 1) * 0.09 + shake(i + 50)], i * 2); a.vel.set([0.5, shake(i + 99)], i * 2) }
  Object.assign(a.falcon, { x: Math.cos(way) * 0.8, y: Math.sin(way) * 0.8, vx: -Math.cos(way) * 1.1, vy: -Math.sin(way) * 1.1, dive: 0, wait: 0 })
  ;(a as unknown as { look(): void }).look()
  for (let k = 0; k <= LONG; k++) {
    f.falcon.push([a.falcon.x, a.falcon.y])
    f.birds.forEach((p, i) => { if (!gone.has(i)) p.push([a.pos[i * 2], a.pos[i * 2 + 1]]) })
    const caught = a.step(prey.act(a.preyObs, a.n), predator.act(a.predatorObs, 1))
    caught.forEach((i, q) => { if (gone.has(i)) return; gone.add(i); f.lost.push([a.lost[q].x, a.lost[q].y, k + 1]); f.birds[i].push([a.lost[q].x, a.lost[q].y]) })
  }
  return f
}
const ROOM = 0.5 // how far a bird sees others in the official world

// Moments from a real match, one bird or falcon per row, so that every model is asked about the same ones.
// They are always the same, so they are kept in files (public/bench/moments-*.bin, written by scripts/bench-sync.sh)
export function collect(prey: Pilot, predator: Pilot): Record<Side, Float32Array> {
  const a = new Arena(OFFICIAL, 7), birds: Float32Array[] = [], falcons: Float32Array[] = []
  for (let k = 0; k < 600; k++) {
    a.step(prey.act(a.preyObs, a.n), predator.act(a.predatorObs, 1))
    if (k % 2) falcons.push(a.predatorObs.slice())
    if (k % 60 === 59) for (let i = 0; i < 12; i++) { const q = (i * 19 + k) % a.n; birds.push(a.preyObs.slice(q * PREY_OBS, (q + 1) * PREY_OBS)) }
  }
  const join = (v: Float32Array[], w: number) => { const out = new Float32Array(v.length * w); v.forEach((x, i) => out.set(x, i * w)); return out }
  return { prey: join(birds, PREY_OBS), predator: join(falcons, PREDATOR_OBS) }
}

export function studies(flock: Pilot) {
  const done = new WeakMap<Pilot, Profile>()
  const ask = (pilot: Pilot, side: Side, all: Float32Array) => { const w = side === "prey" ? PREY_OBS : PREDATOR_OBS, n = all.length / w, out: number[][] = []; for (let i = 0; i < n; i += 2000) { const m = Math.min(2000, n - i), a = pilot.act(all.subarray(i * w, (i + m) * w), m); for (let k = 0; k < m; k++) out.push(answer(side, a, k)) } return out }
  const apart = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const averages = (pairs: [number, number][], edges: number[]): [number, number][] => edges.slice(1).flatMap((to, k) => { const v = pairs.filter(([x]) => x >= edges[k] && x < to); return v.length > 4 ? [[(edges[k] + to) / 2, mean(v.map((p) => p[1]))] as [number, number]] : [] })

  return async function study(side: Side, pilot: Pilot, obs: Float32Array): Promise<Profile> {
    if (done.has(pilot)) return done.get(pilot)!
    const w = side === "prey" ? PREY_OBS : PREDATOR_OBS, n = obs.length / w, plain = ask(pilot, side, obs)
    const breathe = () => new Promise((r) => setTimeout(r))
    const foe = RULES.predator.Ambusher.pilot, go = (way: number, seed: number) => (side === "prey" ? fly(pilot, foe, way, seed) : fly(flock, pilot, way, seed))
    // Three to look at, and thirty for the number
    const attack: Attack = { flights: FROM.map((w) => go(w, 1)), caught: mean(FROM.flatMap((w) => Array.from({ length: 10 }, (_, s) => go(w, s + 1).lost.length))) }
    await breathe()
    const out: Profile = { attack, matters: PARTS[side].map((p) => { const all = obs.slice(); for (let i = 0; i < n; i++) for (const [a, b] of p.at) all.fill(0, i * w + a, i * w + b); const got = ask(pilot, side, all); return mean(got.map((g, i) => apart(g, plain[i]))) }) }
    await breathe()
    if (side === "prey") {
      const speed = (i: number) => obs[i * w] * 0.3 + 0.4, few = Math.min(n, 60), none = obs.slice(0, few * w)
      for (let i = 0; i < few; i++) none.fill(0, i * w + 3, i * w + 10)
      const calm = ask(pilot, side, none)
      // How strongly it reacts when the falcon comes from this far away, over eight directions
      out.far = []
      for (let k = 1; k <= 22; k++) { const d = k * 0.05, all = new Float32Array(few * 8 * w); for (let i = 0; i < few; i++) for (let t = 0; t < 8; t++) { const at = (i * 8 + t) * w; all.set(none.subarray(i * w, (i + 1) * w), at); falconAt(all, at, Math.cos((t * Math.PI) / 4) * d, Math.sin((t * Math.PI) / 4) * d, speed(i)) } const got = ask(pilot, side, all); out.far.push([d, mean(got.map((g, q) => apart(g, calm[q >> 3])))]) }
      await breathe()
      // One neighbour beside it and nothing else: does it turn towards it, and does it copy the way it flies?
      const pair = (x: number, y: number, vx: number, vy: number, all: Float32Array, at: number) => all.set([(x / ROOM) * 2, (y / ROOM) * 2, vx, vy], at * w + 10)
      out.pull = []
      for (let k = 1; k <= 24; k++) { const d = k * 0.02, q = new Float32Array(8 * w); for (let t = 0; t < 8; t++) { const a = (0.2 + 0.2 * (t >> 1)) * Math.PI * (t % 2 ? -1 : 1); pair(Math.cos(a) * d, Math.sin(a) * d, 0, 0, q, t) } const v = ask(pilot, side, q); out.pull.push([d, mean(v.map((g, t) => g[0] * (t % 2 ? -1 : 1)))]) }
      out.copy = []
      for (let k = 0; k <= 18; k++) { const a = (k / 18) * Math.PI, q = new Float32Array(8 * w); for (let t = 0; t < 8; t++) { const side = t % 2 ? -1 : 1, where = (t >> 1) * Math.PI * 0.5 + 0.8; pair(Math.cos(where) * 0.15, Math.sin(where) * 0.15, (Math.cos(a) - 1) * 0.4, Math.sin(a) * side * 0.4, q, t) } const v = ask(pilot, side, q); out.copy.push([(a * 180) / Math.PI, mean(v.map((g, t) => g[0] * (t % 2 ? -1 : 1)))]) }
    } else {
      // Ready to dive at every real moment: how sure is it, given how far the easiest bird is and how many are around it?
      const all = obs.slice(), ready: [number, number][] = []
      for (let i = 0; i < n; i++) { all[i * w + 6] = 0; all[i * w + 7] = 0; for (let j = 0; j < WATCHED; j++) all[i * w + OWN + j * FACTS + 10] = 0 }
      ask(pilot, side, all).forEach((g, i) => ready.push([Math.hypot(all[i * w + OWN], all[i * w + OWN + 1]), g[2]]))
      out.dive = averages(ready, [0, 0.06, 0.1, 0.14, 0.18, 0.22, 0.27, 0.33, 0.4, 0.5, 0.65, 0.85])
      await breathe()
      // Which of its 24 birds it listens to: each hidden in turn
      out.rank = []
      const few = Math.min(n, 120), base = plain.slice(0, few)
      for (let j = 0; j < WATCHED; j++) { const q = obs.slice(0, few * w); for (let i = 0; i < few; i++) q.fill(0, i * w + OWN + j * FACTS, i * w + OWN + (j + 1) * FACTS); out.rank.push([j + 1, mean(ask(pilot, side, q).map((g, i) => apart(g, base[i])))]) }
      const total = out.rank.reduce((a, r) => a + r[1], 0) || 1
      out.rank = out.rank.map(([x, v]) => [x, v / total])
      await breathe()
      // One lone bird flying across: by how much does it aim ahead of it?
      out.lead = []
      const a = new Arena({ ...OFFICIAL, birds: 1 }, 1), look = a as unknown as { look(): void }
      for (let k = 1; k <= 20; k++) {
        const d = k * 0.05, q = new Float32Array(16 * w)
        for (let t = 0; t < 16; t++) { const way = ((t >> 1) * Math.PI) / 4, turn = t % 2 ? -1 : 1; Object.assign(a.falcon, { x: 0, y: 0, vx: Math.cos(way) * 0.9, vy: Math.sin(way) * 0.9, dive: 0, wait: 0 }); a.pos.set([Math.cos(way) * d, Math.sin(way) * d]); a.vel.set([-Math.sin(way) * 0.6 * turn, Math.cos(way) * 0.6 * turn]); look.look(); q.set(a.predatorObs, t * w) }
        out.lead.push([d, mean(ask(pilot, side, q).map((g, t) => { const way = ((t >> 1) * Math.PI) / 4, turn = t % 2 ? -1 : 1; let ahead = Math.atan2(g[1], g[0]) - way; ahead = Math.atan2(Math.sin(ahead), Math.cos(ahead)); return (ahead * turn * 180) / Math.PI }))])
      }
    }
    done.set(pilot, out)
    return out
  }

}
