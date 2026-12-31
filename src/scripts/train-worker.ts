import { Model } from "../bench/onnx"
import { RULES, match, type Pilot, type Side } from "../bench/play"
import { hurry } from "../bench/quick"
import { SKY, flies, trainer, type Plan } from "../bench/trainer"
import { flier, rule } from "./lab-study"
import type { Flyer } from "./lab-worker"
// One of several that learn at the same time: gets the shared network, flies its own games, learns from them, and gives it back.
// In an arms race it does so for both sides, one after the other
export type Rival = Flyer | { plan: Plan; w: Float32Array } // a finished model, or one that is still learning
export type Job = { plan: Plan; foes: Rival[][]; who: number[] }
export type Turn = { go: Side; w: Float32Array; done: number; who?: number[]; news?: [foe: number, nets: Float32Array[]][] } // news: an opponent has learned something
const tell = postMessage as (m: unknown, move?: Transferable[]) => void, other = { prey: "predator", predator: "prey" } as const
type Net = ReturnType<typeof flies>
const pilot = (f: Rival, side: Side): Pilot => { if ("plan" in f) { const n = flies(f.plan); n.set(f.w); return n } return f.rule ? rule(side, f.rule) : flier(new Model(f.file!), side) }
const jobs: Partial<Record<Side, { go: ReturnType<typeof trainer>; foes: Pilot[][]; plans: (Plan | undefined)[] }>> = {}
hurry()
addEventListener("message", ({ data: t }: MessageEvent) => {
  try {
    if (t.plan) { const j = t as Job, s = j.plan.side, foes = j.foes.map((all) => all.map((f) => pilot(f, other[s]))); jobs[s] = { go: trainer(j.plan, foes, j.who), foes, plans: j.foes.map(([f]) => ("plan" in f ? f.plan : undefined)) } }
    else if (t.go) {
      const { go, w, done, who, news } = t as Turn, job = jobs[go]!
      for (const [k, nets] of news ?? []) { nets.forEach((n, i) => ((job.foes[k][i] ??= flies(job.plans[k]!)) as Net).set(n)); job.foes[k].length = nets.length }
      const r = job.go(w, done, who)
      tell(r, [r.w.buffer])
    }
    // How a simple rule does in the same practice sky, to compare with
    else if (t.mark) { const { side, id, foes, shares } = t.mark as { side: Side; id: string; foes: Rival[]; shares: number[] }, me = RULES[side][id].pilot, n = Math.max(2, Math.ceil(6 / foes.length)); let s = 0; foes.forEach((f, q) => { const foe = pilot(f, other[side]); for (let k = 0; k < n; k++) s += (match(SKY, 500 + k, 40, side === "prey" ? me : foe, side === "prey" ? foe : me).catches / n) * shares[q] }); tell({ mark: s }) }
  } catch (e) { tell({ error: (e as Error).message }) }
})
