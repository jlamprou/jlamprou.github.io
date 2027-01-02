import { $, C, says } from "./lab-draw"
import { daylight } from "./daylight"
import { Feathers, fit, spot, type Moment } from "./lab-feathers"
import { dry, ink, paper, type Colours, type Sheet } from "./lab-paper"
import { paints } from "./lab-sky"
import { mp4, type Packed } from "./mp4"
import { scenery } from "./sky"
import { handStamper, Stamps } from "./stamps"
// A few seconds of the match as a video file. The lab remembers every moment, so nobody has to press a button beforehand:
// the best seconds are found afterwards, drawn again in full size, and packed right here. Nothing is sent anywhere

const FPS = 30, LONG = 12, STEPS = 20 // pictures a second, seconds, and decisions a second
type Part = "best" | "last" | "all"
export type Reel = {
  from: number; till: number // the steps that are still known
  catches: { step: number }[]
  moment(step: number): Moment; time(step: number): number // in seconds
  names: [string, string] // falcon, birds
  mine: boolean
  sky?: () => Promise<ImageBitmap | undefined> // in the sky of the website, or on paper
}
// Which steps to show, and how many of them in a second
function choose(part: Part, { from, till, catches }: Reel): { from: number; till: number; rate: number } {
  const long = LONG * STEPS
  if (part === "all") return { from, till, rate: Math.max(STEPS, (till - from) / 15) }
  if (till - from <= long || part === "last") return { from: Math.max(from, till - long), till, rate: STEPS }
  // The twelve seconds with the most catches, with a moment before the first of them
  const all = catches.map((c) => c.step).filter((s) => s > from && s <= till)
  let best = till - long, most = -1
  for (const s of all) { const a = Math.max(from, Math.min(till - long, s - 24)), n = all.filter((q) => q > a && q <= a + long - 16).length; if (n > most) { most = n; best = a } }
  return { from: best, till: best + long, rate: STEPS }
}

