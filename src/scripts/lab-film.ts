import { OFFICIAL, type Rules } from "../bench/engine"
import type { Side } from "../bench/play"
// A few seconds of somebody's own code, whatever world that plays in. python/live.py makes them: twenty pictures a second, each with x, y
// and speed of every bird, the falcon (the same, then dive and wait), half the size of the sky, and which birds were just caught
export type About = { version: number; frames: number; birds: number; shapes: (string | number)[][]; rules: Rules; own: boolean } & Partial<Record<Side, string>> // own: it has a physics of its own
export type Film = { about: About; data: Float32Array; wide: number }
const LARGEST = 40, name = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 80) : undefined)
export function film(about: About, bytes: ArrayBuffer): Film | undefined {
  const data = new Float32Array(bytes), n = Math.round(+about.birds), frames = Math.round(+about.frames), wide = n * 5 + 8
  if (!(n > 0 && n <= 5000 && frames > 1 && frames <= 600) || data.length !== frames * wide || !data.every(Number.isFinite)) return
  for (let k = 0; k < frames; k++) for (const q of [6, 7]) { const v = data[k * wide + n * 4 + q]; if (!(v > 0.05 && v <= LARGEST)) return }
  const rules = { ...OFFICIAL, birds: n } as Record<string, number>
  for (const k of Object.keys(OFFICIAL)) { const v = Number((about.rules as Record<string, unknown> | undefined)?.[k]); if (k !== "birds" && Number.isFinite(v)) rules[k] = v }
  rules.sight = Math.min(LARGEST, Math.max(0.05, rules.sight))
  const shapes = (Array.isArray(about.shapes) ? about.shapes : []).slice(0, 500).filter((s) => Array.isArray(s) && (s[0] === "circle" || s[0] === "line") && s.slice(1).every((v) => Number.isFinite(+v)))
  return { about: { version: +about.version, frames, birds: n, shapes, rules: rules as unknown as Rules, own: !!about.own, prey: name(about.prey), predator: name(about.predator) }, data, wide }
}
export const picture = ({ data, wide, about: { birds: n } }: Film, k: number) => { const f = data.subarray(k * wide, (k + 1) * wide); return { birds: f.subarray(0, n * 4), falcon: f.subarray(n * 4, n * 4 + 6), size: [f[n * 4 + 6], f[n * 4 + 7]] as [number, number], caught: f.subarray(n * 4 + 8) } }
