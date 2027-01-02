import records from "../data/records.json"
import { DASH_WAIT, DT, FALCON_WEIGHTS, H, Sky, WEIGHTS } from "./hunt-sim"
import { beating, starling } from "./birds"
import { awake, scenery } from "./sky"
import { BAR, handStamper, RING } from "./stamps"
import { startBrains } from "./brains"
import { keep, kept } from "./keep"

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector(selector) as T

// The flock flies on when another page is opened, with the same birds
const MOST = 700
const beat = Float32Array.from({ length: MOST }, Math.random)
// Many small, faint birds far away and a few large ones close by, in the order they are drawn
const near = Float32Array.from({ length: MOST }, () => Math.random() ** 2).sort()
let flock: Sky | undefined
// It comes in when the land is there: one long stream from outside the picture, which swings down and spreads over the
// sky. Its birds live their own lives from the start; until they have arrived they are only shown somewhere else, on the
// way from their gate to where they really are. The falcon waits outside on the other side
const FALCON = MOST, gates = new Float32Array(MOST * 2 + 2), starts = new Float32Array(MOST + 1), lasts = new Float32Array(MOST + 1)
let since = 99, away = false // how long they have been coming, and whether the falcon still waits
const { stamps } = scenery
const networks = new Map<string, Promise<Float32Array>>()

