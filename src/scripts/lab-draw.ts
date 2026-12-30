// Drawing for the lab: colours that follow the theme, and one kind of chart for everything
export const C = { ink: "", soft: "", line: "", rule: "", red: "", blue: "", sheet: "", mute: "" }
export const el = (tag: string, text = "", cls = "") => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e }
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const mean = (v: ArrayLike<number>) => { let s = 0; for (let i = 0; i < v.length; i++) s += v[i]; return v.length ? s / v.length : 0 }
export const says = (e: string | HTMLElement, text: string) => { const n = typeof e === "string" ? $(e) : e; if (n.textContent !== text) n.textContent = text }
let font = "", unit = 1
export function colours() {
  const s = getComputedStyle(document.body)
  for (const k of Object.keys(C) as (keyof typeof C)[]) C[k] = s.getPropertyValue(`--${k}`).trim()
  font = s.fontFamily
  unit = (parseFloat(getComputedStyle(document.documentElement).fontSize) / 16) * 1.08 // charts grow with the text of the page
}
export const write = (g: CanvasRenderingContext2D, text: string, x: number, y: number, align: CanvasTextAlign = "left", colour = C.soft, size = 11, weight = 500) => { g.font = `${weight} ${size}px ${font}`; g.textAlign = align; g.fillStyle = colour; g.fillText(text, x, y) }
export function sheet(c: HTMLCanvasElement, u = unit) {
  const r = Math.min(2, devicePixelRatio || 1), W = Math.round(c.clientWidth * r), H = Math.round(c.clientHeight * r)
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
  const g = c.getContext("2d")!
  g.setTransform(r * u, 0, 0, r * u, 0, 0)
  g.clearRect(0, 0, W, H)
  g.globalAlpha = 1
  return { g, w: c.clientWidth / u, h: c.clientHeight / u }
}

// A chart is a function that paints. It paints again when the pointer moves over it, the theme changes or the window does
type Point = { x: number; y: number }
type Paint = (g: CanvasRenderingContext2D, w: number, h: number, at?: Point) => void
const kept = new Map<HTMLCanvasElement, Paint>(), over = new Map<HTMLCanvasElement, Point>()
const run = (c: HTMLCanvasElement) => { if (!c.clientWidth) return; const { g, w, h } = sheet(c); kept.get(c)!(g, w, h, over.get(c)) }
export function chart(where: string | HTMLCanvasElement, paint: Paint) {
  const c = typeof where === "string" ? $<HTMLCanvasElement>(where) : where
  if (!kept.has(c)) {
    for (const old of kept.keys()) if (!old.isConnected) { kept.delete(old); over.delete(old) }
    c.addEventListener("pointermove", (e) => { over.set(c, { x: e.offsetX / unit, y: e.offsetY / unit }); run(c) })
    c.addEventListener("pointerleave", () => { over.delete(c); run(c) })
  }
  kept.set(c, paint)
  run(c)
}
export const repaint = () => { for (const c of kept.keys()) run(c) }