async function make(reel: Reel, part: Part, tick: (share: number) => void, signal: AbortSignal): Promise<Blob> {
  const { from, till, rate } = choose(part, reel), many = Math.max(FPS, Math.round(((till - from) / rate) * FPS)), tall = innerHeight > innerWidth * 1.05, [w, h] = tall ? [1080, 1920] : [1920, 1080], k = Math.min(w, h) / 1080
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = canvas.getContext("2d", { alpha: false })!, back = await reel.sky?.(), dark = daylight.dark()
  const under = document.createElement("canvas"), sheet = paper(under), birds = document.createElement("canvas"), feathers = new Feathers(new Stamps()), stamp = handStamper(birds, false)
  if (!sheet) throw new Error("This browser cannot draw the clip")
  // The sky fills the picture. What does not fit is cut off on both sides
  const cover = back ? Math.max(w / back.width, h / back.height) : 1, [bw, bh] = back ? [back.width * cover, back.height * cover] : [w, h], light: [number, number] = [(scenery.light[0] * bw - (bw - w) / 2) / w, (scenery.light[1] * bh - (bh - h)) / h]
  const first = reel.moment(from), flat = fit(w, h, first, (tall ? 190 : 104) * k, (tall ? 190 : 84) * k), colours: Colours = { ...C }, wash = paints()
  const write = (s: string, x: number, y: number, size: number, weight: number, align: CanvasTextAlign, colour: string) => { g.font = `${weight} ${size * k}px Archivo, sans-serif`; g.textAlign = align; g.fillStyle = colour; const room = g.measureText(s).width; g.fillText(s, x, y, room > w * 0.7 ? w * 0.7 : undefined); return Math.min(room, w * 0.7) }
  const edge = [-9, -9, w + 9, h + 9] as Sheet["edge"]
  let begins: [number, number] | undefined, last: Sheet | undefined = undefined as Sheet | undefined

  function draw(n: number) {
    const t = n / FPS, step = Math.min(till, from + t * rate), m = reel.moment(step)
    // In the sky it begins as a drawing, and is painted over while they fly
    const front = back ? Math.min(1, Math.max(0, (t - 0.7) / 1.5)) : 0
    if (back) {
      g.drawImage(back, (w - bw) / 2, h - bh, bw, bh) // the land stays at the bottom
      feathers.draw(m, flat, { width: w, height: h, ratio: 1.4 * k, now: (step / STEPS) * 1000 + 5000, dt: 1 / FPS, look: scenery.look, dark, light, mine: reel.mine })
      stamp(feathers.stamps)
      g.drawImage(birds, 0, 0)
    }
    if (front < 1) {
      if (!begins || !front) begins = [m.falcon.x, m.falcon.y]
      const s: Sheet = { width: w, height: h, ratio: 1.6 * k, edge, place: flat, world: [m.width, m.height], fine: 0.1 * Math.max(1, Math.round(m.width / 2.4)), lift: 0, spread: 1, front, from: spot(flat, ...begins), ...wash }
      last = s
      sheet!(s, colours)
      g.drawImage(under, 0, 0)
      ink(g, m, flat, colours, 1.6 * k, s, reel.mine)
    }
    // What happened, in the words of the lab. They change their colour when the paint comes to them
    const x = 44 * k, low = h - 36 * k, high = 104 * k, so = reel.catches.filter((c) => c.step <= step && c.step > 0).length, sec = Math.floor(reel.time(step) + 1e-6), air = dark ? "#ffffff" : "#1d1330"
    const words = (s: string, x: number, y: number, size: number, weight: number, align: CanvasTextAlign, onPaper: string, inSky: string) => {
      const still = front < 1 && last ? dry(last, x + (align === "right" ? -1 : 1) * 120 * k, y) : 0
      let wide = 0
      for (const [colour, a] of [[onPaper, still], [inSky, 1 - still]] as const) if (a) { g.globalAlpha = a; wide = write(s, x, y, size, weight, align, colour) }
      g.globalAlpha = 1
      return wide
    }
    const wide = words(String(so), x, high, 84, 800, "left", colours.red, "#ff6a4d")
    words(`caught in ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`, x + wide + 18 * k, high, 36, 600, "left", colours.ink, air)
    // Below there is land, which is dark at any time of the day
    words(`${reel.names[0]} against ${reel.names[1]}`, x, tall ? low - 56 * k : low, 38, 700, "left", colours.ink, "#ffffff")
    words("Flock Lab, jlamprou.github.io/play/lab", tall ? x : w - x, low, 32, 500, tall ? "left" : "right", colours.soft, "#ffffffdd")
  }
  const breathe = () => new Promise((r) => setTimeout(r)), stop = () => { if (signal.aborted) throw new DOMException("stopped", "AbortError") }

  // Packed by the browser as fast as it can
  const base = { width: w, height: h, bitrate: 11e6, framerate: FPS, avc: { format: "avc" as const } }
  let setup: VideoEncoderConfig | undefined
  if ("VideoEncoder" in window) for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.420028"]) { const c = { ...base, codec }; if (await VideoEncoder.isConfigSupported(c).then((r) => r.supported, () => false)) { setup = c; break } }
  if (setup) {
    const packed: Packed[] = []
    let about: Uint8Array | undefined, wrong: unknown
    const encoder = new VideoEncoder({
      output(chunk, meta) {
        const data = new Uint8Array(chunk.byteLength), d = meta?.decoderConfig?.description
        chunk.copyTo(data)
        if (d) about = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array((d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength) as ArrayBuffer)
        packed.push({ data, key: chunk.type === "key", at: Math.round((chunk.timestamp * FPS) / 1e6) })
      },
      error: (e) => { wrong = e },
    })
    try {
      encoder.configure(setup)
      for (let n = 0; n < many && !wrong; n++) {
        draw(n)
        const frame = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
        encoder.encode(frame, { keyFrame: n % 60 === 0 })
        frame.close()
        tick((n + 1) / many)
        await breathe()
        while (encoder.encodeQueueSize > 4 && !wrong) { await new Promise((r) => setTimeout(r, 4)); stop() }
        stop()
      }
      if (!wrong) await encoder.flush()
    } catch (e) { if (signal.aborted) throw e; wrong = e } finally { if (encoder.state !== "closed") encoder.close() }
    if (!wrong && about && packed.length === many) { back?.close(); return mp4(packed, about, w, h, FPS) }
  }
  // Or recorded while it plays, in browsers that cannot do that
  const type = ["video/mp4;codecs=avc1.640028", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => "MediaRecorder" in window && MediaRecorder.isTypeSupported(t))
  if (!type || !canvas.captureStream) throw new Error("This browser cannot make videos")
  const recorder = new MediaRecorder(canvas.captureStream(FPS), { mimeType: type, videoBitsPerSecond: 11e6 }), parts: Blob[] = [], over = new Promise((done) => (recorder.onstop = done))
  recorder.ondataavailable = (e) => parts.push(e.data)
  draw(0); recorder.start()
  const began = performance.now()
  for (let n = 0; n < many; ) { await new Promise((r) => requestAnimationFrame(r)); if (signal.aborted) recorder.stop(); stop(); n = Math.floor(((performance.now() - began) / 1000) * FPS); draw(Math.min(many - 1, n)); tick(Math.min(1, n / many)) }
  recorder.stop(); await over; back?.close()
  return new Blob(parts, { type: type.split(";")[0] })
}

