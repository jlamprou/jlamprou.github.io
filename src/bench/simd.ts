// The loops that training spends its time in, as WebAssembly with SIMD: about thirty times faster than plain
// JavaScript. They are short enough to write out here, so nothing has to be loaded. All lengths are multiples of four
const leb = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...leb(n >>> 7)])
const get = (i: number) => [0x20, i], set = (i: number) => [0x21, i], con = (n: number) => [0x41, n], add = [0x6a], less = [0x49], end = [0x0b], loop = [0x03, 0x40], again = [0x0d, 0]
const load = [0xfd, 0, 2, 0], store = [0xfd, 0x0b, 2, 0], splat = (at: number) => [0xfd, 9, 2, at], plus = [0xfd, 0xe4, 1], times = [0xfd, 0xe6, 1], lane = (k: number) => [0xfd, 0x1f, k], none = [0xfd, 0x0c, ...new Array(16).fill(0)]
const up = (i: number, by: number[]) => [...get(i), ...by, ...add, ...set(i)], sum = (a: number, b: number) => [...get(a), ...get(b), ...add], four = (f: (k: number) => number[]) => [0, 1, 2, 3].flatMap(f), back4 = [...less, ...again, ...end]
// Everything is a place in memory, in bytes. H is the length of a row of W

// mul(y, W, x, xEnd, H): y += x * W, four numbers of x at a time
const mul = [...loop, ...four((k) => [...get(2), ...splat(k * 4), ...set(10 + k)]), ...get(1), ...set(5), ...sum(5, 4), ...set(6), ...sum(6, 4), ...set(7), ...sum(7, 4), ...set(8), ...get(0), ...set(9),
  ...loop, ...get(9), ...get(9), ...load, ...four((k) => [...get(5 + k), ...load, ...get(10 + k), ...times, ...plus]), ...store, ...[5, 6, 7, 8, 9].flatMap((i) => up(i, con(16))), ...get(9), ...sum(0, 4), ...back4,
  ...get(8), ...set(1), ...up(2, con(16)), ...get(2), ...get(3), ...back4]
// outer(G, x, xEnd, d, H, X): G += x * d for four samples at once, whose x are X apart
const outer = [...loop, ...get(1), ...set(6), ...four((k) => [...get(6), ...splat(0), ...set(10 + k), ...up(6, get(5))]), ...get(3), ...set(6), ...sum(6, 4), ...set(7), ...sum(7, 4), ...set(8), ...sum(8, 4), ...set(9),
  ...loop, ...get(0), ...get(0), ...load, ...four((k) => [...get(6 + k), ...load, ...get(10 + k), ...times, ...plus]), ...store, ...[0, 6, 7, 8, 9].flatMap((i) => up(i, con(16))), ...get(6), ...sum(3, 4), ...back4,
  ...up(1, con(4)), ...get(1), ...get(2), ...back4]
// back(b, bEnd, W, d, H): b = W * d
const back = [...loop, ...none, ...set(10), ...get(3), ...set(5), ...loop, ...get(10), ...get(2), ...load, ...get(5), ...load, ...times, ...plus, ...set(10), ...up(2, con(16)), ...up(5, con(16)), ...get(5), ...sum(3, 4), ...back4,
  ...get(0), ...get(10), ...lane(0), ...[1, 2, 3].flatMap((k) => [...get(10), ...lane(k), 0x92]), 0x38, 2, 0, ...up(0, con(4)), ...get(0), ...get(1), ...back4]

// tanh(y, x, xEnd): a fraction of two polynomials, right to the last digit or two of a float
const f32 = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)], all4 = (v: number) => [0xfd, 0x0c, ...f32(v), ...f32(v), ...f32(v), ...f32(v)], poly = (c: number[]) => c.slice(1).reduce((s, v) => [...s, ...get(11), ...times, ...all4(v), ...plus], all4(c[0]))
const tanh = [...loop, ...get(1), ...load, ...all4(-7.90531110763549805), 0xfd, 0xe9, 1, ...all4(7.90531110763549805), 0xfd, 0xe8, 1, ...set(10), ...get(10), ...get(10), ...times, ...set(11),
  ...get(0), ...poly([-2.76076847742355e-16, 2.00018790482477e-13, -8.60467152213735e-11, 5.12229709037114e-8, 1.48572235717979e-5, 6.37261928875436e-4, 4.89352455891786e-3]), ...get(10), ...times,
  ...poly([1.19825839466702e-6, 1.18534705686654e-4, 2.26843463243900e-3, 4.89352518554385e-3]), 0xfd, 0xe7, 1, ...store, ...up(0, con(16)), ...up(1, con(16)), ...get(1), ...get(2), ...back4]
// slope(y, g, t, tEnd): g * (1 - t * t), what comes back through tanh
const slope = [...loop, ...get(0), ...get(1), ...load, ...all4(1), ...get(2), ...load, ...get(2), ...load, ...times, 0xfd, 0xe5, 1, ...times, ...store, ...[0, 1, 2].flatMap((i) => up(i, con(16))), ...get(2), ...get(3), ...back4]

const list = (l: number[][]) => [...leb(l.length), ...l.flat()], part = (id: number, b: number[]) => [id, ...leb(b.length), ...b], name = (s: string) => [s.length, ...[...s].map((c) => c.charCodeAt(0))]
const body = (code: number[], given: number) => { const b = [2, 10 - given, 0x7f, 4, 0x7b, ...code, ...end]; return [...leb(b.length), ...b] }, type = (n: number) => [0x60, n, ...new Array(n).fill(0x7f), 0]
const file = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...part(1, list([type(5), type(6), type(3), type(4)])), ...part(2, list([[...name("e"), ...name("m"), 2, 0, 1]])), ...part(3, [5, 0, 1, 0, 2, 3]),
  ...part(7, list([[...name("mul"), 0, 0], [...name("outer"), 0, 1], [...name("back"), 0, 2], [...name("tanh"), 0, 3], [...name("slope"), 0, 4]])), ...part(10, list([body(mul, 5), body(outer, 6), body(back, 5), body(tanh, 3), body(slope, 4)]))])

export const fast = () => { try { return WebAssembly.validate(file) } catch { return false } }
export type Simd = ReturnType<typeof simd>
export const within = (memory: WebAssembly.Memory) => new WebAssembly.Instance(new WebAssembly.Module(file), { e: { m: memory } }).exports as Record<"mul" | "outer" | "back" | "tanh" | "slope", (...at: number[]) => void>
export function simd(numbers: number) {
  const memory = new WebAssembly.Memory({ initial: Math.ceil((numbers * 4) / 65536) + 1 }), loops = within(memory)
  let at = 16
  return { mul: loops.mul, outer: loops.outer, back: loops.back, tanh: loops.tanh, room: (n: number) => { const r = new Float32Array(memory.buffer, at, n); at += Math.ceil(n / 4) * 16; return r } }
}
