import { quick } from "./onnx"
import { fast, within } from "./simd"
// Opponents answer several times faster with this, and nearly the same: to six digits. Only for practice, so a worker that trains
// asks for it. The matches that count are played exactly like the judge plays them
const four = (n: number) => (n + 3) & ~3
export function hurry() {
  if (!fast()) return
  const memory = new WebAssembly.Memory({ initial: 320 }), loops = within(memory), f = new Float32Array(memory.buffer), KEEP = 4e6 // numbers. What is above it is for one call
  // The weights of a model come back in every call: from the second time on they stay
  const seen = new WeakMap<object, Map<number, number>>(), weights = (quick.weights = new WeakSet())
  let top = 4
  quick.table = (o, at, p, pa, q, qa, m, k, n) => {
    const K = four(k), N = four(n), size = K * N, room = f.length - KEEP
    if (size + 4 * (K + N) > room) return false
    const put = (to: number) => { f.fill(0, to, to + size); for (let j = 0; j < k; j++) for (let c = 0; c < n; c++) f[to + j * N + c] = q[qa + j * n + c] }
    // In attention, both sides of a product change every time
    let had = weights.has(q) ? seen.get(q) : undefined, W = had?.get(qa)
    if (!W) {
      if (had && top + size < KEEP) { W = top; top += size; had.set(qa, W) } else { if (!had && weights.has(q)) seen.set(q, (had = new Map())); W = KEEP }
      put(W)
    }
    const x = KEEP + size, rows = Math.min(m, Math.floor((f.length - x) / (K + N))), y = x + rows * K
    for (let r = 0; r < m; r += rows) {
      const z = Math.min(rows, m - r)
      if (K === k) f.set(p.subarray(pa + r * k, pa + (r + z) * k) as Float32Array, x); else for (let i = 0; i < z; i++) { f.set(p.subarray(pa + (r + i) * k, pa + (r + i + 1) * k) as Float32Array, x + i * K); f.fill(0, x + i * K + k, x + (i + 1) * K) }
      f.fill(0, y, y + z * N)
      for (let i = 0; i < z; i++) { const a = (x + i * K) * 4; loops.mul((y + i * N) * 4, W * 4, a, a + K * 4, N * 4) }
      for (let i = 0; i < z; i++) for (let c = 0, to = at + (r + i) * n, from = y + i * N; c < n; c++) o[to + c] += f[from + c]
    }
    return true
  }
  quick.tanh = (o, x) => {
    const n = four(x.length)
    if (KEEP + 2 * n > f.length) return false
    f.fill(0, KEEP + n - 4, KEEP + n); f.set(x as Float32Array, KEEP)
    loops.tanh((KEEP + n) * 4, KEEP * 4, (KEEP + n) * 4)
    o.set(f.subarray(KEEP + n, KEEP + n + x.length))
    return true
  }
}
