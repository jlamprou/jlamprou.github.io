import type { Arena } from "./engine"
// What a game looks like inside, for those who train with more than what the birds see
// One game as plain numbers, to draw it: every bird, and then the falcon
export function frame(s: Arena) {
  const out = new Float32Array(s.n * 4 + 6), f = s.falcon
  for (let i = 0; i < s.n; i++) for (let k = 0; k < 2; k++) { out[i * 4 + k] = s.pos[i * 2 + k]; out[i * 4 + 2 + k] = s.vel[i * 2 + k] }
  out.set([f.x, f.y, f.vx, f.vy, f.dive, f.wait], s.n * 4)
  return out
}
export const states = (s: Arena, what: string) => { const f = s.falcon; return { pos: s.pos, vel: s.vel, crowd: s.crowd, fpos: [f.x, f.y], fvel: [f.vx, f.vy], dive: [f.dive], wait: [f.wait] }[what]! }
