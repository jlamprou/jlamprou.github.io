import { match, type Pilot, type Side } from "../bench/play"
import { Model } from "../bench/onnx"
import { Arena, FACTS, OWN, PREDATOR_OBS, PREY_OBS, WATCHED, type Rules } from "../bench/engine"
import { exactly } from "../bench/quick"
import { answer, flier, rule, studies } from "./lab-study"
// Plays next to the page, so that the page stays smooth: whole matches, or the next two seconds of one
export type Flyer = { rule?: string; file?: ArrayBuffer }
export type Task = { id: number; rules: Rules; seed: number; seconds: number; prey: Flyer; predator: Flyer }
export type Moment = { round: number; rules: Rules; pos: Float32Array; vel: Float32Array; falcon: Arena["falcon"] } // round: which match
export type Ask = Moment & { step: number; side: Side; who: number; target: number }
type Future = { path: [number, number][]; other: [number, number][]; caught?: number; catches: { x: number; y: number; k: number }[] } // caught: after how many steps
export type Told = { round: number; step: number; side: Side; who: number; futures: Future[] }
export type Painted = { round: number; kind: Uint8Array }
const AHEAD = 40 // steps, two seconds
exactly()
const pilot = (f: Flyer, side: Side): Pilot => (f.rule ? rule(side, f.rule) : flier(new Model(f.file!), side))
const tell = postMessage as (m: unknown) => void
let cast: Partial<Record<Side, Pilot>> | undefined, study: ReturnType<typeof studies> | undefined

// What each bird is reacting to: ask again without the falcon, without the neighbours and without the edges.
// 0 nothing much or an edge, 1 the falcon, 2 its neighbours
function drivers(q: Moment) {
  const a = new Arena(q.rules, 1), n = a.n, w = PREY_OBS, all = new Float32Array(n * 4 * w), kind = new Uint8Array(n)
  a.pos.set(q.pos); a.vel.set(q.vel); Object.assign(a.falcon, q.falcon)
  ;(a as unknown as { look(): void }).look()
  for (let r = 0; r < 4; r++) all.set(a.preyObs, r * n * w)
  ;[[3, 10], [10, 34], [1, 3]].forEach(([x, y], r) => { for (let i = 0; i < n; i++) all.fill(0, ((r + 1) * n + i) * w + x, ((r + 1) * n + i) * w + y) })
  const out = cast!.prey!.act(all, n * 4)
  for (let i = 0; i < n; i++) { const p = answer("prey", out, i), [f, m, e] = [1, 2, 3].map((r) => { const b = answer("prey", out, r * n + i); return Math.hypot(p[0] - b[0], p[1] - b[1]) }); kind[i] = Math.max(f, m, e) < 0.1 || (e > f && e > m) ? 0 : f > m ? 1 : 2 }
  return kind
}

// Everybody flies on from this moment. Only the one we follow may be blind to something
function ahead(q: Ask, blind: number): Future {
  const a = new Arena(q.rules, 1), out: Future = { path: [], other: [], catches: [] }
  a.pos.set(q.pos); a.vel.set(q.vel); Object.assign(a.falcon, q.falcon)
  ;(a as unknown as { look(): void }).look()
  let gone = false
  for (let k = 0; k <= AHEAD; k++) {
    const { x, y } = a.falcon, bird = q.side === "prey" ? q.who : q.target, b: [number, number] = [a.pos[bird * 2], a.pos[bird * 2 + 1]]
    if (q.side === "prey") { out.path.push(b); out.other.push([x, y]) } else { out.path.push([x, y]); if (!gone && bird >= 0) out.other.push(b) }
    if (k === AHEAD) break
    if (q.side === "prey" && blind) { const at = q.who * PREY_OBS; if (blind === 1) a.preyObs.fill(0, at + 3, at + 10); else a.preyObs.fill(0, at + 10, at + PREY_OBS) }
    if (q.side === "predator" && blind) { const slot = a.watched.indexOf(q.target); if (slot >= 0 && !gone) { const o = a.predatorObs; o.copyWithin(OWN + slot * FACTS, OWN + (slot + 1) * FACTS, PREDATOR_OBS); o.fill(0, OWN + (WATCHED - 1) * FACTS) } }
    // It dives when that is more likely than not, so that the same moment always gives the same answer
    const f = cast!.predator!.act(a.predatorObs, 1), caught = a.step(cast!.prey!.act(a.preyObs, a.n), [f[0], f[1], f[2] > 0 ? 50 : -50])
    a.lost.forEach((l) => out.catches.push({ x: l.x, y: l.y, k: k + 1 }))
    if (caught.includes(bird)) { gone = true; if (q.side === "prey") { const l = a.lost[caught.indexOf(bird)]; out.path.push([l.x, l.y]); out.other.push([a.falcon.x, a.falcon.y]); out.caught = k + 1; break } }
  }
  return out
}
addEventListener("message", async ({ data: t }: MessageEvent) => {
  try {
    // Somebody may be unknown here
    if (t.cast) cast = Object.fromEntries((["prey", "predator"] as Side[]).filter((s) => t.cast[s].rule || t.cast[s].file).map((s) => [s, pilot(t.cast[s], s)]))
    else if (t.paint) tell({ round: t.paint.round, kind: drivers(t.paint) } satisfies Painted)
    else if (t.ask) {
      const q = t.ask as Ask, futures: Future[] = []
      // Between two futures there is time for the colours of the flock
      for (const b of q.side === "prey" ? [0, 1, 2] : [0, 1]) { futures.push(ahead(q, b)); await new Promise((r) => setTimeout(r)) }
      tell({ round: q.round, step: q.step, side: q.side, who: q.who, futures } satisfies Told)
    }
    else if (t.study) { study ??= studies(pilot(t.study.flock, "prey")); study(t.study.side, pilot(t.study.flyer, t.study.side), t.study.moments).then((profile) => tell({ id: t.id, profile }), (e) => tell({ id: t.id, error: (e as Error).message })) }
    else tell({ id: t.id, result: match(t.rules, t.seed, t.seconds, pilot(t.prey, "prey"), pilot(t.predator, "predator")) })
  } catch (e) { tell({ id: t.id, error: (e as Error).message }) }
})
