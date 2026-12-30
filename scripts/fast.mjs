// Makes src/scripts/fast.ts: one layer of a neural network in WebAssembly, eight neurons at a time.
// Run it with "node scripts/fast.mjs". The birds' networks (hunt-sim.ts) use it where the browser can.
import fs from "node:fs"

const uint = (n) => { const out = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; out.push(b) } while (n); return out }
const int = (n) => { const out = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) return [...out, b]; out.push(b | 128) } }
const list = (items) => [...uint(items.length), ...items.flat()], section = (id, body) => [id, ...uint(body.length), ...body]
const I32 = 0x7f, V128 = 0x7b
const get = (i) => [0x20, i], set = (i) => [0x21, i], num = (n) => [0x41, ...int(n)], add = 0x6a, wide = (op) => [0xfd, ...uint(op)]
const load = (offset) => [...wide(0), 2, ...uint(offset)], store = (offset) => [...wide(11), 2, ...uint(offset)], splat = [...wide(9), 2, 0]
const plus = wide(0xe4), times = wide(0xe6), over = wide(0xe7), least = wide(0xe8), most = wide(0xe9)
const all = (v) => { const f = new Uint8Array(new Float32Array([v, v, v, v]).buffer); return [...wide(12), ...f] }

// tanh of four numbers: x P(x²) / Q(x²), right to 0.000001
const P = [-2.76076847742355e-16, 2.00018790482477e-13, -8.60467152213735e-11, 5.12229709037114e-8, 1.48572235717979e-5, 6.37261928875436e-4, 4.89352455891786e-3]
const Q = [1.19825839466702e-6, 1.18534705686654e-4, 2.268434632439e-3, 4.89352518554385e-3]
const poly = (c) => [...all(c[0]), ...c.slice(1).flatMap((v) => [...get(1), ...times, ...all(v), ...plus])]
const tanh = [...uint(1), 1, V128, // local 1: x²
  ...get(0), ...all(-7.9), ...most, ...all(7.9), ...least, ...set(0), ...get(0), ...get(0), ...times, ...set(1),
  ...get(0), ...poly(P), ...times, ...poly(Q), ...over, 0x0b]

// layer(w, x, y, m, n, bend): y = tanh(bias + w x). For every eight neurons w holds their biases, then their weights for each input
const [w, x, y, m, n, bend, p, end, a, b, v] = Array.from({ length: 11 }, (_, i) => i)
const layer = [...uint(2), 2, I32, 3, V128,
  ...get(x), ...get(m), ...num(2), 0x74, add, ...set(end),
  0x03, 0x40, // for every eight neurons
  ...get(w), ...load(0), ...set(a), ...get(w), ...load(16), ...set(b), ...get(w), ...num(32), add, ...set(w), ...get(x), ...set(p),
  0x03, 0x40, // for every input
  ...get(p), ...splat, ...set(v),
  ...get(a), ...get(v), ...get(w), ...load(0), ...times, ...plus, ...set(a),
  ...get(b), ...get(v), ...get(w), ...load(16), ...times, ...plus, ...set(b),
  ...get(w), ...num(32), add, ...set(w), ...get(p), ...num(4), add, 0x22, p, ...get(end), 0x49, 0x0d, 0, 0x0b,
  ...get(bend), 0x04, 0x40, ...get(a), 0x10, 0, ...set(a), ...get(b), 0x10, 0, ...set(b), 0x0b,
  ...get(y), ...get(a), ...store(0), ...get(y), ...get(b), ...store(16), ...get(y), ...num(32), add, ...set(y),
  ...get(n), ...num(8), 0x6b, 0x22, n, ...num(0), 0x4a, 0x0d, 0, 0x0b, 0x0b]

const name = (s) => list([...Buffer.from(s)].map((c) => [c]))
const bytes = Uint8Array.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
  ...section(1, list([[0x60, 1, V128, 1, V128], [0x60, 6, I32, I32, I32, I32, I32, I32, 0]])),
  ...section(3, list([[0], [1]])),
  ...section(5, list([[0, 5]])), // 5 pages of 64 kB
  ...section(7, list([[...name("memory"), 2, 0], [...name("layer"), 0, 1]])),
  ...section(10, list([tanh, layer].map((code) => [...uint(code.length), ...code])))])
new WebAssembly.Module(bytes)
fs.writeFileSync("src/scripts/fast.ts", `// Made by scripts/fast.mjs, where it can be read and changed: one layer of a neural network, eight neurons at a time
const code = "${Buffer.from(bytes).toString("base64")}"
type Fast = { memory: WebAssembly.Memory; layer(w: number, x: number, y: number, m: number, n: number, bend: number): void }
// Browsers from before 2023 may not know it
export const fast = (() => { try { return new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(code), (c) => c.charCodeAt(0)))).exports as unknown as Fast } catch { return undefined } })()
`)
console.log(`src/scripts/fast.ts: ${bytes.length} bytes`)
