// Writes a trained network as an ONNX file, and a folder of files as a zip
import { SAYS, SEES, WIDE, type Plan } from "./trainer"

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
    const n = sizes[k], stored = k ? n : WIDE[p.side], end = k === 2 ? (p.side === "prey" ? "raw" : "action") : `sum${k}`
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
