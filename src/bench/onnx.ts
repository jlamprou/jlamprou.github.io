// Reads and runs small ONNX networks. Only weights and a list of simple operations: a model can never run code
// of its own. Every value in between stays visible, which the x-ray needs. Supports what policy networks use.
export type Tensor = { s: number[]; d: Float32Array | Float64Array }
type Attr = { i?: number; f?: number; s?: string; t?: Tensor; ints?: number[]; floats?: number[] }
type Node = { op: string; in: string[]; out: string[]; attr: Record<string, Attr> }
export type Limits = { bytes: number; numbers: number }
export const LIMITS: Limits = { bytes: 4e6, numbers: 1e6 }

const text = new TextDecoder()
class Reader { // protocol buffers, the format ONNX files are written in
  at = 0
  constructor(readonly b: Uint8Array) {}
  int() {
    const from = this.at
    let low = 0, scale = 1
    for (let k = 0; k < 10; k++) {
      if (this.at >= this.b.length) throw new Error("The file ends too early")
      const v = this.b[this.at++]
      low += (v & 127) * scale
      if (v < 128) { // ten bytes long means negative, and too long for an ordinary number
        if (k < 9) return low
        return Number(BigInt.asIntN(64, this.b.subarray(from, this.at).reduceRight((sum, w) => (sum << 7n) | BigInt(w & 127), 0n)))
      }
      scale *= 128
    }
    throw new Error("This is not an ONNX file")
  }
  // Calls back for every field: a number, or the bytes of anything longer
  each(take: (field: number, value: number, bytes: Uint8Array) => void) {
    const none = new Uint8Array(0)
    while (this.at < this.b.length) {
      const tag = this.int(), kind = tag & 7, field = Math.floor(tag / 8)
      if (kind === 0) take(field, this.int(), none)
      else {
        const size = kind === 2 ? this.int() : kind === 5 ? 4 : kind === 1 ? 8 : -1
        if (size < 0 || this.at + size > this.b.length) throw new Error("This is not an ONNX file")
        const bytes = this.b.subarray(this.at, (this.at += size))
        take(field, kind === 5 ? new DataView(bytes.buffer, bytes.byteOffset, 4).getFloat32(0, true) : 0, bytes)
      }
    }
  }
}
const packed = (value: number, bytes: Uint8Array) => { if (!bytes.length) return [value]; const r = new Reader(bytes), out: number[] = []; while (r.at < bytes.length) out.push(r.int()); return out }
const floats = (bytes: Uint8Array) => { const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length); return Array.from({ length: bytes.length >> 2 }, (_, i) => v.getFloat32(i * 4, true)) }

function readTensor(b: Uint8Array): [string, Tensor] {
  let name = "", type = 1, raw: Uint8Array | undefined
  const s: number[] = [], values: number[] = []
  new Reader(b).each((f, v, bytes) => {
    if (f === 1) for (const x of packed(v, bytes)) s.push(x)
    else if (f === 2) type = v
    else if (f === 4) for (const x of bytes.length === 4 && v ? [v] : floats(bytes)) values.push(x)
    else if (f === 5 || f === 7) for (const x of packed(v, bytes)) values.push(x)
    else if (f === 8) name = text.decode(bytes)
    else if (f === 9) raw = bytes
    else if (f === 13 || f === 14) throw new Error("The weights must be inside the file, not in a second one")
  })
  const n = size(s)
  if (!raw && values.length !== n) throw new Error("Some weights are missing")
  if (!raw) return [name, { s, d: type === 7 ? Float64Array.from(values) : Float32Array.from(values) }]
  const v = new DataView(raw.buffer, raw.byteOffset, raw.length), read: Record<number, [number, (i: number) => number]> = {
    1: [4, (i) => v.getFloat32(i * 4, true)], 6: [4, (i) => v.getInt32(i * 4, true)], 7: [8, (i) => Number(v.getBigInt64(i * 8, true))], 9: [1, (i) => v.getUint8(i)], 11: [8, (i) => v.getFloat64(i * 8, true)],
  }
  if (!read[type]) throw new Error("Weights must be 32-bit numbers")
  if (raw.length < n * read[type][0]) throw new Error("Some weights are missing")
  const d = type === 7 ? new Float64Array(n) : new Float32Array(n)
  for (let i = 0; i < n; i++) d[i] = read[type][1](i)
  return [name, { s, d }]
}
function readNode(b: Uint8Array): Node {
  const node: Node = { op: "", in: [], out: [], attr: {} }
  new Reader(b).each((f, _, bytes) => {
    if (f === 1) node.in.push(text.decode(bytes))
    else if (f === 2) node.out.push(text.decode(bytes))
    else if (f === 4) node.op = text.decode(bytes)
    else if (f === 5) {
      let name = ""
      const a: Attr = {}
      new Reader(bytes).each((g, v, inner) => {
        if (g === 1) name = text.decode(inner)
        else if (g === 2) a.f = v
        else if (g === 3) a.i = v
        else if (g === 4) a.s = text.decode(inner)
        else if (g === 5) a.t = readTensor(inner)[1]
        else if (g === 7) for (const x of inner.length === 4 ? [v] : floats(inner)) (a.floats ??= []).push(x)
        else if (g === 8) for (const x of packed(v, inner)) (a.ints ??= []).push(x)
      })
      node.attr[name] = a
    }
  })
  return node
}

