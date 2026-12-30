import { DT, Sky } from "./hunt-sim"
import { Reading } from "./reading"
import { beating, peregrine, starling } from "./birds"

// The panel beside the game. It follows one real bird of the sky behind it and shows what that bird sees and
// which neighbours its network attends to, or it follows the falcon. Below, streams run from each reason through
// the network's last 64 neurons to the decision; how wide they are is measured (Sky.birdThought, falconThought).
const SIGHT = 0.5 // how far a bird sees its neighbours, in the sky's units

export function startBrains(panel: HTMLElement, flock: (k: number) => Float32Array, falcon: Float32Array) {
  const view = panel.querySelector<HTMLCanvasElement>("#mind")!, says = panel.querySelector<HTMLElement>("#thought")!, why = panel.querySelector<HTMLCanvasElement>("#why")!, kinds = [...panel.querySelectorAll<HTMLInputElement>("[name=head]")], cards = [...panel.querySelectorAll<HTMLCanvasElement>(".card-art")]
  const held = new Map<number, number>()
  let bird = -1, sky: Sky | undefined, news = 0, dark = true, now = 0, zoom = 1

  // What the animal is doing and why (reading.ts), and what is drawn of it, which follows smoothly
  let reading: Reading | undefined, falconry = false
  const weight = [0, 0, 0, 0], glow = new Float32Array(64), say = [0, 0, 0], other = [0, 0, 0]
  for (const kind of kinds) kind.addEventListener("change", () => { falconry = kinds[1].checked; panel.classList.toggle("falconry", falconry); held.clear(); reading = undefined })
  function think(brain: Float32Array, hunter: Float32Array, flown: boolean) {
    reading ??= new Reading(bird, falconry)
    reading.update(sky!, brain, hunter, flown)
    const { main, parts } = reading
    reading.weight.forEach((v, k) => (weight[k] += (v - weight[k]) * 0.12))
    reading.thought!.neurons.forEach((v, k) => (glow[k] += (v - glow[k]) * 0.2))
    for (let k = 0; k < 3; k++) { say[k] += (reading.say[k] - say[k]) * 0.2; other[k] += (reading.say[k] - parts[main][k] - other[k]) * 0.2 }
    const text = now < news ? "Caught! Now following another bird." : reading.text
    if (says.textContent !== text) says.textContent = text
    return main
  }

  // Birds near the edge or behind the panel make a poor picture
  let onScreen: (x: number, y: number) => [number, number] = () => [0, 0]
  const hidden = (x: number, y: number) => {
    if (Math.abs(x) > sky!.W - 0.45 || Math.abs(y) > sky!.H - 0.45) return true
    const [a, b] = onScreen(x, y), box = view.closest(".panel")!.getBoundingClientRect()
    return a > box.left - 30 && a < box.right + 30 && b > box.top && b < box.bottom
  }
  const pick = (any = false) => {
    if (!sky) return
    const { pos, falcon: f } = sky
    let best = 1e9
    for (let i = 0; i < sky.n; i++) {
      const d = Math.hypot(pos[i * 2] - f.x, pos[i * 2 + 1] - f.y)
      // One that is about to meet the falcon and has company, or any other with company
      const score = (any ? Math.random() - sky.crowd[i] * 0.1 : Math.abs(d - 0.8) - sky.crowd[i] * 0.04) + (hidden(pos[i * 2], pos[i * 2 + 1]) ? 9 : 0)
      if (i !== bird && score < best) { best = score; sky.watch = i }
    }
    bird = sky.watch
    held.clear()
    reading = undefined
  }
  panel.querySelector("#other")!.addEventListener("click", () => { pick(true); news = 0 })

  // Sets the pen to a canvas's middle, one unit = the shorter side, y up
  function pen(canvas: HTMLCanvasElement, units: number) {
    const ratio = Math.min(2, devicePixelRatio), w = Math.round(canvas.clientWidth * ratio), h = Math.round(canvas.clientHeight * ratio), g = canvas.getContext("2d")!
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
    g.resetTransform()
    g.clearRect(0, 0, w, h)
    const s = Math.min(w, h) / units
    g.setTransform(s, 0, 0, -s, w / 2, h / 2)
    return { g, x: w / 2 / s, y: h / 2 / s }
  }
  function animal(g: CanvasRenderingContext2D, x: number, y: number, vx: number, vy: number, size: number, paint: () => void) {
    const a = Math.atan2(vy, vx), over = Math.cos(a) < 0 ? -1 : 1
    g.save()
    g.translate(x, y)
    g.rotate(a)
    g.scale(size, size * over)
    paint()
    g.restore()
  }
  const colours = () => (dark ? { bird: ["#e9b7b0", "#a97f86"], me: ["#ffffff", "#d9c3cf"], gold: "#ffc56e", line: "#ffffff", ink: "#ffffff", reasons: ["#ff6a4d", "#ffc56e", "#9aa4ff", "#e9b7d8"] } : { bird: ["#8a3a4d", "#b9808a"], me: ["#2a1230", "#6d4a63"], gold: "#b36b00", line: "#5a1c33", ink: "#2a1230", reasons: ["#e0432a", "#b36b00", "#4b55c8", "#a04a86"] })
  const flap = (i: number, fast = 55) => (Math.sin(now / 700 + i * 7) > -0.3 ? beating(now / fast + i * 9) : 0.2)

  // Four reasons of each animal, in the order of Sky's thoughts; the falcon's target is gold, as the birds' neighbours are
  const REASONS = [["Falcon", "Neighbours", "Edge of the sky", "Own speed"], ["Target", "Other birds", "Far crowds", "Edge of the sky"]]
  const paint = (k: number) => colours().reasons[falconry ? [1, 0, 3, 2][k] : k]

  // Where it goes if it keeps to this decision, and (dashed) where it would go without its main reason
  function paths(g: CanvasRenderingContext2D, main: number, tall: boolean) {
    const s = sky!, f = s.falcon, size = zoom
    const line = (answer: number[], dashed: boolean) => {
      let x = 0, y = 0, vx = falconry ? f.vx : s.vel[bird * 2], vy = falconry ? f.vy : s.vel[bird * 2 + 1]
      g.beginPath()
      g.moveTo(0, 0)
      for (let t = 0; t < (falconry ? 26 : 34); t++) {
        if (falconry) {
          let wx = answer[0] * 2.1, wy = answer[1] * 2.1
          const cut = Math.min(1, 1.12 / Math.max(1e-6, Math.hypot(wx, wy)))
          wx = wx * cut - vx; wy = wy * cut - vy
          const gain = Math.min(1, (5.5 * DT) / Math.max(1e-6, Math.hypot(wx, wy)))
          vx += wx * gain; vy += wy * gain
        } else {
          const speed = Math.hypot(vx, vy) || 1e-6, a = Math.atan2(vy, vx) + answer[0] * 7 * DT * Math.exp(-t / 14), next = Math.min(0.78, Math.max(0.28, speed + answer[1] * 2 * DT))
          vx = Math.cos(a) * next; vy = Math.sin(a) * next
        }
        x += vx * DT; y += vy * DT
        if (Math.hypot(x, y) > 0.4 * size) break
        if (tall) g.lineTo(-y, x); else g.lineTo(x, y)
      }
      g.setLineDash(dashed ? [0.018 * size, 0.022 * size] : [])
      g.lineWidth = (dashed ? 0.008 : 0.013) * size
      g.stroke()
      g.setLineDash([])
    }
    g.globalAlpha = 0.95
    g.strokeStyle = paint(main)
    line(other, true)
    g.strokeStyle = colours().ink
    line(say, false)
    g.globalAlpha = 1
  }

  // The streams: reasons on the left, neurons in the middle, the decision on the right. Drawn in CSS pixels
  function streams() {
    const { g } = pen(why, 2), ratio = Math.min(2, devicePixelRatio), w = why.clientWidth, h = why.clientHeight, c = colours(), cx = w * 0.62, cy = h * 0.5, R = h * 0.33, dx = w - h * 0.2 - 4, dr = h * 0.19
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    const font = Math.min(14, w / 25), total = Math.max(0.35, weight.reduce((a, b) => a + b, 0)), wide = h * 0.62, row = h / 4
    g.font = `650 ${font}px Archivo, sans-serif`
    g.textBaseline = "middle"
    let into = cy - (weight.reduce((a, b) => a + b, 0) / total) * wide * 0.5
    REASONS[+falconry].forEach((name, k) => {
      const thick = (weight[k] / total) * wide, y = row * (k + 0.5), x = w * 0.31, end = into + thick / 2, colour = paint(k)
      into += thick
      g.fillStyle = c.ink
      g.globalAlpha = 0.6 + 0.4 * Math.min(1, thick / 12)
      g.fillText(name, 0, y)
      // Thin at the reason, as wide as it matters at the neurons
      const from = Math.max(1, Math.min(thick, row * 0.62)), to = Math.max(1, thick), mid = (x + cx) / 2
      const stream = g.createLinearGradient(x, 0, cx, 0)
      stream.addColorStop(0, colour)
      stream.addColorStop(1, `${colour}55`)
      g.fillStyle = stream
      g.globalAlpha = 0.8
      g.beginPath()
      g.moveTo(x, y - from / 2)
      g.bezierCurveTo(mid, y - from / 2, mid, end - to / 2, cx, end - to / 2)
      g.lineTo(cx, end + to / 2)
      g.bezierCurveTo(mid, end + to / 2, mid, y + from / 2, x, y + from / 2)
      g.fill()
      // Sparks run along it, more of them when it matters more
      g.fillStyle = dark ? "#ffffff" : c.ink
      for (let n = 0; n < Math.min(7, thick / 5); n++) {
        const t = (now / 1500 + n * 0.37 + k * 0.21) % 1, u = 1 - t, side = Math.sin(n * 5.1 + k) * 0.32
        g.globalAlpha = Math.sin(t * Math.PI) * 0.8
        g.beginPath()
        g.arc(u ** 3 * x + 3 * u * u * t * mid + 3 * u * t * t * mid + t ** 3 * cx, (u ** 3 + 3 * u * u * t) * (y + side * from) + (3 * u * t * t + t ** 3) * (end + side * to), 1.4, 0, 7)
        g.fill()
      }
    })
    // The decision leaves the neurons
    const out = Math.min(1, falconry ? Math.hypot(say[0], say[1]) : Math.hypot(say[0], say[1]) + 0.15) * h * 0.13 + 2
    const beam = g.createLinearGradient(cx, 0, dx, 0)
    beam.addColorStop(0, `${c.ink}22`)
    beam.addColorStop(1, `${c.ink}aa`)
    g.globalAlpha = 1
    g.fillStyle = beam
    g.beginPath()
    g.moveTo(cx, cy - R * 0.7)
    g.quadraticCurveTo(cx + (dx - cx) * 0.5, cy - out / 2, dx - dr, cy - out / 2)
    g.lineTo(dx - dr, cy + out / 2)
    g.quadraticCurveTo(cx + (dx - cx) * 0.5, cy + out / 2, cx, cy + R * 0.7)
    g.fill()
    // The neurons, in a spiral as in a sunflower: bright when they fire, one colour for yes and one for no
    g.fillStyle = dark ? "#1c0d20" : "#fff4ef"
    g.globalAlpha = 0.92
    g.beginPath()
    g.arc(cx, cy, R * 1.12, 0, 7)
    g.fill()
    glow.forEach((v, k) => {
      const a = k * 2.39996, far = R * Math.sqrt((k + 0.5) / 64)
      g.globalAlpha = 0.18 + 0.82 * Math.abs(v)
      g.fillStyle = v > 0 ? c.gold : c.reasons[2]
      g.beginPath()
      g.arc(cx + Math.cos(a) * far, cy + Math.sin(a) * far, R * (0.035 + 0.055 * Math.abs(v)), 0, 7)
      g.fill()
    })
    // A dial. For a bird up is straight ahead; for the falcon it is the sky's own up, and the ring fills with the urge to dive
    g.globalAlpha = 1
    g.fillStyle = dark ? "#1c0d20" : "#fff4ef"
    g.strokeStyle = `${c.ink}55`
    g.lineWidth = 1.5
    g.beginPath()
    g.arc(dx, cy, dr, 0, 7)
    g.fill()
    g.stroke()
    if (falconry) {
      g.strokeStyle = "#ff6a4d"
      g.lineWidth = 4
      g.beginPath()
      g.arc(dx, cy, dr, -Math.PI / 2, -Math.PI / 2 + say[2] * Math.PI * 2)
      g.stroke()
    }
    const a = falconry ? Math.atan2(say[1], say[0]) + (turned ? Math.PI / 2 : 0) : Math.PI / 2 + Math.max(-1.4, Math.min(1.4, reading!.turn * 0.35)), long = dr * (falconry ? 0.35 + 0.4 * Math.min(1, Math.hypot(say[0], say[1])) : 0.6 + 0.2 * say[1])
    g.save()
    g.translate(dx, cy)
    g.rotate(-a)
    g.fillStyle = c.ink
    g.beginPath()
    g.moveTo(long, 0)
    g.lineTo(-long * 0.7, long * 0.55)
    g.lineTo(-long * 0.4, 0)
    g.lineTo(-long * 0.7, -long * 0.55)
    g.fill()
    g.restore()
    g.fillStyle = c.ink
    g.textAlign = "center"
    g.font = `650 ${font * 0.9}px Archivo, sans-serif`
    const [word, second] = reading!.dial
    g.fillText(word, dx, cy + dr + font)
    if (second) g.fillText(second, dx, cy + dr + font * 2.1)
    g.textAlign = "left"
  }
  let turned = false

  // The falcon in the middle, the birds it watches, and around it how crowded the far sky is
  function hunt(tall: boolean, main: number) {
    const s = sky!, { pos, vel, falcon: f } = s, c = colours(), t = reading!.thought!, target = reading!.target
    let reach = 0.12
    for (const i of t.whom) reach = Math.max(reach, Math.hypot(pos[i * 2] - f.x, pos[i * 2 + 1] - f.y))
    zoom += (Math.min(1.5, Math.max(0.4, reach * 2.3)) - zoom) * 0.04
    const { g, x: wide, y: high } = pen(view, 1.08 * zoom), at = (i: number) => { const x = pos[i * 2] - f.x, y = pos[i * 2 + 1] - f.y; return tall ? [-y, x] : [x, y] }, way = (x: number, y: number) => (tall ? [-y, x] : [x, y])
    g.lineCap = "butt"
    const parts = t.around.length, most = Math.max(...t.around, 0.01)
    t.around.forEach((v, k) => {
      const a = (k / parts) * 2 * Math.PI + (tall ? Math.PI / 2 : 0)
      g.strokeStyle = c.reasons[2]
      g.globalAlpha = 0.12 + 0.6 * (v / most) ** 2
      g.lineWidth = (0.012 + 0.05 * (v / most) ** 2) * zoom
      g.beginPath()
      g.arc(0, 0, high * 0.9, a + 0.03, a + (2 * Math.PI) / parts - 0.03)
      g.stroke()
    })
    g.lineCap = "round"
    const sees = new Set(t.whom)
    t.whom.forEach((i, k) => held.set(i, (held.get(i) ?? 0) * 0.88 + t.cares[k] * 0.12))
    for (const [i, v] of held) if (!sees.has(i)) { if (v < 0.01) held.delete(i); else held.set(i, v * 0.8) }
    for (const [i, v] of held) {
      const [x, y] = at(i), gold = i === target
      g.strokeStyle = gold ? paint(0) : paint(1)
      g.globalAlpha = 0.15 + 0.85 * Math.min(1, v * 3)
      g.lineWidth = (0.003 + 0.09 * Math.min(0.5, v)) * zoom
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(x, y)
      g.stroke()
    }
    for (let i = 0; i < s.n; i++) {
      const [x, y] = at(i)
      if (Math.abs(x) > wide + 0.1 || Math.abs(y) > high + 0.1) continue
      const [vx, vy] = way(vel[i * 2], vel[i * 2 + 1])
      g.globalAlpha = sees.has(i) ? 1 : 0.22
      animal(g, x, y, vx, vy, 0.045 * zoom, () => starling(g, flap(i), i === target ? c.me : c.bird))
      if (i !== target) continue
      g.strokeStyle = paint(0)
      g.lineWidth = 0.009 * zoom
      g.beginPath()
      g.arc(x, y, 0.065 * zoom, 0, 7)
      g.stroke()
    }
    paths(g, main, tall)
    const [vx, vy] = way(f.vx || 0.01, f.vy)
    animal(g, 0, 0, vx, vy, 0.085 * zoom, () => peregrine(g, flap(3, 100), f.dash > 0 ? 1 : 0, dark))
  }

  function mind(tall: boolean, main: number) {
    const s = sky!, { pos, vel, falcon: f } = s, c = colours(), mx = pos[bird * 2], my = pos[bird * 2 + 1]
    // Closer when its neighbours are close, so that a tight group does not hide the lines
    let reach = 0.05
    for (const j of s.whom) if (j >= 0) reach = Math.max(reach, Math.hypot(pos[j * 2] - mx, pos[j * 2 + 1] - my))
    const near = Math.hypot(f.x - mx, f.y - my) < 0.5
    zoom += (Math.min(1, Math.max(0.17, near ? 1 : reach * 2.5)) - zoom) * 0.04
    const { g, x: wide, y: high } = pen(view, 1.08 * zoom)
    const at = (x: number, y: number) => (tall ? [my - y, x - mx] : [x - mx, y - my]), way = (x: number, y: number) => (tall ? [-y, x] : [x, y])
    g.lineCap = "round"
    // How far it sees
    g.strokeStyle = c.line
    g.fillStyle = c.line
    g.lineWidth = 0.004 * zoom
    g.beginPath()
    g.arc(0, 0, SIGHT, 0, 7)
    g.globalAlpha = 0.05
    g.fill()
    g.globalAlpha = 0.35
    g.setLineDash([0.012, 0.018])
    g.stroke()
    g.setLineDash([])
    // Beyond the edge of the sky there is nothing
    const [ax, ay] = at(-s.W, -s.H), [bx, by] = at(s.W, s.H), x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by)
    g.globalAlpha = dark ? 0.55 : 0.18
    g.fillStyle = dark ? "#0c0614" : "#5a1c33"
    g.beginPath()
    g.rect(-wide, -high, 2 * wide, 2 * high)
    g.rect(x0, y1, x1 - x0, y0 - y1)
    g.fill("evenodd")
    // Attention changes many times a second; the lines follow a little more slowly
    const sees = new Set<number>()
    for (let k = 0; k < s.whom.length; k++) if (s.whom[k] >= 0) { sees.add(s.whom[k]); held.set(s.whom[k], (held.get(s.whom[k]) ?? 0) * 0.88 + s.cares[k] * 0.12) }
    for (const [i, v] of held) if (!sees.has(i)) { if (v < 0.01) held.delete(i); else held.set(i, v * 0.8) }
    g.strokeStyle = c.gold
    for (const [i, v] of held) {
      const [x, y] = at(pos[i * 2], pos[i * 2 + 1])
      g.globalAlpha = 0.25 + 0.75 * Math.min(1, v * 2)
      g.lineWidth = (0.006 + 0.09 * v) * zoom
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(x, y)
      g.stroke()
    }
    for (let i = 0; i < s.n; i++) {
      const [x, y] = at(pos[i * 2], pos[i * 2 + 1])
      if (i === bird || Math.abs(x) > wide + 0.1 || Math.abs(y) > high + 0.1) continue
      const [vx, vy] = way(vel[i * 2], vel[i * 2 + 1])
      g.globalAlpha = sees.has(i) ? 1 : 0.22
      animal(g, x, y, vx, vy, 0.05 * zoom, () => starling(g, flap(i), c.bird))
    }
    // The falcon, or an arrow towards it when it is seen but outside the picture
    const [fx, fy] = at(f.x, f.y), far = Math.hypot(fx, fy), [fvx, fvy] = way(f.vx || 0.01, f.vy)
    if (Math.abs(fx) < wide + 0.1 && Math.abs(fy) < high + 0.1) animal(g, fx, fy, fvx, fvy, 0.12 * zoom, () => peregrine(g, flap(3, 100), f.dash > 0 ? 1 : 0, dark))
    else if (far < 1) {
      const t = Math.min((wide - 0.06 * zoom) / Math.abs(fx || 1e-6), (high - 0.06 * zoom) / Math.abs(fy || 1e-6))
      g.fillStyle = "#ff6a4d"
      animal(g, fx * t, fy * t, fx, fy, 0.05 * zoom, () => { g.beginPath(); g.moveTo(0.8, 0); g.lineTo(-0.5, 0.6); g.lineTo(-0.5, -0.6); g.fill() })
    }
    paths(g, main, tall)
    const [vx, vy] = way(vel[bird * 2], vel[bird * 2 + 1])
    animal(g, 0, 0, vx, vy, 0.075 * zoom, () => starling(g, flap(bird), c.me))
  }

  // A small sky of its own, as in the tests after training, where the birds can swap brains in flight
  const small = new Sky(60, 1.6, 1), school = panel.querySelector<HTMLCanvasElement>("#school")!, lessons = [...panel.querySelectorAll<HTMLInputElement>("[name=lesson]")], aim = { x: 0, y: 0 }
  let rings: { x: number; y: number; age: number }[] = [], before = 0, owed = 0, tuck = 0
  for (let i = 0; i < small.n; i++) enter(i, Math.random() * 3 - 1.5)
  function enter(i: number, x: number) {
    const a = Math.random() * 6.283
    small.pos.set([x, Math.random() * 1.8 - 0.9], i * 2)
    small.vel.set([Math.cos(a) * 0.4, Math.sin(a) * 0.4], i * 2)
  }
  function practise() {
    owed = Math.min(0.1, owed + (now - before) / 1000)
    before = now
    const brain = flock(lessons.findIndex((l) => l.checked)), f = small.falcon
    for (; owed >= DT; owed -= DT) {
      small.hunt(falcon, aim)
      for (const i of small.step(brain, aim.x, aim.y)) {
        rings.push({ x: small.pos[i * 2], y: small.pos[i * 2 + 1], age: 0 })
        enter(i, f.x > 0 ? -1.5 : 1.5)
      }
      for (const r of rings) r.age += DT
    }
    rings = rings.filter((r) => r.age < 0.6)
    const c = colours(), { g } = pen(school, 2)
    for (let i = 0; i < small.n; i++) animal(g, small.pos[i * 2], small.pos[i * 2 + 1], small.vel[i * 2], small.vel[i * 2 + 1], 0.055, () => starling(g, flap(i), c.bird))
    g.strokeStyle = c.gold
    for (const r of rings) {
      g.globalAlpha = 1 - r.age / 0.6
      g.lineWidth = 0.014
      g.beginPath()
      g.arc(r.x, r.y, 0.04 + r.age * 0.25, 0, 7)
      g.stroke()
    }
    g.globalAlpha = 1
    tuck += ((f.dash > 0 ? 1 : 0) - tuck) * 0.2
    animal(g, f.x, f.y, f.vx || 1, f.vy, 0.14, () => peregrine(g, flap(3, 100), tuck, dark))
  }

  function pictures() {
    const c = colours(), t = now / 1000
    cards.forEach((canvas, k) => {
      const { g, x: wide } = pen(canvas, 1.5), loop = (t % 2.8) / 2.8
      const one = (x: number, y: number, a: number, i: number) => animal(g, x, y, Math.cos(a), Math.sin(a), 0.13, () => starling(g, flap(i), c.bird))
      if (k === 0) { // the pointer leads, the falcon follows
        const p = (u: number) => [Math.cos(u) * wide * 0.55, Math.sin(u * 2) * 0.32], [x, y] = p(t * 1.3), [px, py] = p(t * 1.3 + 0.55), [ax, ay] = p(t * 1.3 + 0.05)
        animal(g, x, y, ax - x, ay - y, 0.32, () => peregrine(g, flap(1, 100), 0, dark))
        g.fillStyle = c.me[0]
        animal(g, px, py, 1, 0, 0.3, () => { g.beginPath(); for (const [i, [a, b]] of [[0, 0], [0, -0.85], [0.2, -0.66], [0.34, -0.96], [0.48, -0.9], [0.35, -0.6], [0.62, -0.6]].entries()) i ? g.lineTo(a, b) : g.moveTo(a, b); g.fill() })
      } else if (k === 1) { // a click, and the falcon falls on a bird
        const go = Math.min(1, Math.max(0, (loop - 0.3) / 0.25)), hit = Math.max(0, (loop - 0.55) / 0.45), x = -wide * 0.6 + go * go * wide * 1.0, y = 0.45 - go * go * 0.72
        if (loop < 0.55) one(wide * 0.4, -0.27, 0, 2)
        else for (let i = 0; i < 9; i++) { const a = i * 0.7, r = 0.42 * (1 - Math.exp(-hit * 5)); g.globalAlpha = 1 - hit; g.fillStyle = i % 3 ? c.bird[0] : c.gold; animal(g, wide * 0.4 + Math.cos(a) * r, -0.27 + Math.sin(a) * r - hit * hit * 0.2, Math.cos(a + hit * 3), Math.sin(a + hit * 3), 0.07, () => { g.beginPath(); g.ellipse(0, 0, 1, 0.35, 0, 0, 7); g.fill() }) }
        g.globalAlpha = 1
        g.strokeStyle = "#ff6a4d"
        g.lineCap = "round"
        if (go > 0 && hit < 0.3) { g.lineWidth = 0.05; g.globalAlpha = 0.5 * (1 - hit / 0.3); g.beginPath(); g.moveTo(-wide * 0.6, 0.45); g.lineTo(x, y); g.stroke(); g.globalAlpha = 1 }
        const after = Math.max(0, hit - 0.1)
        animal(g, x + after * 1.2, y + after * 0.5, 1, go > 0 && hit < 0.1 ? -0.75 : 0.25, 0.34, () => peregrine(g, flap(1, 100), go > 0 && hit < 0.1 ? 1 : 0, dark))
      } else { // a tight group comes apart around the falcon
        const open = Math.sin(Math.min(1, loop * 1.3) * Math.PI) ** 2
        for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.1 + 0.055 * i ** 0.7 + open * (0.3 + 0.035 * i); one(Math.cos(a) * r * 1.25, Math.sin(a) * r, open > 0.1 ? a * open + 0.2 * (1 - open) : 0.2, i) }
        animal(g, -wide - 0.4 + Math.min(1, loop * 1.3) * (2 * wide + 0.8), 0, 1, 0, 0.32, () => peregrine(g, flap(1, 100), 0, dark))
      }
    })
  }

  return {
    draw(live: Sky, time: number, tall: boolean, night: boolean, where: typeof onScreen, brain: Float32Array, hunter: Float32Array, flown: boolean) {
      onScreen = where
      if (sky !== live || bird < 0) { sky = live; pick() }
      now = time
      dark = night
      turned = tall
      const main = think(brain, hunter, flown)
      if (falconry) hunt(tall, main); else mind(tall, main)
      streams()
      pictures()
      practise()
    },
    get falconry() { return falconry },
    caught(i: number) { if (falconry) reading?.caught(); else if (i === bird) { news = now + 1800; pick() } },
    // The falcons and the visitor, from the fewest catches to the most
    race(goals: number[], names: string[], mine: number, birds: string) {
      const rows = [...goals.map((value, i) => ({ name: names[i], value, me: false })), { name: "You", value: mine, me: true }].sort((a, b) => a.value - b.value || +a.me - +b.me), most = Math.max(1, rows.at(-1)!.value)
      panel.querySelector("#race")!.replaceChildren(...rows.map(({ name, value, me }) => {
        const row = document.createElement("li"), bar = document.createElement("i"), label = document.createElement("span"), number = document.createElement("b")
        if (me) row.className = "me"
        label.textContent = name
        number.textContent = String(value)
        bar.style.width = `${(value / most) * 100}%`
        const track = document.createElement("span")
        track.className = "track"
        track.append(bar)
        row.append(label, track, number)
        return row
      }))
      panel.querySelector("#race-birds")!.textContent = birds
    },
    close() { if (sky) sky.watch = -1; bird = -1 },
  }
}
