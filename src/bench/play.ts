// Who flies: a network from a file, or one of the hand-written rules below. And a match between two of them.
import { Arena, shape, NEAR, PREDATOR_OBS, PREY_OBS, SUBSTEPS, DT, type Rules } from "./engine"
import { Model } from "./onnx"

export type Side = "prey" | "predator"
export interface Pilot { act(obs: Float32Array, rows: number): ArrayLike<number> }

export function network(model: Model, side: Side): Pilot {
  const width = side === "prey" ? PREY_OBS : PREDATOR_OBS, answers = side === "prey" ? 2 : 3
  if (model.inputs.length !== 1) throw new Error("The model must have exactly one input, the observation")
  const last = model.inputs[0].s.at(-1)
  if (last !== undefined && last > 0 && last !== width) throw new Error(`A ${side} sees ${width} numbers, but this model expects ${last}`)
  // Some files only accept a fixed number of rows: those get the birds in portions
  const portion = model.inputs[0].s.length > 1 && model.inputs[0].s[0] > 0 ? model.inputs[0].s[0] : 0
  const act = (obs: Float32Array, rows: number): ArrayLike<number> => {
    if (portion && rows !== portion) {
      const all = new Float32Array(rows * answers), some = new Float32Array(portion * width)
      for (let i = 0; i < rows; i += portion) { some.fill(0); some.set(obs.subarray(i * width, Math.min(rows, i + portion) * width)); all.set(Array.from(act(some, portion)).slice(0, (Math.min(rows, i + portion) - i) * answers), i * answers) }
      return all
    }
    const out = model.run([{ s: [rows, width], d: obs }]).get(model.outputs[0])
    if (!out || out.d.length !== rows * answers) throw new Error(`A ${side} must answer with ${answers} numbers for each row, but this one gave [${out?.s}] for ${rows} rows`)
    return out.d.slice()
  }
  for (const rows of side === "prey" ? [1, 3] : [1]) {
    let out: ArrayLike<number>
    try { out = act(new Float32Array(rows * width), rows) } catch (e) {
      throw rows === 1 && side === "predator" ? e : new Error(`The model does not work for ${rows} bird${rows > 1 ? "s" : ""} at once. Export it with a free number of rows. (${(e as Error).message})`)
    }
    if (!Array.from(out).every(Number.isFinite)) throw new Error("The model answers with something that is not a number")
  }
  return { act }
}

const each = (rows: number, f: (at: number) => [number, number]) => { const out = new Float32Array(rows * 2); for (let i = 0; i < rows; i++) out.set(f(i * PREY_OBS), i * 2); return out }
const nearest = (o: Float32Array, dive: number) => { const x = o[40], y = o[41], d = Math.hypot(x, y) || 1; return [x / d, y / d, d < dive ? 9 : -9] }
export const RULES: Record<Side, Record<string, { about: string; pilot: Pilot }>> = {
  prey: {
    Straight: { about: "Flies straight on and only avoids the edges", pilot: { act: (o, n) => each(n, (i) => [o[i + 2] * 3, 0]) } },
    Runaway: { about: "Turns away from the falcon, ignores the others", pilot: { act: (o, n) => each(n, (i) => [o[i + 2] * 3 - Math.sign(o[i + 4] || 0.1) * o[i + 5] * 3, o[i + 5] * 4]) } },
    Boids: { about: "The classic three rules of flocking, and fleeing", pilot: { act: (o, n) => each(n, (i) => {
      let x = 0, y = 0
      for (let k = 0; k < NEAR; k++) {
        const at = i + 10 + k * 4, dx = o[at] / 2, dy = o[at + 1] / 2, d = Math.hypot(dx, dy)
        if (!d) continue
        x += dx * 0.5 + o[at + 2] - (d < 0.2 ? (dx / d) * 0.6 : 0)
        y += dy * 0.5 + o[at + 3] - (d < 0.2 ? (dy / d) * 0.6 : 0)
      }
      return [o[i + 2] * 3 + y - o[i + 4] * o[i + 5] * 4, x - o[i + 3] * o[i + 5] * 4]
    }) } },
  },
  predator: {
    Chaser: { about: "Flies at the easiest bird and dives when close", pilot: { act: (o) => nearest(o, 0.25) } },
    Ambusher: { about: "Aims ahead of the easiest bird", pilot: { act: (o) => { const x = o[40], y = o[41], t = Math.min(0.6, Math.hypot(x, y) / 1.4), ax = x + (o[45] / 2) * t, ay = y + (o[46] / 2) * t, d = Math.hypot(ax, ay) || 1; return [ax / d, ay / d, Math.hypot(x, y) < 0.3 ? 9 : -9] } } },
  },
}

// Whom everybody meets: two rules that always stay the same, and the leaders of the other side, which the judge looks up
export const FIXED: Record<Side, string[]> = { prey: ["Chaser", "Ambusher"], predator: ["Runaway", "Boids"] }
// From best to worst. Models whose scores are closer than the error of both together share a place
export function places(all: { score: number; error: number }[]): number[] {
  let last = 1
  return all.map((m, k) => (last = Math.max(last, 1 + all.slice(0, k).filter((o) => Math.abs(o.score - m.score) > Math.hypot(o.error, m.error)).length)))
}

export interface Result { catches: number; dives: number; hits: number; life: number; tight: number; alignment: number; order: number; gap: number }
export const step = (a: Arena, prey: Pilot, predator: Pilot) => a.step(prey.act(a.preyObs, a.n), predator.act(a.predatorObs, 1))
export function match(rules: Rules, seed: number, seconds: number, prey: Pilot, predator: Pilot): Result {
  const a = new Arena(rules, seed), steps = Math.round(seconds / (DT * SUBSTEPS)), sum = { tight: 0, alignment: 0, order: 0, gap: 0 }
  let looks = 0, lived = 0
  for (let k = 0; k < steps; k++) {
    step(a, prey, predator)
    for (const l of a.lost) lived += l.age
    if (k % 20 === 10) { const s = shape(a); looks++; sum.tight += s.tight; sum.alignment += s.alignment; sum.order += s.order; sum.gap += s.gap }
  }
  return { catches: (a.catches / seconds) * 60, dives: a.dives, hits: a.hits, life: a.catches ? lived / a.catches : seconds, tight: sum.tight / looks, alignment: sum.alignment / looks, order: sum.order / looks, gap: sum.gap / looks }
}
