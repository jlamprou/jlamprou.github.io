import { C, clamp, write } from "./lab-draw"
// A window onto a sky of any size. By default all of it fits, and everything is drawn to scale: a bigger world has more and
// smaller squares, and the numbers at its edges say how large it is. It can be zoomed and moved, or stay with somebody
type Eye = { u: number; X(v: number): number; Y(v: number): number }
const NEAT = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50]
// How far apart the finest lines are, when a unit is this many pixels long
export function finest(u: number) { let k = 3; while (NEAT[k] * u < 11 && k < NEAT.length - 1) k++; while (NEAT[k] * u > 90 && k > 0) k--; return NEAT[k] }
export function camera(c: HTMLCanvasElement, tools: HTMLElement, changed: () => void) {
  let zoom = 1, x = 0, y = 0, stays = false, W = 0, H = 0, fits = 1, u = 1, w = 1, h = 1, moved = 0
  const [closer, further, stay, whole] = [...tools.querySelectorAll("button")]
  // Room for the numbers on the left and below
  const left = () => (w + 26) / 2, top = () => (h - 20) / 2
  const show = () => { further.disabled = zoom === 1; whole.disabled = zoom === 1 && !stays; closer.disabled = zoom >= 24; stay.setAttribute("aria-pressed", String(stays)); c.style.touchAction = zoom > 1 ? "none" : "pan-y"; c.classList.toggle("near", zoom > 1); changed() }
  // The edges of the sky stay at the edges of the picture
  const hold = () => { const mx = Math.max(0, W - (w - 30) / 2 / u), my = Math.max(0, H - (h - 24) / 2 / u); x = clamp(x, -mx, mx); y = clamp(y, -my, my) }
  const at = (px: number, py: number): [number, number] => [x + (px - left()) / u, y - (py - top()) / u]
  function to(z: number, px = left(), py = top()) {
    const [a, b] = at(px, py)
    zoom = clamp(z, 1, 24); if (zoom < 1.04) zoom = 1
    u = fits * zoom
    if (!stays) { x = a - (px - left()) / u; y = b + (py - top()) / u }
    if (zoom === 1) stays = false
    hold(); show()
  }
  closer.addEventListener("click", () => to(zoom * 1.6)); further.addEventListener("click", () => to(zoom / 1.6))
  whole.addEventListener("click", () => { stays = false; to(1) })
  c.addEventListener("dblclick", (e) => { const back = zoom > 1; stays = false; if (back) to(1); else to(2.5, e.offsetX, e.offsetY) })
  stay.addEventListener("click", () => { stays = !stays; if (stays && zoom < 2) to(2.5); show() })
  // A plain wheel scrolls the page, as everywhere. With Ctrl, or with two fingers, it zooms
  c.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); e.stopPropagation(); to(zoom * Math.exp(-clamp(e.deltaY, -60, 60) * 0.006), e.offsetX, e.offsetY) }, { passive: false })
  const held = new Map<number, [number, number]>()
  c.addEventListener("pointerdown", (e) => { if (e.button) return; moved = 0; held.set(e.pointerId, [e.offsetX, e.offsetY]); if (zoom > 1 || held.size > 1) c.setPointerCapture(e.pointerId) })
  c.addEventListener("pointermove", (e) => {
    const was = held.get(e.pointerId)
    if (!was) return
    const other = [...held].find(([id]) => id !== e.pointerId)?.[1], now: [number, number] = [e.offsetX, e.offsetY], far = Math.hypot(now[0] - was[0], now[1] - was[1])
    moved += far
    if (other) to(zoom * (Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(8, Math.hypot(was[0] - other[0], was[1] - other[1]))), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2)
    else if (zoom > 1 && moved > 4) { stays = false; x -= (now[0] - was[0]) / u; y += (now[1] - was[1]) / u; hold(); show() }
    held.set(e.pointerId, now)
  })
  for (const e of ["pointerup", "pointercancel"] as const) c.addEventListener(e, (p) => held.delete(p.pointerId))
  show()

  return {
    at,
    dragged: () => moved > 4, // then it was no click
    whole() { if (zoom > 1 || stays) { stays = false; to(1) } },
    // Where everything is in the next picture. When the sky changes its size, the picture follows softly
    aim(wide: number, high: number, width: number, height: number, dt: number, [tx, ty]: [number, number]): Eye {
      const soon = W ? 1 - Math.exp(-dt * 9) : 1
      w = wide; h = high
      W += (width - W) * soon; H += (height - H) * soon
      if (Math.abs(W - width) < 0.002 * width) W = width
      if (Math.abs(H - height) < 0.002 * height) H = height
      fits = Math.min((w - 30) / (2 * W), (h - 24) / (2 * H)); u = fits * zoom
      if (stays) { const near = 1 - Math.exp(-dt * 6); x += (tx - x) * near; y += (ty - y) * near }
      hold()
      const l = left() - x * u, t = top() + y * u, by = u
      return { u, X: (v) => l + v * by, Y: (v) => t - v * by }
    },
    // The squares, the edges, and the numbers next to them. What is drawn after it stays inside until restore()
    ground(g: CanvasRenderingContext2D, { X, Y }: Eye, width: number, height: number) {
      const fine = finest(u), l = Math.max(X(-width), 27), r = Math.min(X(width), w - 2), t = Math.max(Y(height), 2), b = Math.min(Y(-height), h - 21), [x0, y1] = at(l, t), [x1, y0] = at(r, b), number = fine * 10
      const each = (from: number, till: number, by: number, f: (v: number) => void) => { for (let i = Math.ceil(from / by - 1e-6); i * by <= till + by * 1e-6; i++) f(i * by) }, neat = (v: number) => String(+v.toFixed(2))
      each(x0, x1, number, (v) => write(g, neat(v), X(v), b + 16, "center", C.soft, 13)); each(y0, y1, number, (v) => write(g, neat(v), l - 7, Y(v) + 4, "right", C.soft, 13))
      // Every line is one pixel wide, and so are those at the edges: the picture ends right behind the last one
      const px = Math.round, [L, R, T, B] = [l, r, t, b].map(px)
      g.save(); g.beginPath(); g.rect(L, T, R - L + 1, B - T + 1); g.clip()
      g.lineWidth = 1; g.strokeStyle = C.line
      for (const [by, a] of [[fine, 0.28], [fine * 5, 0.75]]) { g.globalAlpha = a; g.beginPath(); each(x0, x1, by, (v) => { const p = px(X(v)) + 0.5; g.moveTo(p, T); g.lineTo(p, B + 1) }); each(y0, y1, by, (v) => { const p = px(Y(v)) + 0.5; g.moveTo(L, p); g.lineTo(R + 1, p) }); g.stroke() }
      // Where the picture ends, quietly, and on top of it where the sky ends
      const frame = (a: number, b_: number, c_: number, d: number) => g.strokeRect(a + 0.5, b_ + 0.5, c_ - a, d - b_)
      g.globalAlpha = 1; frame(L, T, R, B); g.strokeStyle = C.soft; frame(px(X(-width)), px(Y(height)), px(X(width)), px(Y(-height)))
    },
  }
}
