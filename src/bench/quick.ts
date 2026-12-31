import { quick } from "./onnx"
import { fast, within } from "./simd"
// The products of tables are half of the work of a model. Here they are done with SIMD instead of plain JavaScript
const four = (n: number) => (n + 3) & ~3, KEEP = 4e6 // numbers. What is above it is for one call
let memory: WebAssembly.Memory, loops: ReturnType<typeof within>, f: Float32Array
function tables(exact: boolean) {
  memory = new WebAssembly.Memory({ initial: 320 }); loops = within(memory); f = new Float32Array(memory.buffer)
  // The weights of a model come back in every call: from the second time on they stay
  const weights = (quick.weights = new WeakSet())
  let seen = new WeakMap<object, Map<number, number>>(), top = 4
  quick.table = (o, at, p, pa, q, qa, m, k, n) => {
    if (exact && !(p instanceof Float32Array && q instanceof Float32Array)) return false
    const whole = exact ? k - (k % 4) : k, K = four(whole), N = four(n), size = K * N, room = f.length - KEEP // exact: what is left over comes last, one by one
    if (!K || size + 4 * (K + N) > room) return false
    // In attention, both sides of a product change every time
    let W = seen.get(q)?.get(qa)
    if (W === undefined) {
      if (seen.has(q) && size < KEEP - 4) { if (top + size > KEEP) { seen = new WeakMap([[q, new Map()]]); top = 4 } W = top; top += size; seen.get(q)!.set(qa, W) } else { if (weights.has(q)) seen.set(q, new Map()); W = KEEP }
      f.fill(0, W, W + size)
      for (let j = 0; j < whole; j++) for (let c = 0; c < n; c++) f[W + j * N + c] = q[qa + j * n + c]
    }
    const x = KEEP + size, rows = Math.min(m, Math.floor((f.length - x) / (K + N))), y = x + rows * K
    for (let r = 0; r < m; r += rows) {
      const z = Math.min(rows, m - r)
      if (K === k) f.set(p.subarray(pa + r * k, pa + (r + z) * k) as Float32Array, x); else for (let i = 0; i < z; i++) for (let j = 0, to = x + i * K, from = pa + (r + i) * k; j < K; j++) f[to + j] = j < whole ? p[from + j] : 0
      f.fill(0, y, y + z * N)
      for (let i = 0; i < z; i++) { const a = (x + i * K) * 4; loops[exact ? "exact" : "mul"]((y + i * N) * 4, W * 4, a, a + K * 4, N * 4) }
      for (let i = 0; i < z; i++) for (let c = 0, to = at + (r + i) * n, from = y + i * N; c < n; c++) o[to + c] = f[from + c] // it was empty
    }
    for (let r = 0; r < m; r++) for (let j = whole; j < k; j++) { const w = p[pa + r * k + j], to = at + r * n, from = qa + j * n; for (let c = 0; c < n; c++) o[to + c] += w * q[from + c] }
    return true
  }
}

// For the matches that count: faster, and the same to the last bit as the judge
export function exactly() { if (fast()) tables(true) }

// Only for practice: opponents and the sky answer faster still, and nearly the same, to six digits
export function hurry() {
  // The built-in one is careful with enormous numbers, which makes the whole sky a third slower
  Math.hypot = (x: number, y = 0, z = 0) => Math.sqrt(x * x + y * y + z * z)
  if (!fast()) return
  tables(false)
  quick.tanh = (o, x) => {
    const n = four(x.length)
    if (KEEP + 2 * n > f.length) return false
    f.fill(0, KEEP + n - 4, KEEP + n); f.set(x as Float32Array, KEEP)
    loops.tanh((KEEP + n) * 4, KEEP * 4, (KEEP + n) * 4)
    o.set(f.subarray(KEEP + n, KEEP + n + x.length))
    return true
  }
}
