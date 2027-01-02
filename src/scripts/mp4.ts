// Writes an MP4 file around pictures that the browser has already packed (H.264). One picture track, no sound
export type Packed = { data: Uint8Array; key: boolean; at: number } // at: which picture it is. They can come in another order
const text = new TextEncoder()
function join(parts: Uint8Array[]) { const all = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length } return all }
const n32 = (...v: number[]) => { const b = new DataView(new ArrayBuffer(v.length * 4)); v.forEach((x, i) => b.setUint32(i * 4, x >>> 0)); return new Uint8Array(b.buffer) }
const n16 = (...v: number[]) => { const b = new DataView(new ArrayBuffer(v.length * 2)); v.forEach((x, i) => b.setUint16(i * 2, x)); return new Uint8Array(b.buffer) }
const box = (name: string, ...parts: Uint8Array[]) => { const inside = join(parts); return join([n32(inside.length + 8), text.encode(name), inside]) }
const STRAIGHT = n32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000) // not turned

export function mp4(all: Packed[], setup: Uint8Array, width: number, height: number, fps: number) {
  const each = 512, scale = fps * each, long = all.length * each, shifts = all.map((p, i) => (p.at - i) * each)
  const table = (at: number) => box("stbl",
    box("stsd", n32(0, 1), box("avc1", n32(0), n16(0, 1), new Uint8Array(16), n16(width, height), n32(0x480000, 0x480000, 0), n16(1), new Uint8Array(32), n16(24, 0xffff), box("avcC", setup), box("colr", text.encode("nclx"), n16(1, 1, 1), new Uint8Array(1)))),
    box("stts", n32(0, 1, all.length, each)),
    ...(shifts.some(Boolean) ? [box("ctts", n32(0x1000000, all.length, ...shifts.flatMap((s) => [1, s])))] : []),
    box("stss", n32(0, all.filter((p) => p.key).length, ...all.flatMap((p, i) => (p.key ? [i + 1] : [])))),
    box("stsc", n32(0, 1, 1, all.length, 1)),
    box("stsz", n32(0, 0, all.length, ...all.map((p) => p.data.length))),
    box("stco", n32(0, 1, at)))
  const head = (at: number) => box("moov",
    box("mvhd", n32(0, 0, 0, scale, long, 0x10000), n16(0x100, 0), n32(0, 0), STRAIGHT, new Uint8Array(24), n32(2)),
    box("trak",
      box("tkhd", n32(3, 0, 0, 1, 0, long, 0, 0), n16(0, 0, 0, 0), STRAIGHT, n32(width * 65536, height * 65536)),
      box("mdia",
        box("mdhd", n32(0, 0, 0, scale, long), n16(0x55c4, 0)),
        box("hdlr", n32(0, 0), text.encode("vide"), new Uint8Array(12), text.encode("Flock Lab\0")),
        box("minf", box("vmhd", n32(1, 0, 0)), box("dinf", box("dref", n32(0, 1), box("url ", n32(1)))), table(at)))))
  const kind = box("ftyp", text.encode("isom"), n32(512), text.encode("isomiso2avc1mp41")), before = kind.length + head(0).length + 8, size = all.reduce((a, p) => a + p.data.length, 0)
  return new Blob([kind, head(before), n32(size + 8), text.encode("mdat"), ...all.map((p) => p.data)] as BlobPart[], { type: "video/mp4" })
}
