// Writes a network as an ONNX file or as last.pt, and a folder of files as a zip
import { PREDATOR_OBS, PREY_OBS } from "./engine"
import type { Side } from "./play"

// What the buttons say about one side
export type Plan = {
  side: Side
  hidden: [number, number] // neurons in the two layers
  reward: { catch: number; near: number; miss: number; edge: number; friends: number }
  ahead: number // how much the next moment counts, compared with this one
  pace: number // how big a step it learns
  loose: number // how much it tries at first, as a logarithm
  worlds?: string[] // which worlds it practises in. Without any, the official one
}
const SEES = { prey: PREY_OBS, predator: PREDATOR_OBS }, SAYS = { prey: 2, predator: 3 }
// All numbers of a network in one row: the one that acts, the one that guesses how good a moment is, and how freely it tries things.
// Older versions of this page kept them like this, with what it sees filled up to a multiple of four
const wide = (p: Plan) => Math.ceil(SEES[p.side] / 4) * 4, layers = (p: Plan, out: number) => [wide(p), ...p.hidden, out]
const count = (l: number[]) => l.slice(1).reduce((s, h, k) => s + (l[k] + 1) * h, 0)
export const sizes = (p: Plan) => { const acts = count(layers(p, SAYS[p.side])), all = acts + count(layers(p, 1)) + 2; return { acts, all } }
// One that knows nothing yet
export function fresh(p: Plan) {
  const w = new Float32Array(sizes(p).acts), l = layers(p, SAYS[p.side])
  let at = 0
  for (let k = 1; k < l.length; k++) { const n = l[k - 1] * l[k], far = (k === 3 ? 0.01 : 1) / Math.sqrt(l[k - 1]); for (let i = 0; i < n; i++) w[at + i] = (Math.random() * 2 - 1) * far; at += n + l[k] }
  return w
}

const utf8 = new TextEncoder(), join = (all: Uint8Array[]) => { const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0)); let at = 0; for (const a of all) { out.set(a, at); at += a.length } return out }
const varint = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...varint(n >>> 7)])
// Protocol buffers: every field is its number, its length and what is inside
const num = (field: number, n: number) => Uint8Array.from([...varint(field << 3), ...varint(n)])
const put = (field: number, ...inside: (Uint8Array | string)[]) => { const b = join(inside.map((i) => (typeof i === "string" ? utf8.encode(i) : i))); return join([Uint8Array.from([...varint((field << 3) | 2), ...varint(b.length)]), b]) }

export function onnx(p: Plan, w: Float32Array): Uint8Array<ArrayBuffer> {
  const sizes = [SEES[p.side], ...p.hidden, SAYS[p.side]], nodes: Uint8Array[] = [], weights: Uint8Array[] = []
  const node = (kind: string, from: string[], to: string) => nodes.push(put(1, ...from.map((f) => put(1, f)), put(2, to), put(3, `${kind}_${nodes.length}`), put(4, kind)))
  const tensor = (name: string, shape: number[], from: number) => weights.push(put(5, ...shape.map((s) => num(1, s)), num(2, 1), put(8, name), put(9, new Uint8Array(w.slice(from, from + shape.reduce((a, b) => a * b)).buffer))))
  let at = 0, last = "obs"
  sizes.slice(1).forEach((h, k) => {
    const n = sizes[k], stored = k ? n : wide(p), end = k === 2 ? (p.side === "prey" ? "raw" : "action") : `sum${k}`
    tensor(`w${k}`, [n, h], at); tensor(`b${k}`, [h], at + stored * h); at += (stored + 1) * h
    node("Gemm", [last, `w${k}`, `b${k}`], end); last = end
    if (k < 2) node("Tanh", [last], (last = `layer${k}`))
  })
  if (p.side === "prey") { weights.push(...[["low", -1], ["high", 1]].map(([name, v]) => put(5, num(2, 1), put(8, name as string), put(9, new Uint8Array(new Float32Array([v as number]).buffer))))); node("Clip", ["raw", "low", "high"], "action") }
  const value = (field: number, name: string, wide: number) => put(field, put(1, name), put(2, put(1, num(1, 1), put(2, put(1, put(2, "rows")), put(1, num(1, wide))))))
  return join([num(1, 8), put(2, "Flock Lab"), put(7, ...nodes, put(2, "flock"), ...weights, value(11, "obs", sizes[0]), value(12, "action", sizes[3])), put(8, put(1, ""), num(2, 17))])
}

export function zip(files: [string, Uint8Array | string][]): Blob {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1; return n >>> 0 }), at: Uint8Array[] = [], index: Uint8Array[] = []
  const little = (...all: [number, number][]) => Uint8Array.from(all.flatMap(([v, bytes]) => Array.from({ length: bytes }, (_, k) => (v >>> (k * 8)) & 255)))
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  let from = 0
  for (const [path, what] of files) {
    const name = utf8.encode(path), b = typeof what === "string" ? utf8.encode(what) : what
    let c = ~0
    for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8)
    const facts: [number, number][] = [[20, 2], [0x800, 2], [0, 2], [time, 2], [day, 2], [~c >>> 0, 4], [b.length, 4], [b.length, 4], [name.length, 2], [0, 2]]
    index.push(little([0x02014b50, 4], [20, 2], ...facts, [0, 2], [0, 2], [0, 2], [0, 4], [from, 4]), name)
    const part = join([little([0x04034b50, 4], ...facts), name, b])
    at.push(part); from += part.length
  }
  const list = join(index)
  return new Blob([...at, list, little([0x06054b50, 4], [0, 4], [files.length, 2], [files.length, 2], [list.length, 4], [from, 4], [0, 2])] as BlobPart[], { type: "application/zip" })
}

// The same numbers as a last.pt that training goes on from. It is a zip of numpy arrays, which torch.load() in the browser also reads
export async function checkpoint(p: Plan, w: Float32Array): Promise<ArrayBuffer> {
  const files: [string, Uint8Array][] = [], add = (name: string, shape: number[], v: Float32Array) => {
    const about = `{'descr': '<f4', 'fortran_order': False, 'shape': (${shape.join(", ")},), }`, room = 64 - ((about.length + 11) % 64), head = `${about}${" ".repeat(room)}\n`
    files.push([`${name}.npy`, join([Uint8Array.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, head.length & 255, head.length >> 8]), utf8.encode(head), new Uint8Array(v.slice().buffer)])])
  }
  let at = 0
  for (const [who, out] of [["actor", SAYS[p.side]], ["critic", 1]] as const) {
    const l = [SEES[p.side], ...p.hidden, out]
    l.slice(1).forEach((h, k) => {
      const n = l[k], stored = k ? n : wide(p), turned = new Float32Array(h * n) // PyTorch keeps them the other way round
      for (let i = 0; i < n; i++) for (let j = 0; j < h; j++) turned[j * n + i] = w[at + i * h + j]
      add(`${who}/layers.${k * 2}.weight`, [h, n], turned); add(`${who}/layers.${k * 2}.bias`, [h], w.slice(at + stored * h, at + (stored + 1) * h)); at += (stored + 1) * h
    })
  }
  add("spread", [2], w.slice(at, at + 2))
  return zip(files).arrayBuffer()
}