// Files come from strangers, and a small one can ask for a lot. So there is a limit to one table, to everything that
// is made in one run (2 GB), and to the calculations in one run (about 20 seconds)
const MOST = { table: 5e7, made: 5e8, work: 2e10, layers: 5000 }
let made = 0, worked = 0
const working = (n: number) => { if ((worked += n) > MOST.work) throw new Error("The model takes too many calculations") }
const making = (n: number) => { if ((made += n) > MOST.made) throw new Error("The model needs too much memory") }
const size = (s: number[]) => {
  const n = s.reduce((a, b) => a * b, 1)
  if (s.length > 12 || !(n >= 0 && n <= MOST.table) || !Number.isInteger(n)) throw new Error("A layer is too large")
  return n
}
const steps = (s: number[]) => { const out = new Array<number>(s.length); let k = 1; for (let i = s.length - 1; i >= 0; i--) { out[i] = k; k *= s[i] } return out }
const axisOf = (a: number, n: number) => (a < 0 ? a + n : a)
// Results go into the arrays of the last run, so that a match does not ask for fresh memory at every step
let shelf: Float32Array[] | undefined, taken = 0
function floats32(n: number) {
  if (!shelf) return new Float32Array(n)
  const old = shelf[taken]
  if (old?.length === n) { taken++; return old.fill(0) }
  return (shelf[taken++] = new Float32Array(n))
}
const make = (s: number[]): Tensor => ({ s, d: floats32(size(s)) })

