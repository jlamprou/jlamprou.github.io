import { Arena, type Rules } from "../bench/engine"
import { Model } from "../bench/onnx"
import type { Pilot, Side } from "../bench/play"
import { hurry } from "../bench/quick"
import { frame, states } from "../bench/states"
import { flier, rule } from "./lab-study"
// Some of the games of somebody's training. Several of these play side by side, so that Python waits less
export type Ask = { rules?: Rules; seeds?: number[]; other?: Rules; prey?: Float32Array; predator?: Float32Array; what?: string; game?: number; birds?: Float32Array; falcons?: Float32Array; pilot?: { side: Side; rule?: string; file?: ArrayBuffer }; who?: number; see?: Float32Array }
export type Told = { caught?: Uint8Array; dives?: number; hits?: number; // so far, of all its games
   prey?: Float32Array; predator?: Float32Array; state?: Float32Array }
let all: Arena[] = []
// Opponents too can be shared out: each of these has all of them, and answers for some of the rows
const pilots: { side: Side; act: Pilot["act"] }[] = []
export const answers = ({ side, act }: (typeof pilots)[number], x: Float32Array) => { if (side === "prey") return Float32Array.from(act(x, x.length / 34)); const rows = x.length / 328, out = new Float32Array(rows * 3); for (let i = 0; i < rows; i++) out.set(act(x.subarray(i * 328, (i + 1) * 328), 1), i * 3); return out }
const tell = postMessage as (m: Told, move: Transferable[]) => void
addEventListener("message", ({ data: { rules, seeds, other, prey, predator, what, game, birds, falcons, pilot, who, see } }: MessageEvent<Ask>) => {
  if (pilot) { if (!pilots.length) hurry(); pilots.push({ side: pilot.side, act: (pilot.rule ? rule(pilot.side, pilot.rule) : flier(new Model(pilot.file!), pilot.side)).act }); return }
  if (see) { const state = answers(pilots[who!], see); return tell({ state }, [state.buffer]) }
  if (game !== undefined) { const state = frame(all[game]); return tell({ state }, [state.buffer]) }
  if (what) { const state = Float32Array.from(all.flatMap((s) => Array.from(states(s, what)))); return tell({ state }, [state.buffer]) }
  if (rules && seeds) all = seeds.map((s) => new Arena(rules, s))
  if (other) for (const s of all) s.change(other)
  if (birds && falcons) all.forEach((s, k) => s.move(birds.subarray(k * s.n * 4, (k + 1) * s.n * 4), falcons.subarray(k * 6, k * 6 + 6)))
  const n = all[0].n, wide = all[0].preyObs.length, far = all[0].predatorObs.length, out = { dives: 0, hits: 0, caught: new Uint8Array(all.length * n), prey: new Float32Array(all.length * wide), predator: new Float32Array(all.length * far) }
  all.forEach((s, k) => {
    if (prey && predator) for (const i of s.step(prey.subarray(k * n * 2, (k + 1) * n * 2), predator.subarray(k * 3, k * 3 + 3))) out.caught[k * n + i] = 1
    out.dives += s.dives; out.hits += s.hits
    out.prey.set(s.preyObs, k * wide); out.predator.set(s.predatorObs, k * far)
  })
  tell(out, [out.caught.buffer, out.prey.buffer, out.predator.buffer])
})