// The birds behind every page. A scripted falcon hunts them; on the start page and on /play/
// the visitor's pointer is the falcon. The signal ends it, when another page is opened.
export async function startHunt(signal: AbortSignal) {
  const canvas = $<HTMLCanvasElement>("#birds"), game = document.getElementById("hunt"), full = !!game?.hasAttribute("data-full")
  const flocks = [...document.querySelectorAll<HTMLInputElement>("[name=birds]")], falcons = [...document.querySelectorAll<HTMLInputElement>("[name=falcon]")]
  const chosen = (list: HTMLInputElement[]) => list.findIndex((input) => input.checked)
  const load = (name: string) => {
    let network = networks.get(name)
    if (!network) {
      network = fetch(`/game/${name}.bin?v=3`).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return new Float32Array(await r.arrayBuffer())
      })
      networks.set(name, network)
      network.catch(() => networks.delete(name))
    }
    return network
  }
  // Without the menus only the trained birds and the champion fly, and they have small files of their own
  const menu = flocks.length > 0
  const [all, hunters] = await Promise.all(menu ? [load("birds"), load("falcon")] : [load("birds-trained"), load("falcon-champion")])
  // Firefox prepares the sky's programs on the thread that also draws, and the page waits for what is drawn. So the
  // birds come when that is done
  const together = await scenery.stage
  if (scenery.building) await scenery.building
  if (signal.aborted) return
  const brain = () => {
    if (!menu) return all
    const k = which() // without the menu: the trained birds, which flock best
    return all.subarray(k * WEIGHTS, (k + 1) * WEIGHTS)
  }

  let sky = flock ?? new Sky(1, 4, H), scale = 1, width = 0, height = 0, tall = false
  let score = 0, idle = 99, watching = false, bare = false // a spectator's pointer does nothing
  // Best minute: the most catches in any 60 seconds of play, for each flock. The falcon's record was
  // measured in the same sky; the closest of a few screen sizes counts.
  let played = 0, mineAt: number[] = []
  const saved = () => { try { return JSON.parse(kept("best") ?? "{}") as Record<string, number> } catch { return {} } }
  const best = saved(), which = () => (flocks.length ? chosen(flocks) : 3)
  // Outside the game page the champion hunts
  const rival = () => (falcons.length ? chosen(falcons) : 3)
  // Three small falcons, and then the champion, which has a larger network
  const hunter = () => !menu ? hunters : hunters.subarray(rival() * FALCON_WEIGHTS, rival() < 3 ? (rival() + 1) * FALCON_WEIGHTS : undefined)
  const row = () => records.reduce((a, b) => (Math.abs(b.birds - sky.n) < Math.abs(a.birds - sky.n) ? b : a)).best[which()]
  const record = () => row()[rival()]
  const aim = { x: 0, y: 0 }
  // A catch: a ring, feathers that drift down the screen, and a +1 when it was yours
  let puffs: { x: number; y: number; age: number; mine: boolean; feathers: { a: number; far: number; size: number; spin: number }[] }[] = [], trail: [number, number][] = []
  const rolls = new Float32Array(MOST).fill(1)
  let roll = 1, tuck = 0

  let ink = "", dark = true
  const theme = () => { dark = document.documentElement.classList.contains("dark"); ink = dark ? "#ffc4ae" : "#a82c16" }

  // Birds arrive in loose groups, from the side furthest from the falcon
  function place(i: number, x: number, y: number, a: number) {
    const loose = () => (Math.random() + Math.random() - 1) * 0.5
    sky.pos[i * 2] = Math.max(-sky.W, Math.min(sky.W, x + loose()))
    sky.pos[i * 2 + 1] = Math.max(-H, Math.min(H, y + loose()))
    sky.vel[i * 2] = Math.cos(a) * 0.4
    sky.vel[i * 2 + 1] = Math.sin(a) * 0.4
  }
  const arrive = (i: number) => { const side = sky.falcon.x > 0 ? -1 : 1; place(i, side * sky.W * 0.98, (Math.random() * 1.6 - 0.8) * H, side > 0 ? Math.PI : 0) }
  function gather() {
    let x = 0, y = 0, a = 0
    const gate = (i: number, side: number, out: number, up: number) => gates.set(tall ? [up * sky.W, -side * (H + out)] : [side * (sky.W + out), up * H], i * 2)
    for (let i = 0; i < sky.n; i++) {
      if (i % 20 === 0) { x = (Math.random() * 1.8 - 0.9) * sky.W; y = (Math.random() * 1.8 - 0.9) * H; a = Math.random() * 6.283 }
      place(i, x, y, a + Math.random() * 0.8 - 0.4)
      gate(i, 1, 0.2 + Math.random() * 0.3, 0.45 + (Math.random() + Math.random() - 1) * 0.3)
      // Who has the longest way goes first
      const long = Math.hypot(sky.pos[i * 2] - gates[i * 2], sky.pos[i * 2 + 1] - gates[i * 2 + 1])
      lasts[i] = 1.1 + long * 0.42
      starts[i] = Math.max(0, 1 - long / (2 * Math.max(sky.W, H))) * 1.1 + Math.random() * 0.35
    }
    away = !paused()
    since = away ? -0.15 : 99
    if (!away) return
    gate(FALCON, -1, 0.4, 0.1)
    lasts[FALCON] = 0.9
    Object.assign(sky.falcon, tall ? { x: 0, y: H * 0.95 } : { x: -sky.W * 0.95, y: 0 }, { vx: 0, vy: 0, dash: 0, wait: 0 })
  }
  // Where somebody is shown, and which way they fly there
  const seat = [0, 0, 0, 0]
  const coming = (i: number, t: number) => Math.min(1, (t - starts[i]) / lasts[i])
  function seatOf(i: number, x: number, y: number, vx: number, vy: number, t: number) {
    const u = coming(i, t)
    if (u < 1) {
      const gx = gates[i * 2], gy = gates[i * 2 + 1], left = 1 - Math.max(0, u), e = 1 - left * left, fast = (2 * left) / lasts[i]
      vx = vx * e + (x - gx) * fast
      vy = vy * e + (y - gy) * fast
      x = gx + (x - gx) * e
      y = gy + (y - gy) * e
      if (i !== FALCON) { // the swing
        const turn = Math.PI * (1 - left), low = -1.1 * Math.sin(turn) * left, lower = (-1.1 * (Math.PI * Math.cos(turn) * left - Math.sin(turn))) / lasts[i]
        if (tall) { x += low; vx += lower } else { y += low; vy += lower }
      }
    }
    seat[0] = x; seat[1] = y; seat[2] = vx; seat[3] = vy
    return u
  }

  function resize() {
    const ratio = Math.min(2, devicePixelRatio)
    width = Math.round(canvas.clientWidth * ratio)
    height = Math.round(canvas.clientHeight * ratio)
    // On a tall screen the world lies on its side, so the birds always fly in a wide sky
    tall = height > width
    scale = Math.min(width, height) / 2 / H
    const W = Math.max(width, height) / 2 / scale, area = canvas.clientWidth * canvas.clientHeight
    // More birds on larger screens; small changes, such as a phone's address bar, keep the flock
    const birds = Math.round(Math.min(MOST, MOST * (area / 4e6) ** 0.4))
    if (Math.abs(birds - sky.n) > sky.n * 0.1) { flock = sky = new Sky(birds, W, H); gather() }
    sky.W = W
  }

  function step() {
    idle += DT
    const mine = idle < 4 && !watching && !bare
    if (scenery.shown && since < 99) since += DT
    if (away && since > (mine ? 1.2 : 2.2)) { away = false; starts[FALCON] = since }
    if (mine) played += DT
    else if (!away) sky.hunt(hunter(), aim) // when the pointer rests, the chosen falcon hunts by itself
    const f = sky.falcon
    for (const i of sky.step(brain(), away ? f.x : aim.x, away ? f.y : aim.y)) {
      if (away || coming(i, since) < 0.95) continue // not here yet
      const ahead = Math.atan2(Y(f.vx, f.vy) - Y(0, 0), X(f.vx, f.vy) - X(0, 0))
      puffs.push({ x: sky.pos[i * 2], y: sky.pos[i * 2 + 1], age: 0, mine, feathers: Array.from({ length: mine ? 16 : 8 }, () => ({
        // Most fly on the way the falcon was going
        a: ahead + (Math.random() + Math.random() - 1) * 2.6, far: 0.06 + Math.random() * 0.24, size: 0.018 + Math.random() * 0.02, spin: Math.random() * 6 - 3,
      })) })
      if (inside.open) brains?.caught(i)
      arrive(i)
      if (mine) { score++; mineAt.push(played) }
    }
    seatOf(FALCON, f.x, f.y, 0, 0, away ? 0 : since)
    trail.push([seat[0], seat[1]])
    if (trail.length > 26) trail.shift()
    for (const p of puffs) p.age += DT
    puffs = puffs.filter((p) => p.age < 1.5)
  }

  const X = (x: number, y: number) => width / 2 + (tall ? -y : x) * scale, Y = (x: number, y: number) => height / 2 - (tall ? x : y) * scale

  // An animal is seen from the side, like the land: x runs along its flight and y to its back, in body lengths.
  // When it turns around it rolls over (roll goes from 1 to -1), so it is never upside down.
  let ax = 0, ay = 0, flat = 1
  function stand(x: number, y: number, vx: number, vy: number, size: number, roll: number) {
    const s = (Math.hypot(vx, vy) || 1) / size
    ax = X(x + vx / s, y + vy / s) - X(x, y)
    ay = Y(x + vx / s, y + vy / s) - Y(x, y)
    flat = Math.sign(roll || 1) * Math.max(0.5, Math.abs(roll))
  }
  // Which way is up for an animal that flies this way, turned a little further every frame
  let sixtieths = 1, turning = 0.14 // how long this frame is, in 60ths of a second
  const nearer = (share: number) => 1 - (1 - share) ** sixtieths
  function upright(roll: number, vx: number, vy: number) {
    const across = (tall ? -vy : vx) / (Math.hypot(vx, vy) || 1)
    return Math.abs(across) < 0.12 ? roll : roll + (Math.sign(across) - roll) * turning
  }

  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t)
  const css = (c: number[]) => `rgb(${c.map((v) => Math.round(Math.min(1, v) * 32) * 8 - (v > 0.98 ? 1 : 0)).join(" ")})`
  // Birds take their colour from the sky: warm and bright towards the light, cooler away from it
  const TINTS = 4
  let tints: string[][] = []
  function dye() {
    const look = scenery.look
    tints = Array.from({ length: TINTS }, (_, k) => {
      if (!look) return [ink, ink]
      const t = k / (TINTS - 1), warm = dark ? mix(look.disc, [1, 1, 1], 0.12) : mix(look.near, look.sun, 0.12), cool = dark ? mix(mix(look.mid, [1, 1, 1], 0.6), look.disc, 0.35) : mix(look.near, look.top, 0.02).map((v) => v * 0.72)
      const body = mix(cool, warm, t)
      return [css(body), css(mix(body, look.mid, dark ? 0.42 : 0.35))]
    })
  }

  // Every wing position is drawn once, and so are the feathers and the +1. Below them is room for the falcon
  const FLAPS = 21, LOW = -0.62, HIGH = 1.1, sheet = stamps.sheet as HTMLCanvasElement, pen = sheet.getContext("2d")!
  let cell = 0, quill = 0, plus = 0, below = 0, key = "", cut = "", dyed = 0
  sheet.addEventListener("contextrestored", () => { key = "" }, { signal }) // after a graphics reset
  function prepare(size: number, hunter: number) {
    // While somebody moves the time, the colours change all the time: a few new sheets a second are enough
    const font = `800 100px Archivo`, shape = `${size} ${hunter} ${scale} ${dark} ${document.fonts.check(font)}`, when = performance.now()
    if (key && shape === cut && when - dyed < 250) return
    dye()
    const now = `${shape} ${tints}`
    if (key === now) return
    key = now
    cut = shape
    dyed = when
    cell = Math.ceil(size * 2.8)
    quill = Math.ceil(scale * 0.038 * 2.2)
    plus = Math.ceil(Math.max(18 * Math.min(2, devicePixelRatio), scale * 0.075))
    below = cell * TINTS
    const span = stamps.span = Math.ceil(hunter * 4.4)
    sheet.width = Math.max(cell * FLAPS, quill * 2 + plus * 2 + span + 8)
    sheet.height = below + Math.max(quill, plus * 2, span)
    stamps.corner = [quill * 2 + plus * 2 + 8, below]
    for (let f = 0; f < FLAPS; f++) for (let t = 0; t < TINTS; t++) {
      pen.setTransform(size, 0, 0, size, (f + 0.5) * cell, (t + 0.5) * cell)
      starling(pen, LOW + (f / (FLAPS - 1)) * (HIGH - LOW), tints[t])
    }
    const gold = dark ? "#ffc56e" : "#875000"
    for (const [k, color] of [tints[TINTS - 1][0], gold].entries()) {
      pen.setTransform(quill / 2.2, 0, 0, quill / 2.2, (k + 0.5) * quill, below + quill / 2)
      pen.fillStyle = color
      pen.beginPath()
      pen.moveTo(-1, 0)
      pen.quadraticCurveTo(0, 0.55, 1, 0)
      pen.quadraticCurveTo(0, -0.55, -1, 0)
      pen.fill()
    }
    pen.resetTransform()
    pen.fillStyle = "#ff6a4d"
    pen.textAlign = "center"
    pen.font = `800 ${plus}px Archivo, sans-serif`
    pen.fillText("+1", quill * 2 + plus, below + plus * 1.3)
    stamps.gold = dark ? [1, 0.773, 0.431] : [0.529, 0.314, 0]
    stamps.drawn++
  }

  // The panel that shows the inside of a bird's head; that bird wears a ring in the sky
  const inside = { open: false }, about = document.querySelector<HTMLDetailsElement>("#about-birds"), brains = about && startBrains(about, (k) => all.subarray(k * WEIGHTS, (k + 1) * WEIGHTS), hunters.subarray(2 * FALCON_WEIGHTS, 3 * FALCON_WEIGHTS))
  about?.addEventListener("toggle", () => { inside.open = about.open; if (about.open) idle = 99; else brains!.close() })

  let quietly = false
  function draw(now: number) {
    stamps.clear()
    stamps.width = width
    stamps.height = height
    // Bright on the opening screen, quieter behind the reading
    const seen = quietly ? (innerWidth <= 800 ? 0.22 : 0.35) : 1
    stamps.veil += (seen - stamps.veil) * (paused() ? 1 : nearer(0.09))
    if (scenery.rise > 1.05 && !paused()) return // as you scroll down, the birds stay behind up in the sky
    // The flock moves 60 times a second. A screen rarely shows exactly that many pictures, so everybody is drawn
    // where they are by now: a little further along their way than at the last step
    const ahead = Math.min(DT, owed)
    turning = nearer(0.14)
    const small = Math.max(0.024, 6.5 / (scale / Math.min(2, devicePixelRatio)))
    prepare(Math.ceil(small * 1.86 * scale), Math.ceil(small * 2.6 * scale))
    const [lx, ly] = [scenery.light[0] * width, (scenery.light[1] + scenery.rise) * height]
    const beyond = Math.floor(sky.n * 0.35), between = Math.floor(sky.n * 0.7)
    for (let i = 0; i < sky.n; i++) {
      // Birds in a tight group are drawn solid: they are the hard ones
      const close = near[Math.floor((i / sky.n) * MOST)], sx = sky.vel[i * 2], sy = sky.vel[i * 2 + 1]
      if (seatOf(i, sky.pos[i * 2] + sx * ahead, sky.pos[i * 2 + 1] + sy * ahead, sx, sy, since + ahead) <= 0) continue
      const [x, y, vx, vy] = seat
      rolls[i] = upright(rolls[i], vx, vy)
      stand(x, y, vx, vy, small * (0.86 + 1 * close) * 1.4, rolls[i])
      // A few beats, then a glide with the wings a little raised
      const beats = Math.sin(now / 700 + beat[i] * 7) > -0.3, angle = beats ? beating(now / 55 + beat[i] * 40) : 0.2
      const lit = Math.max(0, 1 - Math.hypot(X(x, y) - lx, Y(x, y) - ly) / (height * 0.95))
      // The farthest fly behind the hills, the next ones behind the near trees, the others in front of everything
      stamps.add(X(x, y), Y(x, y), ax, ay, flat, Math.round((angle - LOW) / (HIGH - LOW) * (FLAPS - 1)) * cell, Math.round(lit * (TINTS - 1)) * cell, cell, cell,
        (0.38 + 0.62 * close) * (0.8 + 0.2 * (sky.crowd[i] / 6)), 0, i < beyond ? 0.594 : i < between ? 0.14 : 0)
    }
    const f = sky.falcon
    seatOf(FALCON, f.x + f.vx * ahead, f.y + f.vy * ahead, f.vx, f.vy, away ? 0 : since + ahead)
    const [fx, fy, fvx, fvy] = seat
    const ring = (x: number, y: number, r: number, wide: number, alpha: number) => stamps.add(x, y, r + wide + 1, 0, -1, r + wide + 1, r, wide / 2, 0, alpha, RING)
    for (const p of puffs) {
      const x = X(p.x, p.y), y = Y(p.x, p.y), grown = p.age / 0.35
      if (grown < 1) ring(x, y, scale * (0.03 + grown * 0.09), scale * 0.008, 1 - grown)
      // Feathers burst out, slow down in the air and sink
      const out = 1 - Math.exp(-p.age * 6), fade = Math.min(1, (1.5 - p.age) / 0.7)
      for (const [k, q] of p.feathers.entries()) {
        const sway = Math.sin(p.age * 6 + k) * 0.012 * p.age, t = q.a + q.spin * p.age, long = scale * q.size * 1.1
        stamps.add(x + scale * (Math.cos(q.a) * q.far * out + sway), y + scale * (Math.sin(q.a) * q.far * out + 0.07 * p.age * p.age), Math.cos(t) * long, Math.sin(t) * long, 1, k % 3 ? 0 : quill, below, quill, quill, fade)
      }
      if (p.mine) stamps.add(x, y - scale * (0.08 + 0.12 * out) - plus * 0.3, plus, 0, -1, quill * 2, below, plus * 2, plus * 2, Math.min(1, fade * 1.2))
    }
    if (inside.open && brains) {
      brains.draw(sky, now, tall, dark, (x, y) => [X(x, y) / width * innerWidth, Y(x, y) / height * innerHeight], brain(), hunter(), idle < 4 && !watching && !bare)
      const i = sky.watch, [rx, ry] = brains.falconry ? [fx, fy] : [sky.pos[i * 2] + sky.vel[i * 2] * ahead, sky.pos[i * 2 + 1] + sky.vel[i * 2 + 1] * ahead]
      ring(X(rx, ry), Y(rx, ry), scale * ((brains.falconry ? 0.12 : 0.075) + 0.008 * Math.sin(now / 250)), scale * 0.007, 1)
    }
    const path = [...trail, [fx, fy] as [number, number]]
    for (let i = 1; i < path.length; i++) {
      const x0 = X(...path[i - 1]), y0 = Y(...path[i - 1]), x1 = X(...path[i]), y1 = Y(...path[i]), wide = (scale * 0.008 * i) / path.length, long = Math.hypot(x1 - x0, y1 - y0) / 2
      if (long > 0.01) stamps.add((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (wide + 1) / long, wide, wide + 1, 0, 0, (i / path.length) * (f.dash > 0 ? 0.8 : 0.3), BAR)
    }
    tuck += ((f.dash > 0 ? 1 : 0) - tuck) * nearer(f.dash > 0 ? 0.3 : 0.1)
    roll = upright(roll, fvx || 1, fvy)
    stand(fx, fy, fvx || 1, fvy, small * 2.6, roll)
    const half = stamps.span / 2
    stamps.pose = [ax, ay, flat, Math.sin(now / 900) > -0.2 ? beating(now / 100) : 0.16, tuck, +dark]
    stamps.add(X(fx, fy), Y(fx, fy), half, 0, -1, stamps.corner[0], stamps.corner[1], half * 2, half * 2, 1)
  }

  const points = document.getElementById("points"), ready = document.getElementById("ready")
  let shown = ""
  function hud() {
    if (points && points.textContent !== String(score)) {
      points.textContent = String(score)
      points.classList.remove("hit")
      if (score) { void points.offsetWidth; points.classList.add("hit") }
    }
    while (mineAt.length && mineAt[0] < played - 60) mineAt.shift()
    const k = which(), goal = record()
    if (mineAt.length > (best[k] ?? 0)) { best[k] = mineAt.length; keep("best", JSON.stringify(best)) }
    const now = `${k}|${best[k] ?? 0}|${goal}|${rival()}`
    if (now !== shown) {
      shown = now
      for (const [id, value] of [["best", best[k] ?? 0], ["record", goal]] as const) { const el = document.getElementById(id); if (el) el.textContent = String(value) }
      const goals = row(), mine = best[k] ?? 0
      document.getElementById("versus")?.classList.toggle("won", mine > goal)
      const fill = (list: HTMLInputElement[], value: (i: number) => number, done: (i: number) => boolean) => {
        for (const [i, input] of list.entries()) {
          const row = input.parentElement!
          row.querySelector("b")!.textContent = String(value(i))
          row.classList.toggle("done", done(i))
          if (input.checked) row.closest("details")!.querySelector("summary b")!.textContent = input.dataset.name!
        }
      }
      fill(flocks, (i) => best[i] ?? 0, () => false)
      const against = document.getElementById("against")
      if (against) against.textContent = flocks[k].dataset.name!
      fill(falcons, (i) => goals[i], (i) => mine > goals[i])
      brains?.race(goals, falcons.map((input) => input.dataset.name!), mine, flocks[k].dataset.name!)
    }
    if (ready) ready.style.transform = `scaleX(${1 - Math.min(1, Math.max(0, sky.falcon.wait) / DASH_WAIT)})`
  }

  const spectate = document.getElementById("spectate")
  spectate?.addEventListener("click", () => {
    watching = !watching
    idle = 99
    spectate.setAttribute("aria-pressed", String(watching))
  })
  // Only the sky: the page around it disappears, full screen where the browser can. Moving the pointer shows the way back
  const page = document.documentElement, wayBack = document.getElementById("sky-exit")
  let still = 0
  const stir = () => {
    if (!page.classList.contains("stirred")) page.classList.add("stirred")
    clearTimeout(still)
    still = window.setTimeout(() => page.classList.remove("stirred"), 2000)
  }
  function strip(on: boolean) {
    if (bare === on) return
    bare = on
    idle = 99
    page.classList.toggle("sky-only", on)
    if (on) { close(); stir(); page.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {}) } else {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
      document.getElementById("sky-only")!.focus({ preventScroll: true })
    }
  }
  document.getElementById("sky-only")?.addEventListener("click", () => strip(true))
  wayBack?.addEventListener("click", () => strip(false))
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) strip(false) }, { signal })
  for (const kind of ["pointermove", "pointerdown", "keydown"] as const) addEventListener(kind, () => { if (bare) stir() }, { passive: true, signal })
  const point = (e: MouseEvent) => {
    const x = (e.clientX / innerWidth - 0.5) * width / scale, y = (0.5 - e.clientY / canvas.clientHeight) * height / scale
    aim.x = tall ? y : x
    aim.y = tall ? -x : y
    idle = 0
  }
  if (game) addEventListener("pointermove", (e) => { if (!watching && !bare && e.pointerType !== "touch" && !(e.target as Element).closest?.(".options")) point(e) }, { passive: true, signal })
  // A click or tap on open sky is a dive; the page keeps scrolling and working as usual
  const strike = (e: MouseEvent) => {
    if ((e.target as Element).closest("a, button, input, label, summary, .panel")) return
    if (watching || bare) return
    point(e)
    if (!away) sky.dive()
  }
  // iPhones send no click for a tap on something that is not a button, so a short touch counts by itself
  let down = { x: 0, y: 0, t: -1e9 }, tapped = -1e9
  if (game) {
    addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") down = { x: e.clientX, y: e.clientY, t: e.isPrimary ? e.timeStamp : -1e9 } }, { passive: true, signal })
    addEventListener("pointerup", (e) => { if (e.pointerType === "touch" && e.timeStamp - down.t < 400 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) { tapped = e.timeStamp; strike(e) } }, { signal })
    addEventListener("click", (e) => { if (e.timeStamp - tapped > 700) strike(e) }, { signal })
  }

  for (const input of flocks) input.addEventListener("change", () => {
    score = 0
    mineAt = []
  })

  // The menus close when you go back to the hunt
  const menus = [...document.querySelectorAll<HTMLDetailsElement>(".hud details")], close = () => { for (const menu of menus) menu.open = false }
  addEventListener("pointerdown", (e) => { if (!menus.some((menu) => menu.contains(e.target as Node))) close() }, { signal })
  addEventListener("keydown", (e) => { if (e.key === "Escape") strip(false) }, { signal })
  addEventListener("keydown", (e) => { if (e.key === "Escape" || (e.key === "Enter" && (e.target as Element).matches(".pick input"))) close() }, { signal })
  for (const row of document.querySelectorAll(".pick label")) row.addEventListener("pointerup", () => setTimeout(close, 120))

  let last = 0, owed = 0, frame = 0
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  const paused = () => !full && (kept("motion") ? kept("motion") === "off" : calm.matches)
  // True when there is a new picture of the flock
  function fly(now: number) {
    // A fast screen shows more pictures than anybody needs, except in the game
    if (!full && now - last < 10.5) return false
    sixtieths = Math.min(6, Math.max(0, now - last) * 0.06)
    owed = Math.min(0.1, owed + (now - last) / 1000)
    last = now
    if (scenery.rise > 1.05) owed = 0 // far above what is on the screen
    for (; owed >= DT; owed -= DT) step()
    draw(now)
    hud()
    return true
  }
  // The birds are part of the sky's picture. Where there is no sky they have their own canvas, and their own clock
  let paint: ReturnType<typeof handStamper> | undefined
  const alone = (now: number) => { frame = 0; if (fly(now)) paint!(stamps); wake() }
  const wake = () => { if (paint && !frame && !signal.aborted && !paused() && !document.hidden) frame = requestAnimationFrame(alone) }
  const back = () => { last = performance.now(); wake() }
  // While paused there is a new picture only when something has changed
  const again = () => { if (signal.aborted) return; draw(last); if (paint) paint(stamps); else if (paused()) awake() }
  calm.addEventListener("change", () => { back(); again() }, { signal })
  document.addEventListener("visibilitychange", back, { signal })
  document.getElementById("motion")?.addEventListener("click", () => setTimeout(back))
  // Birds that stand still take the new colours once the sky has them
  let later: ReturnType<typeof setTimeout> | undefined
  document.addEventListener("daylight", () => { if (!paused()) return; clearTimeout(later); later = setTimeout(again, 400) }, { signal })
  const themes = new MutationObserver(() => { theme(); again() }), sizes = new ResizeObserver(() => { resize(); again() })
  themes.observe(document.documentElement, { attributeFilter: ["class"] })
  sizes.observe(canvas)
  // Small screens are all reading
  const hero = document.querySelector(".hero, .title"), opening = new IntersectionObserver(([e]) => { quietly = !e.isIntersecting || innerWidth <= 800; if (paused()) again() }, { rootMargin: "-40% 0px -40% 0px" })
  if (hero) opening.observe(hero)

  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame)
    scenery.fly = scenery.alone = undefined
    for (const observer of [themes, sizes, opening]) observer.disconnect()
    brains?.close()
    clearTimeout(still)
    page.classList.remove("sky-only", "stirred")
    if (bare && document.fullscreenElement) document.exitFullscreen().catch(() => {})
  })

  scenery.alone = () => {
    scenery.fly = undefined
    paint = handStamper(canvas, false)
    canvas.classList.add("on")
    back()
  }
  theme(); resize(); back()
  if (together) scenery.fly = fly
  else scenery.alone()
  if (paused()) again()
}