// Visits every element of shape s, with the matching positions in tensors of (broadcast) shapes
function walk(s: number[], from: number[][], visit: (i: number, at: number[]) => void) {
  const strides = from.map((f) => { const st = steps(f), pad = s.length - f.length; return s.map((_, k) => (k < pad || f[k - pad] === 1 ? 0 : st[k - pad])) })
  const at = from.map(() => 0), count = s.map(() => 0), n = size(s)
  for (let i = 0; i < n; i++) {
    visit(i, at)
    for (let k = s.length - 1; k >= 0; k--) {
      count[k]++
      for (let t = 0; t < at.length; t++) at[t] += strides[t][k]
      if (count[k] < s[k]) break
      for (let t = 0; t < at.length; t++) at[t] -= strides[t][k] * s[k]
      count[k] = 0
    }
  }
}
function shared(...all: number[][]) {
  const n = Math.max(...all.map((s) => s.length))
  return Array.from({ length: n }, (_, k) => {
    const sides = all.map((s) => s[k - n + s.length] ?? 1), d = sides.find((v) => v !== 1) ?? 1
    if (sides.some((v) => v !== 1 && v !== d)) throw new Error(`Shapes do not fit together: ${all.map((s) => `[${s}]`).join(" and ")}`)
    return d
  })
}
type Two = (x: number, y: number) => number
type Row = (o: Tensor["d"], at: number, n: number, a: Tensor["d"], i: number, u: number, b: Tensor["d"], j: number, v: number) => void
// Sums and products are most of the work, so they have loops of their own: u and v are 0 for a side that repeats
const addRow: Row = (o, at, n, a, i, u, b, j, v) => {
  if (u && v) for (let k = 0; k < n; k++) o[at + k] = a[i + k] + b[j + k]
  else if (v) { const w = a[i]; for (let k = 0; k < n; k++) o[at + k] = w + b[j + k] }
  else { const w = b[j]; for (let k = 0; k < n; k++) o[at + k] = a[i + k] + w }
}
const mulRow: Row = (o, at, n, a, i, u, b, j, v) => {
  if (u && v) for (let k = 0; k < n; k++) o[at + k] = a[i + k] * b[j + k]
  else if (v) { const w = a[i]; for (let k = 0; k < n; k++) o[at + k] = w * b[j + k] }
  else { const w = b[j]; for (let k = 0; k < n; k++) o[at + k] = a[i + k] * w }
}
function pair(a: Tensor, b: Tensor, f: Two | null, row?: Row): Tensor {
  const same = a.s.length === b.s.length && a.s.every((v, i) => v === b.s[i]), s = same ? a.s : shared(a.s, b.s), whole = a.d instanceof Float64Array && b.d instanceof Float64Array, out: Tensor = whole ? { s, d: new Float64Array(size(s)) } : make(s)
  const go: Row = row ?? ((o, at, n, x, i, u, y, j, v) => { for (let k = 0; k < n; k++, i += u, j += v) o[at + k] = f!(x[i], y[j]) })
  if (same || !s.length) { go(out.d, 0, out.d.length, a.d, 0, 1, b.d, 0, 1); return out }
  const n = s.at(-1)!, x = a.s.length ? a.s : [1], y = b.s.length ? b.s : [1], u = x.at(-1) === 1 ? 0 : 1, v = y.at(-1) === 1 ? 0 : 1
  if (!n) return out
  // Most of the time each side has a row for every row, or one for all of them
  const rows = out.d.length / n, long = (t: number[]) => size(t.slice(0, -1)), p = long(x), q = long(y)
  if ((p === rows || p === 1) && (q === rows || q === 1)) { for (let i = 0; i < rows; i++) go(out.d, i * n, n, a.d, p === 1 ? 0 : u ? i * n : i, u, b.d, q === 1 ? 0 : v ? i * n : i, v); return out }
  walk(s.slice(0, -1), [x.slice(0, -1), y.slice(0, -1)], (i, at) => go(out.d, i * n, n, a.d, u ? at[0] * n : at[0], u, b.d, v ? at[1] * n : at[1], v))
  return out
}
const each = (a: Tensor, f: (x: number) => number): Tensor => { const out = a.d instanceof Float64Array ? { s: a.s, d: new Float64Array(a.d.length) } : make(a.s); for (let i = 0; i < a.d.length; i++) out.d[i] = f(a.d[i]); return out }
function moved(a: Tensor, order: number[]): Tensor {
  const st = steps(a.s), s = order.map((k) => a.s[k]), by = order.map((k) => st[k]), out: Tensor = { s, d: a.d instanceof Float64Array ? new Float64Array(a.d.length) : floats32(a.d.length) }, count = s.map(() => 0)
  for (let i = 0, at = 0; i < out.d.length; i++) {
    out.d[i] = a.d[at]
    for (let k = s.length - 1; k >= 0; k--) { at += by[k]; if (++count[k] < s[k]) break; at -= by[k] * s[k]; count[k] = 0 }
  }
  return out
}
// Row by row, four columns of weights at a time. A plain function with plain loops: the browser makes it fastest that way
// Flock Lab may use faster loops: the same to the last bit for its scores, a digit less while a model practises. The judge never does
export const quick: { table?: (...a: Parameters<typeof table>) => boolean; tanh?: (o: Tensor["d"], x: Tensor["d"]) => boolean; weights?: WeakSet<object> } = {}
function table(o: Float32Array, at: number, p: Tensor["d"], pa: number, q: Tensor["d"], qa: number, m: number, k: number, n: number) {
  if (m * k * n > 400 && quick.table?.(o, at, p, pa, q, qa, m, k, n)) return
  const four = k - (k % 4)
  for (let r = 0; r < m; r++) {
    const to = at + r * n, w = pa + r * k
    for (let j = 0; j < four; j += 4) {
      const w0 = p[w + j], w1 = p[w + j + 1], w2 = p[w + j + 2], w3 = p[w + j + 3], f0 = qa + j * n, f1 = f0 + n, f2 = f1 + n, f3 = f2 + n
      for (let c = 0; c < n; c++) o[to + c] += w0 * q[f0 + c] + w1 * q[f1 + c] + w2 * q[f2 + c] + w3 * q[f3 + c]
    }
    for (let j = four; j < k; j++) { const w0 = p[w + j], f0 = qa + j * n; for (let c = 0; c < n; c++) o[to + c] += w0 * q[f0 + c] }
  }
}
function times(a: Tensor, b: Tensor): Tensor {
  // One table for all: the rows can be done in one go
  if (a.s.length > 2 && b.s.length === 2) { const k = a.s.at(-1)!, out = times({ s: [a.d.length / k, k], d: a.d }, b); return { s: [...a.s.slice(0, -1), b.s[1]], d: out.d } }
  const x = a.s.length === 1 ? [1, ...a.s] : a.s, y = b.s.length === 1 ? [...b.s, 1] : b.s, m = x.at(-2)!, k = x.at(-1)!, n = y.at(-1)!
  if (y.at(-2) !== k) throw new Error(`Shapes do not fit together: [${a.s}] times [${b.s}]`)
  const rest = shared(x.slice(0, -2), y.slice(0, -2)), out = make([...rest, m, n])
  working(out.d.length * k)
  const o = out.d, p = a.d, q = b.d
  walk(rest, [x.slice(0, -2), y.slice(0, -2)], (i, [u, v]) => {
    table(o as Float32Array, i * m * n, p, u * m * k, q, v * k * n, m, k, n)
  })
  if (a.s.length === 1) out.s.splice(-2, 1)
  if (b.s.length === 1) out.s.pop()
  return out
}
function reduce(a: Tensor, axes: number[] | undefined, keep: boolean, start: number, f: (x: number, y: number) => number, end = (x: number, _n: number) => x): Tensor {
  const all = (axes?.length ? axes : a.s.map((_, k) => k)).map((k) => axisOf(k, a.s.length)), kept = a.s.map((v, k) => (all.includes(k) ? 1 : v)), out = make(kept)
  out.d.fill(start)
  const long = a.s.at(-1) ?? 1, still = !a.s.length || kept.at(-1) === 1
  if (long) walk(a.s.slice(0, -1), [kept.slice(0, -1)], (i, at) => {
    if (still) { let sum = out.d[at[0]]; for (let k = i * long; k < (i + 1) * long; k++) sum = f(sum, a.d[k]); out.d[at[0]] = sum }
    else for (let k = 0, from = i * long, to = at[0] * long; k < long; k++) out.d[to + k] = f(out.d[to + k], a.d[from + k])
  })
  const n = a.d.length / out.d.length
  for (let i = 0; i < out.d.length; i++) out.d[i] = end(out.d[i], n)
  return keep ? out : { s: a.s.filter((_, k) => !all.includes(k)), d: out.d }
}
// Sums are asked for so often that they have a loop of their own
function total(a: Tensor, axes: number[] | undefined, keep: boolean): Tensor {
  const n = a.s.length, k = axes?.length === 1 ? axisOf(axes[0], n) : -1
  if (k < 0 || !a.d.length) return reduce(a, axes, keep, 0, (x, y) => x + y)
  const long = a.s[k], after = size(a.s.slice(k + 1)), before = size(a.s.slice(0, k)), out = make(keep ? a.s.map((v, i) => (i === k ? 1 : v)) : a.s.filter((_, i) => i !== k)), d = a.d, o = out.d
  if (after === 1) for (let i = 0; i < before; i++) { let sum = 0; for (let j = i * long; j < (i + 1) * long; j++) sum += d[j]; o[i] = sum }
  else for (let i = 0; i < before; i++) for (let j = 0; j < long; j++) for (let c = 0, to = i * after, from = (i * long + j) * after; c < after; c++) o[to + c] += d[from + c]
  return out
}
function softmax(a: Tensor, axis: number, log: boolean): Tensor {
  const k = axisOf(axis, a.s.length), n = a.s[k], st = steps(a.s)[k], out = make(a.s)
  for (let i = 0; i < a.d.length; i += i % st === st - 1 ? 1 + st * (n - 1) : 1) {
    let top = -Infinity, sum = 0
    for (let j = 0; j < n; j++) top = Math.max(top, a.d[i + j * st])
    for (let j = 0; j < n; j++) sum += Math.exp(a.d[i + j * st] - top)
    for (let j = 0; j < n; j++) out.d[i + j * st] = log ? a.d[i + j * st] - top - Math.log(sum) : Math.exp(a.d[i + j * st] - top) / sum
  }
  return out
}
function pick(a: Tensor, by: Tensor, axis: number): Tensor {
  const k = axisOf(axis, a.s.length), before = size(a.s.slice(0, k)), after = size(a.s.slice(k + 1)), n = by.d.length, d = a.d instanceof Float64Array ? new Float64Array(before * n * after) : floats32(before * n * after)
  let run = n > 0
  for (let j = 1; j < n && run; j++) run = by.d[j] === by.d[0] + j
  if (run && by.d[0] >= 0) { for (let i = 0; i < before; i++) { const from = (i * a.s[k] + by.d[0]) * after; for (let q = 0, to = i * n * after; q < n * after; q++) d[to + q] = a.d[from + q] } }
  else for (let i = 0; i < before; i++) for (let j = 0; j < n; j++) for (let q = 0, from = (i * a.s[k] + axisOf(by.d[j], a.s[k])) * after, to = (i * n + j) * after; q < after; q++) d[to + q] = a.d[from + q]
  return { s: [...a.s.slice(0, k), ...by.s, ...a.s.slice(k + 1)], d }
}
// The same to seven digits, and several times faster than Math.tanh
const tanh = (x: number) => (Math.abs(x) < 1e-3 ? x - (x * x * x) / 3 : 1 - 2 / (Math.exp(2 * x) + 1))
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x < 0 ? -y : y }
const whole = (v: number[]): Tensor => ({ s: [v.length], d: Float64Array.from(v) })