// The window with the finished clip
export function startClip(get: () => Reel, closed: () => void) {
  const box = $<HTMLDialogElement>("clip"), film = $<HTMLVideoElement>("clip-film"), save = $<HTMLAnchorElement>("clip-save"), share = $<HTMLButtonElement>("clip-share"), parts = [...box.querySelectorAll<HTMLInputElement>("[name=clip-part]")]
  let work: AbortController | undefined, reel: Reel | undefined, url = "", file: File | undefined
  const clear = () => { work?.abort(); work = undefined; film.removeAttribute("src"); film.load(); if (url) URL.revokeObjectURL(url); url = ""; file = undefined }
  async function run() {
    clear()
    const mine = (work = new AbortController()), part = parts.find((p) => p.checked)!.value as Part
    box.classList.add("making"); save.removeAttribute("href"); save.setAttribute("aria-disabled", "true"); share.disabled = true
    box.style.setProperty("--done", "0"); says("clip-say", "Drawing it in full size…")
    try {
      const blob = await make(reel!, part, (v) => { box.style.setProperty("--done", String(v)); box.setAttribute("aria-busy", "true") }, mine.signal), end = blob.type.includes("mp4") ? "mp4" : "webm"
      if (work !== mine) return
      const n = reel!.catches.length, name = `flock-lab-${reel!.names[0]}-against-${reel!.names[1]}-${n}.${end}`.toLowerCase().replace(/[^a-z0-9.]+/g, "-")
      file = new File([blob], name, { type: blob.type })
      url = URL.createObjectURL(file)
      film.src = url; film.play().catch(() => {})
      save.href = url; save.download = name; save.removeAttribute("aria-disabled")
      share.disabled = false; share.hidden = !navigator.canShare?.({ files: [file] })
      says("clip-say", `${end.toUpperCase()}, ${(blob.size / 1e6).toFixed(1)} MB. It was made in your browser, and nobody else has it.`)
    } catch (e) { if (work === mine) says("clip-say", (e as Error).name === "AbortError" ? "" : `It did not work: ${(e as Error).message}`) }
    if (work === mine) { box.classList.remove("making"); box.removeAttribute("aria-busy") }
  }
  parts.forEach((p) => p.addEventListener("change", run))
  film.addEventListener("click", () => { if (film.paused) void film.play(); else film.pause() })
  share.addEventListener("click", () => { if (file) navigator.share({ files: [file], title: "Flock Lab", text: `${reel!.names[0]} against ${reel!.names[1]} in Flock Lab: https://jlamprou.github.io/play/lab/` }).catch(() => {}) })
  $("clip-close").addEventListener("click", () => box.close())
  box.addEventListener("click", (e) => { if (e.target === box) box.close() })
  box.addEventListener("close", () => { clear(); closed() })
  return { open() { reel = get(); box.classList.toggle("tall", innerHeight > innerWidth * 1.05); box.showModal(); void run() } }
}