export type Line = { name: string; colour: string; at: [number, number][]; dash?: boolean; fill?: boolean }
type Axes = { lines: Line[]; x: [number, number]; y: [number, number]; xs: (v: number) => string; ys: (v: number) => string; mark?: { v: number; name: string }; ticks?: number[]; zero?: boolean }
const value = (l: Line, x: number) => { const p = l.at; if (!p.length) return undefined; let k = p.findIndex((q) => q[0] >= x); if (k < 0) k = p.length - 1; const a = p[Math.max(0, k - 1)], b = p[k], d = b[0] - a[0]; return d ? a[1] + (b[1] - a[1]) * clamp((x - a[0]) / d, 0, 1) : b[1] }
export function lines(where: string | HTMLCanvasElement, o: () => Axes) {
  chart(where, (g, w, h, at) => {
    const { lines: all, x: [x0, x1], y: [y0, y1], xs, ys, mark, ticks = [x0, (x0 + x1) / 2, x1], zero } = o()
    const L = 34, top = 16, b = h - 17, R = w - 6, X = (v: number) => L + ((v - x0) / (x1 - x0)) * (R - L), Y = (v: number) => b - ((v - y0) / (y1 - y0)) * (b - top)
    g.lineWidth = 1
    g.strokeStyle = C.rule
    for (const v of zero ? [y0, 0, y1] : [y0, (y0 + y1) / 2, y1]) { const y = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); write(g, ys(v), L - 6, y + 4, "right") }
    g.strokeStyle = C.line; g.beginPath(); g.moveTo(L, Math.round(Y(zero ? 0 : y0)) + 0.5); g.lineTo(R, Math.round(Y(zero ? 0 : y0)) + 0.5); g.stroke()
    for (const t of ticks) write(g, xs(t), X(t), h - 3, t === x0 ? "left" : t === x1 ? "right" : "center")
    if (mark) { g.setLineDash([4, 4]); g.strokeStyle = C.soft; g.beginPath(); g.moveTo(L, Y(mark.v)); g.lineTo(R, Y(mark.v)); g.stroke(); g.setLineDash([]) }
    g.lineJoin = "round"
    for (const l of all) {
      if (!l.at.length) continue
      const go = () => { g.beginPath(); l.at.forEach(([x, y]) => g.lineTo(X(x), Y(clamp(y, y0, y1)))) }
      if (l.fill) { go(); g.lineTo(X(l.at.at(-1)![0]), b); g.lineTo(X(l.at[0][0]), b); g.fillStyle = l.colour; g.globalAlpha = 0.12; g.fill(); g.globalAlpha = 1 }
      go(); g.strokeStyle = l.colour; g.lineWidth = 2; if (l.dash) g.setLineDash([6, 4]); g.stroke(); g.setLineDash([])
    }
    // Its name stands on top of the lines, on a piece of paper of its own
    if (mark && !at) { write(g, mark.name, R, Y(mark.v) - 5, "right"); const wide = g.measureText(mark.name).width; g.fillStyle = C.sheet; g.fillRect(R - wide - 4, Y(mark.v) - 16, wide + 4, 14); write(g, mark.name, R, Y(mark.v) - 5, "right") }
    if (!at || at.x < L - 4) return
    const x = clamp(x0 + ((at.x - L) / (R - L)) * (x1 - x0), x0, Math.max(x0, ...all.map((l) => l.at.at(-1)?.[0] ?? x0)))
    g.strokeStyle = C.soft; g.lineWidth = 1; g.beginPath(); g.moveTo(X(x), top); g.lineTo(X(x), b); g.stroke()
    const text = [xs(x)]
    for (const l of all) { const v = value(l, x); if (v === undefined) continue; g.fillStyle = l.colour; g.strokeStyle = C.sheet; g.lineWidth = 2; g.beginPath(); g.arc(X(x), Y(clamp(v, y0, y1)), 4.5, 0, 7); g.fill(); g.stroke(); text.push(all.length > 1 ? `${l.name} ${ys(v)}` : ys(v)) }
    write(g, text.join("   "), clamp(X(x), L + 60, R - 60), 10, "center", C.ink, 11, 650)
  })
}
export type Bar = { name: string; v: number; colour: string; text: string }
export function columns(where: string, get: () => Bar[]) {
  chart(where, (g, w, h, at) => {
    const all = get(), b = h - 17, cw = w / all.length, most = Math.max(1e-6, ...all.map((a) => a.v)), here = at ? Math.floor(at.x / cw) : -1
    all.forEach((a, k) => { const t = (a.v / most) * (b - 16), x = k * cw + 2, r = Math.min(4, t); g.globalAlpha = here < 0 || here === k ? 1 : 0.4; g.fillStyle = a.colour; g.beginPath(); g.roundRect(x, b - t, cw - 4, t, [r, r, 0, 0]); g.fill(); g.globalAlpha = 1; write(g, a.text, (k + 0.5) * cw, b - t - 4, "center", C.ink, 11, 650); write(g, a.name, (k + 0.5) * cw, h - 3, "center") })
    g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, b + 0.5); g.lineTo(w, b + 0.5); g.stroke()
  })
}
// Results next to each other on one line
export function dots(id: string, all: { v: number; name: string; big?: boolean }[], colour: () => string, mark?: { v: number; name: string }) {
  $(id).hidden = false
  chart(id, (g, w, h, at) => {
    const v = [...all.map((a) => a.v), ...(mark ? [mark.v] : [])], low = Math.max(0, Math.floor(Math.min(...v) / 10) * 10 - 10), high = Math.ceil(Math.max(...v) / 10) * 10 + 10, b = h - 17, X = (x: number) => 8 + ((x - low) / (high - low)) * (w - 16)
    g.strokeStyle = C.line; g.beginPath(); g.moveTo(0, b + 0.5); g.lineTo(w, b + 0.5); g.stroke(); write(g, String(low), 0, h - 3); write(g, String(high), w, h - 3, "right")
    if (mark) { const x = X(mark.v); g.setLineDash([4, 4]); g.strokeStyle = C.soft; g.beginPath(); g.moveTo(x, 15); g.lineTo(x, b); g.stroke(); g.setLineDash([]); if (!at) write(g, mark.name, x, 11, x > w * 0.7 ? "right" : x < w * 0.3 ? "left" : "center") }
    for (const a of [...all].sort((x, y) => +!!x.big - +!!y.big)) { g.globalAlpha = a.big ? 1 : 0.5; g.fillStyle = a.big ? colour() : C.ink; g.beginPath(); g.arc(X(a.v), b - 14, a.big ? 7 : 5, 0, 7); g.fill(); g.globalAlpha = 1; if (a.big && !at) write(g, a.name, clamp(X(a.v), 30, w - 30), b - 27, "center", C.ink, 12, 650) }
    if (at) { const a = all.reduce((p, q) => (Math.abs(X(q.v) - at.x) < Math.abs(X(p.v) - at.x) ? q : p)); write(g, `${a.name}: ${a.v.toFixed(1)}`, clamp(X(a.v), 60, w - 60), 11, "center", C.ink, 11, 650) }
  })
}
export function dart(g: CanvasRenderingContext2D, x: number, y: number, a: number, s: number) { const c = Math.cos(a) * s, d = -Math.sin(a) * s; g.moveTo(x + c, y + d); g.lineTo(x - c * 0.8 - d * 0.55, y - d * 0.8 + c * 0.55); g.lineTo(x - c * 0.4, y - d * 0.4); g.lineTo(x - c * 0.8 + d * 0.55, y - d * 0.8 - c * 0.55); g.closePath() }