type Op = (x: (Tensor | undefined)[], a: Record<string, Attr>, n: Node) => Tensor | Tensor[]
const one = (f: (x: number, a: Record<string, Attr>) => number): Op => ([x], a) => each(x!, (v) => f(v, a)), two = (f: (x: number, y: number) => number): Op => ([x, y]) => pair(x!, y!, f)
const many = (f: (x: number, y: number) => number): Op => (x) => x.reduce((a, b) => pair(a!, b!, f))!
const list = (t: Tensor | undefined, a?: Attr) => (t ? [...t.d] : a?.ints)
const over = (start: number, f: (x: number, y: number) => number, end?: (x: number, n: number) => number): Op => ([x, axes], a) => reduce(x!, list(axes, a.axes), a.keepdims?.i !== 0, start, f, end)
const shaped = (x: Tensor, s: number[]): Tensor => { if (size(s) !== x.d.length) throw new Error(`Cannot reshape [${x.s}] to [${s}]`); return { s, d: x.d } }
const OPS: Record<string, Op> = {
  Add: ([x, y]) => pair(x!, y!, null, addRow), Sub: two((x, y) => x - y), Mul: ([x, y]) => pair(x!, y!, null, mulRow), Div: ([x, y]) => pair(x!, y!, x!.d instanceof Float64Array ? (a, b) => Math.trunc(a / b) : (a, b) => a / b), Pow: two((x, y) => x ** y), Mod: two((x, y) => x - y * Math.floor(x / y)),
  Max: many(Math.max), Min: many(Math.min), Greater: two((x, y) => +(x > y)), GreaterOrEqual: two((x, y) => +(x >= y)), Less: two((x, y) => +(x < y)), LessOrEqual: two((x, y) => +(x <= y)), Equal: two((x, y) => +(x === y)), And: two((x, y) => +(!!x && !!y)), Or: two((x, y) => +(!!x || !!y)), Not: one((x) => +!x),
  Tanh: ([x]) => { const out = make(x!.s), a = x!.d, o = out.d; if (!quick.tanh?.(o, a)) for (let i = 0; i < a.length; i++) o[i] = tanh(a[i]); return out }, Relu: one((x) => (x > 0 ? x : 0)), Sigmoid: one((x) => 1 / (1 + Math.exp(-x))), Exp: one(Math.exp), Log: one(Math.log), Sqrt: one(Math.sqrt), Abs: one(Math.abs), Neg: one((x) => -x), Reciprocal: one((x) => 1 / x), Sin: one(Math.sin), Cos: one(Math.cos), Floor: one(Math.floor), Ceil: one(Math.ceil), Sign: one(Math.sign), Erf: one(erf),
  Atan: one(Math.atan), Softplus: one((x) => Math.log1p(Math.exp(x))), LeakyRelu: one((x, a) => (x < 0 ? x * (a.alpha?.f ?? 0.01) : x)), Elu: one((x, a) => (x < 0 ? (a.alpha?.f ?? 1) * Math.expm1(x) : x)), HardSwish: one((x) => x * Math.min(1, Math.max(0, x / 6 + 0.5))),
  Gelu: one((x, a) => (a.approximate?.s === "tanh" ? 0.5 * x * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (x + 0.044715 * x ** 3))) : 0.5 * x * (1 + erf(x / Math.SQRT2)))),
  Identity: ([x]) => x!, Dropout: ([x]) => x!, Cast: ([x], a) => ({ s: x!.s, d: a.to?.i === 7 || a.to?.i === 6 ? Float64Array.from(x!.d, Math.trunc) : a.to?.i === 9 ? Float32Array.from(x!.d, (v) => +!!v) : Float32Array.from(x!.d) }),
  Clip: ([x, low, high], a) => { const l = low?.d[0] ?? a.min?.f ?? -Infinity, h = high?.d[0] ?? a.max?.f ?? Infinity; return each(x!, (v) => Math.min(h, Math.max(l, v))) },
  MatMul: ([x, y]) => times(x!, y!),
  Gemm: ([x, side, c], a) => {
    const y = a.transB?.i ? moved(side!, [1, 0]) : side
    let out = times(a.transA?.i ? moved(x!, [1, 0]) : x!, y!)
    const alpha = a.alpha?.f ?? 1, beta = a.beta?.f ?? 1
    if (alpha !== 1) out = each(out, (v) => v * alpha)
    return c ? pair(out, beta === 1 ? c : each(c, (v) => v * beta), null, addRow) : out
  },
  Softmax: ([x], a) => softmax(x!, a.axis?.i ?? -1, false), LogSoftmax: ([x], a) => softmax(x!, a.axis?.i ?? -1, true),
  LayerNormalization: ([x, scale, bias], a) => {
    const k = axisOf(a.axis?.i ?? -1, x!.s.length), n = size(x!.s.slice(k)), out = make(x!.s), e = a.epsilon?.f ?? 1e-5
    for (let i = 0; i < x!.d.length; i += n) {
      let mean = 0, spread = 0
      for (let j = 0; j < n; j++) mean += x!.d[i + j] / n
      for (let j = 0; j < n; j++) spread += (x!.d[i + j] - mean) ** 2 / n
      for (let j = 0; j < n; j++) out.d[i + j] = ((x!.d[i + j] - mean) / Math.sqrt(spread + e)) * (scale?.d[j] ?? 1) + (bias?.d[j] ?? 0)
    }
    return out
  },
  ReduceSum: ([x, axes], a) => total(x!, list(axes, a.axes), a.keepdims?.i !== 0), ReduceMean: over(0, (x, y) => x + y, (x, n) => x / n), ReduceMax: over(-Infinity, Math.max), ReduceMin: over(Infinity, Math.min), ReduceL2: over(0, (x, y) => x + y * y, Math.sqrt), ReduceProd: over(1, (x, y) => x * y),
  ArgMax: ([x], a) => { const k = axisOf(a.axis?.i ?? 0, x!.s.length), st = steps(x!.s)[k], s = x!.s.map((v, i) => (i === k ? 1 : v)), out: Tensor = { s, d: new Float64Array(size(s)) }, top = make(s); top.d.fill(-Infinity); walk(x!.s, [s], (i, [t]) => { if (x!.d[i] > top.d[t]) { top.d[t] = x!.d[i]; out.d[t] = Math.floor(i / st) % x!.s[k] } }); return a.keepdims?.i === 0 ? { s: s.filter((_, i) => i !== k), d: out.d } : out },
  Concat: (all, a) => {
    const x = all as Tensor[], k = axisOf(a.axis?.i ?? 0, x[0].s.length), s = x[0].s.map((v, i) => (i === k ? x.reduce((sum, t) => sum + t.s[k], 0) : v)), d = x.every((t) => t.d instanceof Float64Array) ? new Float64Array(size(s)) : make(s).d, before = size(s.slice(0, k))
    const long = x.map((t) => t.d.length / before)
    for (let i = 0, at = 0; i < before; i++) for (let j = 0; j < x.length; j++) { const n = long[j], from = i * n, t = x[j].d; if (n > 32) d.set(t.subarray(from, from + n), at); else for (let q = 0; q < n; q++) d[at + q] = t[from + q]; at += n }
    return { s, d }
  },
  Split: ([x, sizes], a, node) => { const k = axisOf(a.axis?.i ?? 0, x!.s.length), n = node.out.length, fits = (v: number[]) => { if (v.some((q) => !(q >= 0)) || v.reduce((p, q) => p + q, 0) !== x!.s[k]) throw new Error("A split does not fit"); return v }, by = fits( list(sizes, a.split) ?? Array.from({ length: n }, (_, i) => Math.min(Math.ceil(x!.s[k] / n), x!.s[k] - i * Math.ceil(x!.s[k] / n)))); let at = 0; return by.map((v) => pick(x!, whole(Array.from({ length: v }, () => at++)), k)) },
  Slice: ([x, from, to, axes, by], a) => {
    let out = x!
    const f = list(from, a.starts)!, t = list(to, a.ends)!, ax = list(axes, a.axes) ?? f.map((_, i) => i), st = list(by) ?? f.map(() => 1)
    if (st.some((v) => !v)) throw new Error("A slice cannot stand still")
    ax.forEach((v, i) => { const k = axisOf(v, x!.s.length), n = x!.s[k], fix = (p: number, low: number, high: number) => Math.min(high, Math.max(low, p < 0 ? p + n : p)), go: number[] = []; if (st[i] > 0) for (let p = fix(f[i], 0, n), e = fix(t[i], 0, n); p < e; p += st[i]) go.push(p); else for (let p = fix(f[i], 0, n - 1), e = fix(t[i], -1, n - 1); p > e; p += st[i]) go.push(p); out = pick(out, whole(go), k) })
    return out
  },
  Gather: ([x, by], a) => pick(x!, by!, a.axis?.i ?? 0),
  Reshape: ([x, to]) => { const s = [...to!.d].map((v, i) => (v === 0 ? x!.s[i] : v)), hole = s.indexOf(-1); if (hole >= 0) { s[hole] = 1; s[hole] = x!.d.length / size(s) } return shaped(x!, s) },
  Flatten: ([x], a) => { const k = axisOf(a.axis?.i ?? 1, x!.s.length); return shaped(x!, [size(x!.s.slice(0, k)), size(x!.s.slice(k))]) },
  Transpose: ([x], a) => moved(x!, a.perm?.ints ?? x!.s.map((_, i) => x!.s.length - 1 - i)),
  Unsqueeze: ([x, axes], a) => { const ax = list(axes, a.axes)!, n = x!.s.length + ax.length, at = ax.map((k) => axisOf(k, n)), rest = [...x!.s]; return shaped(x!, Array.from({ length: n }, (_, k) => (at.includes(k) ? 1 : rest.shift()!))) },
  Squeeze: ([x, axes], a) => { const ax = list(axes, a.axes)?.map((k) => axisOf(k, x!.s.length)); return shaped(x!, x!.s.filter((v, k) => (ax ? !ax.includes(k) : v !== 1))) },
  Expand: ([x, to]) => { const s = shared(x!.s, [...to!.d]), out = make(s); walk(s, [x!.s], (i, [t]) => (out.d[i] = x!.d[t])); return out },
  Where: ([c, x, y]) => { const s = shared(c!.s, x!.s, y!.s), out = x!.d instanceof Float64Array ? { s, d: new Float64Array(size(s)) } : make(s), n = out.d.length, by = [c!, x!, y!].map((t) => (t.d.length === n ? 1 : t.d.length === 1 ? 0 : -1)); if (!by.includes(-1)) { const [t, u, v] = by; for (let i = 0; i < n; i++) out.d[i] = c!.d[i * t] ? x!.d[i * u] : y!.d[i * v]; return out } walk(s, [c!.s, x!.s, y!.s], (i, [t, u, v]) => (out.d[i] = c!.d[t] ? x!.d[u] : y!.d[v])); return out },
  Shape: ([x]) => whole(x!.s), Constant: (_, a) => a.value?.t ?? (a.value_ints ? whole(a.value_ints.ints!) : a.value_int ? { s: [], d: Float64Array.of(a.value_int.i!) } : a.value_floats ? { s: [a.value_floats.floats!.length], d: Float32Array.from(a.value_floats.floats!) } : { s: [], d: Float32Array.of(a.value_float?.f ?? 0) }),
  ConstantOfShape: ([to], a) => { const s = [...to!.d], v = a.value?.t; return { s, d: (v?.d instanceof Float64Array ? new Float64Array(size(s)) : make(s).d).fill(v?.d[0] ?? 0) } },
  Range: ([a, b, c]) => { const n = Math.max(0, Math.ceil((b!.d[0] - a!.d[0]) / c!.d[0])); size([n]); return { s: [n], d: Float64Array.from({ length: n }, (_, i) => a!.d[0] + i * c!.d[0]) } },
}
const PLAIN = new Set(["Tanh", "Relu", "Sigmoid", "Gelu", "Elu", "LeakyRelu", "HardSwish", "Softplus"])

export class Model {
  private nodes: Node[] = []
  private fixed = new Map<string, Tensor>()
  inputs: { name: string; s: number[] }[] = []
  outputs: string[] = []
  numbers = 0 // how many weights
  layers: string[] = [] // what comes out of its activation functions, from first to last
  constructor(file: ArrayBuffer | Uint8Array, limits = LIMITS) {
    const b = file instanceof Uint8Array ? file : new Uint8Array(file)
    made = worked = 0
    if (b.length > limits.bytes) throw new Error(`The file is larger than ${limits.bytes / 1e6} MB`)
    let graph: Uint8Array | undefined
    new Reader(b).each((f, _, bytes) => { if (f === 7) graph = bytes })
    if (!graph) throw new Error("This is not an ONNX file")
    const inputs: typeof this.inputs = []
    new Reader(graph).each((f, _, bytes) => {
      if (f === 1) this.nodes.push(readNode(bytes))
      else if (f === 5) { const [name, t] = readTensor(bytes); this.fixed.set(name, t); if (t.d instanceof Float32Array) this.numbers += t.d.length }
      else if (f === 11 || f === 12) {
        let name = ""
        const s: number[] = []
        new Reader(bytes).each((g, __, i) => { if (g === 1) name = text.decode(i); else if (g === 2) new Reader(i).each((h, _t, j) => { if (h === 1) new Reader(j).each((k, _u, l) => { if (k === 2) new Reader(l).each((_m, _v, dim) => { let v = -1; new Reader(dim).each((n, w) => { if (n === 1) v = w }); s.push(v) }) }) }) })
        if (f === 11) inputs.push({ name, s }); else this.outputs.push(name)
      }
    })
    if (this.nodes.length > MOST.layers) throw new Error("The model has too many layers")
    this.inputs = inputs.filter((i) => !this.fixed.has(i.name))
    if (this.numbers > limits.numbers) throw new Error(`The model has ${this.numbers.toLocaleString("en")} weights; the limit is ${limits.numbers.toLocaleString("en")}`)
    const missing = [...new Set(this.nodes.map((n) => n.op))].filter((op) => !Object.hasOwn(OPS, op))
    if (missing.length) throw new Error(`Not supported yet: ${missing.join(", ")}`)
    // Work that never changes is done once
    const ready = new Set(this.fixed.keys())
    this.nodes = this.nodes.filter((n) => { if (n.op !== "Constant" && !(n.in.length && n.in.every((i) => !i || ready.has(i)))) return true; this.work(n, this.fixed); n.out.forEach((o) => ready.add(o)); return false })
    this.turn()
    this.fixed.forEach((t) => quick.weights?.add(t.d)) // everything else changes from call to call
    this.layers = this.nodes.filter((n) => PLAIN.has(n.op)).map((n) => n.out[0])
  }
  // Tables of weights that are used on their side are turned once, not at every step
  private turn() {
    for (const n of this.nodes) if (n.op === "Gemm" && n.attr.transB?.i && this.fixed.has(n.in[1])) {
      const name = n.in[1] + "/turned"
      if (!this.fixed.has(name)) this.fixed.set(name, moved(this.fixed.get(n.in[1])!, [1, 0]))
      n.in = [n.in[0], name, ...n.in.slice(2)]
      n.attr = { ...n.attr, transB: { i: 0 } }
    }
  }
  private work(n: Node, values: Map<string, Tensor>) {
    const given = n.in.map((i) => (i ? values.get(i) : undefined))
    working(given.reduce((sum, t) => sum + (t ? t.d.length : 0), 0) * 8)
    const got = OPS[n.op](given, n.attr, n), all = Array.isArray(got) ? got : [got]
    for (const t of all) making(t.d.length)
    n.out.forEach((name, i) => { if (all[i]) values.set(name, all[i]) })
  }
  private shelves = new Map<number, Float32Array[]>()
  // Returns every value, by name: the outputs, and all that lies in between. The next run writes over them, so copy what you keep
  run(inputs: Tensor[]) {
    const values = new Map(this.fixed)
    this.inputs.forEach((i, k) => values.set(i.name, inputs[k]))
    const rows = inputs[0].s[0]
    if (!this.shelves.has(rows)) { if (this.shelves.size > 8) this.shelves.clear(); this.shelves.set(rows, []) }
    shelf = this.shelves.get(rows)
    taken = made = worked = 0
    try { for (const n of this.nodes) this.work(n, values) } finally { shelf = undefined }
    return values
  }
}
