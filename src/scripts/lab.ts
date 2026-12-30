import { Arena, OFFICIAL, VERSION, DT, NEAR, OWN, FACTS, PREDATOR_OBS, PREY_OBS, SUBSTEPS, WORLDS, shape, type Rules } from "../bench/engine"
import { LIMITS, Model } from "../bench/onnx"
import { RULES, type Pilot, type Result, type Side } from "../bench/play"
import type { Ask, Flyer, Moment, Painted, Task, Told } from "./lab-worker"
import { $, C, chart, clamp, colours, columns, dart, dots, el, lines, mean, repaint, says, sheet, write } from "./lab-draw"
import { dropdown } from "./lab-pick"
import { startGlide } from "./glide"
import { startModels, type Known } from "./lab-models"
import { PARTS, answer, flier, rule } from "./lab-study"

// Flock Lab: any two models in one sky, what goes on inside them, and the leaderboard
const REPO = "jlamprou/flock-benchmark", LIVE = `https://raw.githubusercontent.com/${REPO}/main/`, HERE = "/bench/"
type Entry = { id: string; name: string; author: string; method: string; github?: string; link?: string; about?: string; rule?: boolean; weights: number; score: number; error: number; worst: string; against: Record<string, number>; worlds: Record<string, number>; habits: Record<string, number>; everyone: Record<string, number> }
type Board = { version: string; seeds: number; seconds: number; panel: Record<Side, string[]>; prey: Entry[]; predator: Entry[] }
type Chosen = { id: string; name: string; pilot: Pilot; flyer: Flyer; mark?: number }
const MINE = "_own" // no folder on the leaderboard can have this name
const SIDES: Side[] = ["prey", "predator"], STEP = DT * SUBSTEPS

export async function startLab() {
  colours()
  let board: Board | undefined, live = true
  // The newest scores from the benchmark's repo. If GitHub is slow, or its rules are newer than this page, the copy that came with the page
  try { const r = await fetch(`${LIVE}results/leaderboard.json`, { signal: AbortSignal.timeout(4000) }), got = r.ok && ((await r.json()) as Board); if (got && got.version === VERSION && got.prey.length && got.predator.length) board = got } catch { /* the copy */ }
  if (!board) { live = false; board = (await (await fetch(`${HERE}leaderboard.json`)).json()) as Board }
  return lab(board, live)
}
async function lab(board: Board, live: boolean) {
  const get = async (path: string) => {
    for (const from of live ? [LIVE, HERE] : [HERE]) try { const r = await fetch(from + path, { signal: AbortSignal.timeout(20000) }); if (r.ok) return await r.arrayBuffer() } catch { /* the next one */ }
    throw new Error(`Could not load ${path}`)
  }
  const asked = new URLSearchParams(location.search), rules: Rules = { ...OFFICIAL }, own: Partial<Record<Side, Chosen>> = {}
  let sides!: Record<Side, Chosen>, seed = 1, arena = new Arena(rules, seed), running = true, speed = 1, owed = 0
  const nameOf = (side: Side, id: string) => board[side].find((e) => e.id === id)?.name ?? id

  // ---- Choosing who flies
  async function choose(side: Side, id: string): Promise<Chosen> {
    if (id === MINE && own[side]) return own[side]!
    if (Object.hasOwn(RULES[side], id)) {
      return { id, name: id, pilot: rule(side, id), flyer: { rule: id } }
    }
    if (!board[side].some((e) => e.id === id)) id = board[side].find((e) => !e.rule)!.id
    const file = await get(`models/${side}/${id}/model.onnx`)
    return { id, name: nameOf(side, id), pilot: flier(new Model(file), side), flyer: { file } }
  }
  const menus = Object.fromEntries(SIDES.map((s) => [s, $<HTMLSelectElement>(`pick-${s}`)])) as Record<Side, HTMLSelectElement>
  function fill(menu: HTMLSelectElement, side: Side, was?: string) {
    menu.replaceChildren()
    const group = (label: string, all: [string, string, string?, string?][]) => { if (!all.length) return; const g = document.createElement("optgroup"); g.label = label; for (const [v, t, by, score] of all) { const o = new Option(t, v); if (by) o.dataset.by = by; if (score) o.dataset.score = score; g.append(o) } menu.append(g) }
    if (own[side]) group("Yours", [[MINE, own[side]!.name, "your file"]])
    group("Leaderboard", board[side].filter((e) => !e.rule).map((e) => [e.id, e.name, e.author, e.score.toFixed(1)]))
    group("Simple rules", board[side].filter((e) => e.rule).map((e) => [e.id, e.name, RULES[side][e.id]?.about, e.score.toFixed(1)]))
    if (was) menu.value = was
  }
  const list = (side: Side) => fill(menus[side], side, sides?.[side].id)
  const problem = (text: string) => { if (/fetch|load failed|network/i.test(text)) text = "Something did not load. Please check your connection and try again."; $("problem").textContent = text; $("problem").hidden = !text }
  async function use(side: Side, id: string) {
    const turn = ++asks[side], had = sides[side], put = (c: Chosen) => { sides[side] = c; menus[side].value = c.id; recast(); restart() }
    try { problem(""); const got = await choose(side, id); if (turn === asks[side]) put(got) } catch (e) { if (turn !== asks[side]) return; problem((e as Error).message); put(had) }
  }
  const asks = { prey: 0, predator: 0 } // the last choice counts, not the last one to arrive
  let mine: Side = "prey", card_: Side = "prey", halt: ((why: Error) => void) | undefined // the ladder on show, the side of your file, and how to stop its test
  // Everybody on the leaderboard, with a place for yours
  function ladder(score = own[mine]?.mark, doing = own[mine] ? "?" : "") {
    const all: { name: string; v?: number }[] = board[mine].map((e) => ({ name: e.name, v: e.score })), low = mine === "prey", me = { name: own[mine]?.name ?? "Your model", v: score }, most = Math.max(...all.map((a) => a.v!), score ?? 0)
    const k = score === undefined ? all.length : all.findIndex((a) => (low ? a.v! > score : a.v! < score))
    all.splice(k < 0 ? all.length : k, 0, me)
    $("ladder").replaceChildren(...all.map((a, i) => { const li = el("li", "", a === me ? "me" : ""), bar = el("i"); bar.style.setProperty("--v", String((a.v ?? 0) / most)); li.append(el("span", a === me && score === undefined ? "–" : String(i + 1)), el("b", a.name), bar, el("em", a.v === undefined ? doing || "?" : a.v.toFixed(1))); return li }))
    says("ladder-say", low ? "Birds caught a minute. Low is good for birds." : "Birds caught a minute. High is good for falcons.")
    laddered.forEach((x) => (x.checked = x.value === mine))
  }
  const laddered = [...document.querySelectorAll<HTMLInputElement>("[name=ladder]")]
  laddered.forEach((x) => x.addEventListener("change", () => { mine = x.value as Side; ladder() }))
  // Phones do not know this kind of file and would not let you choose it
  if (matchMedia("(pointer: coarse)").matches) $("file").removeAttribute("accept")
  $("example").addEventListener("click", async () => { try { open(new File([await get("models/prey/solitary/model.onnx")], "example-birds.onnx")) } catch (e) { problem((e as Error).message) } })
  $("copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("commands").textContent!.trim()); says("copy", "Copied") } catch { says("copy", "Select it and copy it") } setTimeout(() => says("copy", "Copy"), 1800) })
  async function open(file: File) {
    let first = ""
    if (file.size > LIMITS.bytes) { problem(`${file.name} is larger than ${LIMITS.bytes / 1e6} MB`); return }
    const bytes = await file.arrayBuffer().catch(() => undefined)
    if (!bytes) { problem(`${file.name} could not be read. Is it a folder?`); return }
    // The number of inputs tells which side it plays
    for (const side of SIDES) try {
      const model = new Model(bytes)
      own[side] = { id: MINE, name: file.name.replace(/\.onnx$/, ""), pilot: flier(model, side), flyer: { file: bytes } }
      halt?.(new Error("Not scored yet"))
      $("own-card").style.setProperty("--done", "0")
      mine = card_ = side
      list(side)
      await use(side, MINE)
      $("own-card").hidden = false
      $("drop").classList.add("small")
      $("own-against").replaceChildren()
      says("own-name", file.name)
      says("own-kind", `Plays a ${side === "prey" ? "bird" : "falcon"}. ${model.numbers.toLocaleString("en")} weights. The file works.`)
      says("own-result", "Not scored yet")
      says("drop-title", "Choose another file")
      ladder()
      return
    } catch (e) { const m = (e as Error).message; first = first && /sees \d+ numbers/.test(m) ? first : m }
    problem(`${file.name}: ${first}. Birds take ${PREY_OBS} numbers and give 2, falcons take ${PREDATOR_OBS} and give 3.`)
  }

  // ---- The world
  const LOOKS: [keyof Rules, string, number, number, number, string][] = [
    ["birds", "Birds", 20, 600, 10, ""], ["sight", "How far birds see", 0.1, 1, 0.05, ""], ["alarm", "How far they notice the falcon", 0.2, 2, 0.1, ""], ["preySpeed", "Bird speed", 0.4, 1.4, 0.02, ""], ["agility", "How sharply birds turn", 2, 14, 0.5, ""],
    ["predatorSpeed", "Falcon speed", 0.6, 2, 0.02, ""], ["diveSpeed", "Dive speed", 1, 3, 0.1, ""], ["diveWait", "Wait between dives", 0.5, 5, 0.1, " s"], ["reach", "Reach of its claws", 0.02, 0.2, 0.005, ""], ["shelter", "Protection of a group", 0, 1.5, 0.05, ""],
  ]
  const sliders = LOOKS.map(([key, label, min, max, step, unit]) => {
    const row = el("label"), value = el("output"), input = document.createElement("input")
    Object.assign(input, { type: "range", min, max, step })
    input.addEventListener("input", () => { rules[key] = +input.value; show(); redo = true })
    row.append(el("span", label), value, input)
    $("rules").append(row)
    return () => { input.value = String(rules[key]); input.style.setProperty("--fill", `${((rules[key] - min) / (max - min)) * 100}%`); value.textContent = +rules[key].toFixed(3) + unit; row.classList.toggle("changed", rules[key] !== OFFICIAL[key]) }
  })
  const world = $<HTMLSelectElement>("world")
  for (const [name, w] of Object.entries(WORLDS)) { const o = new Option(name, name); o.dataset.by = w.about; world.append(o) }
  const custom = new Option("Your own", "")
  dropdown(world); for (const s of SIDES) dropdown(menus[s])
  function show() {
    sliders.forEach((f) => f())
    const known = Object.entries(WORLDS).find(([, w]) => LOOKS.every(([k]) => w.rules[k] === rules[k]))
    if (known) custom.remove(); else if (!custom.parentNode) world.append(custom)
    world.value = known?.[0] ?? ""
    const official = known?.[0] === "Official"
    $("official").classList.toggle("off", !official)
    $("official").textContent = official ? "Counts for the leaderboard" : "Not for the leaderboard"
    $("back-official").hidden = official
  }
  $("back-official").addEventListener("click", () => { Object.assign(rules, OFFICIAL); show(); restart() })
  $("edit-world").addEventListener("click", () => { const on = $("world-panel").hidden; $("world-panel").hidden = !on; $("edit-world").setAttribute("aria-expanded", String(on)); $("edit-world").textContent = on ? "Close" : "Change the world" })
  world.addEventListener("change", () => { if (world.value) Object.assign(rules, WORLDS[world.value].rules); show(); restart() })

  // ---- One match. Every moment is kept, so that you can go back and look again
  type Shot = { pos: Float32Array; vel: Float32Array; falcon: Arena["falcon"]; time: number; caught: number[] }
  type Catch = { step: number; t: number; i: number; x: number; y: number; age: number }
  const KEEP = 3600, tape: Shot[] = [], catches: Catch[] = [], dives: { step: number; t: number; n: number }[] = [], looks: { t: number; tight: number; alike: number }[] = []
  let first = 0, at = 0, scene = arena, ghost = arena, spare = arena // the live match is arena; ghost shows an earlier moment, spare answers questions about others
  let chosen = 0, follow: Side = "prey", until = -1, old: ArrayLike<number> = [], before = { ...arena.falcon }, lost = new Set<number>()
  const end = () => first + tape.length - 1, shot = (step: number) => tape[step - first]
  const record = (caught: number[]) => { tape.push({ pos: Float32Array.from(arena.pos), vel: Float32Array.from(arena.vel), falcon: { ...arena.falcon }, time: arena.time, caught }); if (tape.length > KEEP) { tape.shift(); first++ } }
  function load(a: Arena, step: number) { const s = shot(step); a.pos.set(s.pos); a.vel.set(s.vel); Object.assign(a.falcon, s.falcon); a.time = s.time; (a as unknown as { look(): void }).look(); return a }
  function seek(step: number) {
    at = clamp(step, first, end())
    scene = at === end() ? arena : load(ghost, at)
    const p = shot(Math.max(first, at - 1))
    old = p.pos
    before = p.falcon
    lost = new Set(shot(at).caught)
    for (const i of lost) keen.delete(i)
  }
  let round = 0, redo = false
  function restart() {
    redo = false
    arena = new Arena(rules, seed); ghost = new Arena(rules, seed); spare = new Arena(rules, seed)
    owed = first = tape.length = catches.length = dives.length = looks.length = 0
    until = -1
    if (chosen >= arena.n) chosen = 0
    record([])
    seek(0)
    forget()
    const q = new URLSearchParams()
    for (const s of SIDES) if (sides[s].id !== MINE) q.set(s, sides[s].id)
    if (world.value && world.value !== "Official") q.set("world", world.value)
    const to = `${location.pathname}${q.size ? `?${q}` : ""}${location.hash}`
    // Safari refuses when the address changes too often
    if (to !== location.pathname + location.search + location.hash) try { window.history.replaceState(null, "", to) } catch { /* it stays as it was */ }
    round++
    think()
    stale = true
    if (!testing) { $("chart-test").hidden = true; says("measured", "Whole one-minute matches, played in the background.") }
  }
  function advance() {
    if (at < end()) { seek(at + 1); if (at === until) { until = -1; play(false); says("moment", "The moment before the catch. Look at what its head was busy with.") } return }
    const had = arena.dives, caught = arena.step(sides.prey.pilot.act(arena.preyObs, arena.n), sides.predator.pilot.act(arena.predatorObs, 1)), step = end() + 1, t = arena.time
    if (arena.dives > had) dives.push({ step, t, n: 0 })
    if (caught.length && dives.length && arena.falcon.wait > rules.diveWait - 0.45) dives.at(-1)!.n += caught.length
    arena.lost.forEach((l, k) => catches.push({ step, t, i: caught[k], ...l }))
    record(caught)
    if (step % 10 === 0) { const s = shape(arena); looks.push({ t, tight: s.tight, alike: Math.max(0, s.alignment) }) }
    seek(step)
  }
  const go = (step: number) => { play(false); until = -1; says("moment", ""); seek(step); think(); stale = true }

  // ---- Inside one head. Every answer comes from asking the model again with something hidden or moved
  let read = { say: [0, 0, 0], who: [] as { i: number; share: number }[] }
  const SPAN = 120 // six seconds of decisions
  const width = (side: Side) => (side === "prey" ? PREY_OBS : PREDATOR_OBS), sees = (a: Arena, side: Side, i: number) => (side === "prey" ? a.preyObs.subarray(i * PREY_OBS, (i + 1) * PREY_OBS) : a.predatorObs)
  const gap = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  let story = new Map<number, { how: number[]; push: number[] }>(), stale = true
  const forget = () => { story = new Map(); told = undefined; keen.clear(); view = undefined }
  // Attention over the last moments, so that the order does not jump
  const keen = new Map<number, number>()
  let view: [number, number, number] | undefined
  function think() {
    const side = follow, { pilot } = sides[side], w = width(side), obs = sees(scene, side, chosen).slice(), parts = PARTS[side]
    const others = Array.from(side === "prey" ? scene.near.subarray(chosen * NEAR, (chosen + 1) * NEAR) : scene.watched), slot = side === "prey" ? 4 : FACTS, from = side === "prey" ? 10 : OWN
    const all = new Float32Array((1 + others.length) * w)
    for (let k = 0; k <= others.length; k++) all.set(obs, k * w)
    others.forEach((_, k) => { const a = (1 + k) * w + from + k * slot; all.fill(0, a, a + slot) })
    const out = pilot.act(all, 1 + others.length), say = answer(side, out, 0), who = others.map((i, k) => ({ i, share: i < 0 ? 0 : gap(say, answer(side, out, k + 1)) })), total = who.reduce((a, b) => a + b.share, 0) || 1
    read = { say, who: who.map((x) => ({ i: x.i, share: x.share / total })) }
    const fresh = keen.size ? 0.12 : 1
    for (const [i, v] of keen) if (lost.has(i) || v < 0.005) keen.delete(i); else keen.set(i, v * (1 - fresh))
    for (const x of read.who) if (x.i >= 0 && !lost.has(x.i)) keen.set(x.i, (keen.get(x.i) ?? 0) + x.share * fresh)
    // The last six seconds of the same animal: how much each part of what it saw changed its decision
    const born = side === "prey" ? Math.max(first, ...catches.filter((x) => x.i === chosen && x.step <= at).map((x) => x.step)) : first
    const need: number[] = [], most = side === "prey" ? 12 : 5 // a little at a time
    for (let s = at - (at % 2); s >= Math.max(born, at - SPAN); s -= 2) if (!story.has(s) && need.length < most) need.push(s)
    if (need.length) {
      const rows = 1 + parts.length, ask = new Float32Array(need.length * rows * w)
      need.forEach((s, k) => { const o = sees(s === end() ? arena : load(spare, s), side, chosen); for (let r = 0; r < rows; r++) { ask.set(o, (k * rows + r) * w); if (r) for (const [a, b] of parts[r - 1].at) ask.fill(0, (k * rows + r) * w + a, (k * rows + r) * w + b) } })
      const got = pilot.act(ask, need.length * rows)
      need.forEach((s, k) => { const plain = answer(side, got, k * rows); const without = parts.map((_, r) => answer(side, got, k * rows + r + 1)); story.set(s, { how: without.map((v) => gap(plain, v)), push: without.map((v) => plain[0] - v[0]) }) })
    }
    from_ = born
    more = need.length === most
    for (const s of story.keys()) if (s < at - 2 * SPAN) story.delete(s)
  }
  let from_ = 0, more = false
  // The next two seconds, flown by a worker: as it is, and as it would be if the followed one were blind to something
  let told: Told | undefined, seer: Worker | undefined, busy = 0, resting = 0, painting = false, calm = 0
  function recast() {
    seer?.terminate()
    seer = new Worker(new URL("./lab-worker.ts", import.meta.url), { type: "module" })
    seer.onmessage = ({ data }: MessageEvent<Told & Painted & { error?: string }>) => {
      if (data.error) { busy = 0; painting = false; return }
      // It rests for as long as it worked, so that it never takes a whole core
      if (data.futures) { resting = performance.now() + (performance.now() - busy); busy = 0 } else painting = false
      if (data.round !== round) return
      if (data.futures && data.side === follow && data.who === (follow === "prey" ? chosen : 0)) { told = data; calm = 0; tellFuture() }
      if (data.kind && paint.value === "drive") { kind = data.kind; calm = 0; tellDrive() }
    }
    seer.postMessage({ cast: { prey: sides.prey.flyer, predator: sides.predator.flyer } })
    busy = resting = 0
    painting = false
    told = undefined
  }
  const targets = () => [...keen].map(([i, share]) => ({ i, share })).filter((x) => x.share > 0.03).sort((a, b) => b.share - a.share).slice(0, 3)
  function foresee() {
    const s = shot(at), now = { round, rules: { ...rules }, pos: s.pos, vel: s.vel, falcon: s.falcon }
    if (paint.value === "drive" && !painting) { painting = true; seer!.postMessage({ paint: now satisfies Moment }) }
    // While the match stands still, the answer for this moment stays true
    if (busy || (running ? performance.now() < resting : told?.step === at)) return !running && told?.step === at
    busy = performance.now()
    seer!.postMessage({ ask: { ...now, step: at, side: follow, who: follow === "prey" ? chosen : 0, target: targets()[0]?.i ?? -1 } satisfies Ask })
    return false
  }

  // ---- The whole flock: what each bird is reacting to
  const paint = { value: "drive" }
  let kind: Uint8Array = new Uint8Array(0)
  function drivers() {
    if (paint.value === "drive") return // the worker answers this one
    const n = scene.n
    kind = new Uint8Array(n)
    if (paint.value === "shelter") { for (let i = 0; i < n; i++) kind[i] = scene.crowd[i] >= 3 ? 2 : 0; tell([["blue", "3 or more close neighbours", kind.filter((k) => k === 2).length / n], ["ink", "Fewer: easier to catch", kind.filter((k) => !k).length / n]]); return }
    if (paint.value === "none") { tell([]); return }
  }
  function tellDrive() {
    const n = kind.length, share = (v: number) => kind.reduce((a, k) => a + +(k === v), 0) / n
    tell([["red", "The falcon", share(1)], ["blue", "Their neighbours", share(2)], ["ink", "The edges, or nothing much", share(0)]])
  }
  let legend = ""
  function tell(all: [string, string, number][]) {
    const box = $("legend"), key = all.map((a) => a[1]).join() + paint.value
    if (key !== legend) { legend = key; box.replaceChildren(...all.map(([c, name]) => { const s = el("span", "", `hue ${c}`); s.append(el("b"), ` ${name}`); return s })) }
    all.forEach(([, , v], k) => says(box.children[k].querySelector("b")!, `${Math.round(v * 100)}%`))
  }

  // ---- Drawing
  const sky = $<HTMLCanvasElement>("arena"), layer = (id: string) => $<HTMLInputElement>(id).checked
  let zoom = 1, left = 0, top = 0
  function drawSky(part: number) {
    const { g, w, h } = sheet(sky, 1), { width: W, height: H } = rules, { pos, vel, n, falcon: f } = scene
    zoom = Math.min((w - 30) / (2 * W), (h - 24) / (2 * H)); left = (w + 26) / 2; top = (h - 20) / 2
    const X = (x: number) => left + x * zoom, Y = (y: number) => top - y * zoom, spot = (i: number): [number, number] => (lost.has(i) ? [X(pos[i * 2]), Y(pos[i * 2 + 1])] : [X(old[i * 2] + (pos[i * 2] - old[i * 2]) * part), Y(old[i * 2 + 1] + (pos[i * 2 + 1] - old[i * 2 + 1]) * part)])
    const l = X(-W), rr = X(W), t = Y(H), b = Y(-H)
    g.lineWidth = 1; g.strokeStyle = C.line
    for (const [by, a] of [[0.1, 0.28], [0.5, 0.75]]) { g.globalAlpha = a; g.beginPath(); for (let k = Math.ceil(-W / by); k * by <= W; k++) { const x = Math.round(X(k * by)) + 0.5; g.moveTo(x, t); g.lineTo(x, b) } for (let k = Math.ceil(-H / by); k * by <= H; k++) { const y = Math.round(Y(k * by)) + 0.5; g.moveTo(l, y); g.lineTo(rr, y) } g.stroke() }
    g.globalAlpha = 1; g.strokeStyle = C.soft; g.strokeRect(Math.round(l) + 0.5, Math.round(t) + 0.5, Math.round(rr - l), Math.round(b - t))
    for (let k = Math.ceil(-W); k <= W; k++) write(g, String(k), X(k), b + 16, "center", C.soft, 13)
    for (let k = Math.ceil(-H); k <= H; k++) write(g, String(k), l - 7, Y(k) + 4, "right", C.soft, 13)
    const fx = X(before.x + (f.x - before.x) * part), fy = Y(before.y + (f.y - before.y) * part)
    if (layer("heat")) { g.fillStyle = C.red; g.globalAlpha = 0.14; for (const m of catches) if (m.step <= at) { g.beginPath(); g.arc(X(m.x), Y(m.y), 0.09 * zoom, 0, 7); g.fill() } g.globalAlpha = 1 }
    if (layer("links")) { g.strokeStyle = C.soft; g.globalAlpha = 0.35; g.beginPath(); for (let i = 0; i < n; i++) for (let k = 0; k < NEAR; k++) { const j = scene.near[i * NEAR + k]; if (j < 0) break; g.moveTo(...spot(i)); g.lineTo(...spot(j)) } g.stroke(); g.globalAlpha = 1 }
    if (layer("trails")) for (const [who, c, from] of [["falcon", C.red, first], ["bird", C.ink, from_]] as const) {
      if (who === "bird" && follow !== "prey") continue
      g.strokeStyle = c; g.lineWidth = 2
      let last: [number, number] | undefined
      for (let s = Math.max(from, at - 40); s <= at; s++) { const q = shot(s), p: [number, number] = s === at ? (who === "falcon" ? [fx, fy] : spot(chosen)) : who === "falcon" ? [X(q.falcon.x), Y(q.falcon.y)] : [X(q.pos[chosen * 2]), Y(q.pos[chosen * 2 + 1])]; if (last) { g.globalAlpha = (1 - (at - s) / 40) * 0.7; g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke() } last = p }
      g.globalAlpha = 1
    }
    const [cx, cy] = follow === "prey" ? spot(chosen) : [fx, fy]
    // Whom the followed one attends to: the thicker the line, the more it matters
    g.strokeStyle = C.ink
    for (const o of read.who) if (o.i >= 0 && o.share > 0.03) { g.globalAlpha = 0.3 + 0.6 * Math.min(1, o.share * 2); g.lineWidth = 1 + 6 * o.share; g.beginPath(); g.moveTo(cx, cy); g.lineTo(...spot(o.i)); g.stroke() }
    g.globalAlpha = 1
    if (follow === "prey") { g.setLineDash([3, 5]); g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, rules.sight * zoom, 0, 7); g.stroke(); g.setLineDash([]) }
    const size = clamp(0.034 * zoom, 4, 12), way = (i: number) => Math.atan2(vel[i * 2 + 1], vel[i * 2])
    ;[C.ink, C.red, C.blue].forEach((c, k) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < n; i++) if ((kind[i] ?? 0) === k) dart(g, ...spot(i), way(i), size); g.fill() })
    g.fillStyle = C.red; g.strokeStyle = C.sheet; g.lineWidth = 3; g.beginPath(); dart(g, fx, fy, Math.atan2(f.vy, f.vx), size * (f.dive > 0 ? 2.7 : 2.3)); g.stroke(); g.fill()
    g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, size * (follow === "prey" ? 2 : 3), 0, 7); g.stroke()
    // The birds the falcon is after, first to third
    if (follow === "predator") targets().forEach((o, k) => { const [x, y] = spot(o.i); g.lineWidth = 2; g.beginPath(); g.arc(x, y, size * 1.7, 0, 7); g.stroke(); badge(g, x + size * 2.4, y - size * 2.4, k + 1, 9) })
  }
  const badge = (g: CanvasRenderingContext2D, x: number, y: number, n: number, s: number) => { g.fillStyle = C.ink; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); write(g, String(n), x, y + s * 0.42, "center", C.sheet, s * 1.3, 700) }
  const time = (k: number) => `${(k * STEP).toFixed(1)} s`
  const WAYS: Record<Side, [string, () => string][]> = {
    prey: [["What it will probably do", () => C.ink], ["If blind to the falcon", () => C.red], ["If blind to neighbours", () => C.blue]],
    predator: [["What it will probably do", () => C.red], ["If bird 1 were not there", () => C.ink]],
  }
  function tellFuture() {
    const side = follow, t = told, ways = WAYS[side], box = $("futures")
    if (box.dataset.side !== side) { box.dataset.side = side; box.replaceChildren(...ways.map(([name], k) => { const li = el("li", "", side === "prey" ? ["ink", "red dashed", "blue dashed"][k] : ["red", "ink dashed"][k]); const b = el("b", "–"); b.dataset.fits = side === "prey" ? "caught in 1.8 s\nno difference" : "catches 8 birds\ncatches nothing"; li.append(el("span", name), b); return li })) }
    if (!t) return
    const [now, ...rest] = t.futures, end_ = (f: typeof now) => f.path.at(-1)!, birds = (n: number) => (n ? `catches ${n} bird${n > 1 ? "s" : ""}` : "catches nothing")
    const outcome = (f: typeof now) => (side === "predator" ? birds(f.catches.length) : f.caught ? `caught in ${time(f.caught)}` : "gets away")
    ;[now, ...rest].forEach((f, k) => {
      const same = k && !!f.caught === !!now.caught && f.catches.length === now.catches.length && Math.hypot(end_(f)[0] - end_(now)[0], end_(f)[1] - end_(now)[1]) < 0.12
      const b = box.children[k].querySelector("b")!
      says(b, same ? "no difference" : outcome(f))
      b.classList.toggle("bad", !same && side === "prey" && !!f.caught)
    })
  }

  function drawFuture(part: number) {
    const side = follow, t = told, ways = WAYS[side], { pos } = scene
    chart("future", (g, w, h) => {
      const spot = (i: number): [number, number] => (lost.has(i) ? [pos[i * 2], pos[i * 2 + 1]] : [old[i * 2] + (pos[i * 2] - old[i * 2]) * part, old[i * 2 + 1] + (pos[i * 2 + 1] - old[i * 2 + 1]) * part]), fal: [number, number] = [before.x + (scene.falcon.x - before.x) * part, before.y + (scene.falcon.y - before.y) * part], mine = side === "prey" ? spot(chosen) : fal
      // Show all the paths, and the falcon if it is not too far
      const all = [mine, ...(t ? t.futures.flatMap((f) => f.path) : []), ...(side === "prey" && Math.hypot(fal[0] - mine[0], fal[1] - mine[1]) < 1.1 ? [fal] : [])], xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)], goal = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, Math.max(0.6, (hi[0] - lo[0]) / 2 + 0.14, ((hi[1] - lo[1]) / 2 + 0.14) * (w / h))]
      view = view ? (view.map((v, k) => v + (goal[k] - v) * 0.06) as [number, number, number]) : t ? (goal as [number, number, number]) : undefined
      const mid = view ?? goal, half = [mid[2], (mid[2] * h) / w], u = w / 2 / mid[2], X = (x: number) => w / 2 + (x - mid[0]) * u, Y = (y: number) => h / 2 - (y - mid[1]) * u, size = clamp(0.03 * u, 4, 9)
      g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip()
      g.strokeStyle = C.rule; g.lineWidth = 1; g.beginPath(); for (let k = Math.ceil((mid[0] - half[0]) * 4); k <= (mid[0] + half[0]) * 4; k++) { g.moveTo(X(k / 4), 0); g.lineTo(X(k / 4), h) } for (let k = Math.ceil((mid[1] - half[1]) * 4); k <= (mid[1] + half[1]) * 4; k++) { g.moveTo(0, Y(k / 4)); g.lineTo(w, Y(k / 4)) } g.stroke()
      g.strokeStyle = C.soft; g.strokeRect(X(-rules.width), Y(rules.height), 2 * rules.width * u, 2 * rules.height * u)
      const near = new Set(side === "prey" ? read.who.map((x) => x.i) : [])
      for (const on of [false, true]) { g.fillStyle = on ? C.blue : C.mute; g.beginPath(); for (let i = 0; i < scene.n; i++) if (!(side === "prey" && i === chosen) && near.has(i) === on) dart(g, X(spot(i)[0]), Y(spot(i)[1]), Math.atan2(scene.vel[i * 2 + 1], scene.vel[i * 2]), size); g.fill() }
      const from = t ? clamp(at - t.step, 0, 30) : 0, line = (p: [number, number][], c: string, wide: number, dash: number[]) => { g.strokeStyle = c; g.lineWidth = wide; g.lineJoin = g.lineCap = "round"; g.setLineDash(dash); g.beginPath(); g.moveTo(X(mine[0]), Y(mine[1])); p.slice(from + 1).forEach(([x, y]) => g.lineTo(X(x), Y(y))); g.stroke(); g.setLineDash([]); g.lineCap = "butt" }
      const cross = (x: number, y: number, c: string) => { const s = 6; for (const [col, wd] of [[C.sheet, 6], [c, 3]] as const) { g.strokeStyle = col; g.lineWidth = wd; g.beginPath(); g.moveTo(X(x) - s, Y(y) - s); g.lineTo(X(x) + s, Y(y) + s); g.moveTo(X(x) + s, Y(y) - s); g.lineTo(X(x) - s, Y(y) + s); g.stroke() } }
      if (t) {
        if (side === "prey") { const o = t.futures[0].other.slice(from); g.strokeStyle = C.red; g.lineWidth = 9; g.globalAlpha = 0.22; g.lineJoin = g.lineCap = "round"; g.beginPath(); o.forEach(([x, y]) => g.lineTo(X(x), Y(y))); g.stroke(); g.globalAlpha = 1; g.lineCap = "butt" }
        for (let k = t.futures.length - 1; k >= 0; k--) {
          const f = t.futures[k], c = ways[k][1](), last = f.path.at(-1)!, prev = f.path.at(-3) ?? f.path[0]
          line(f.path, c, k ? 2 : 3.5, k ? [6, 5] : [])
          if (side === "predator") { if (!k) f.catches.forEach((x) => cross(x.x, x.y, C.ink)) } else if (f.caught) cross(last[0], last[1], c)
          if (!f.caught) { g.fillStyle = c; g.beginPath(); dart(g, X(last[0]), Y(last[1]), Math.atan2(last[1] - prev[1], last[0] - prev[0]), size * 0.8); g.fill() }
        }
      }
      const f = scene.falcon
      g.strokeStyle = C.sheet; g.lineWidth = 3; g.fillStyle = C.red; g.beginPath(); dart(g, X(fal[0]), Y(fal[1]), Math.atan2(f.vy, f.vx), size * 2.1); g.stroke(); g.fill()
      if (side === "prey") { g.fillStyle = C.ink; g.beginPath(); dart(g, X(mine[0]), Y(mine[1]), Math.atan2(scene.vel[chosen * 2 + 1], scene.vel[chosen * 2]), size * 1.5); g.stroke(); g.fill() }
      else targets().forEach((o, k) => badge(g, X(spot(o.i)[0]), Y(spot(o.i)[1]) - 14, k + 1, 7))
      g.restore()
    })
  }
  // One row for each thing: its name, the last six seconds, and its value now
  const rows = (id: string, names: { name: string; hue: "red" | "blue" | "soft" | "ink" }[]) => { const box = $(id), key = names.map((n) => n.name).join(); if (box.dataset.key !== key) { box.dataset.key = key; box.replaceChildren(...names.map((n) => { const li = el("li"); li.append(el("span", n.name), document.createElement("canvas"), el("b", "–")); return li })) } return [...box.children].map((li) => ({ c: li.children[1] as HTMLCanvasElement, v: li.children[2] as HTMLElement })) }
  const spark = (c: HTMLCanvasElement, v: HTMLElement, at_: [number, number][], x: [number, number], most: number, hue: () => string, show: (v: number) => string) => {
    chart(c, (g, w, h, p) => {
      const X = (t: number) => ((t - x[0]) / (x[1] - x[0])) * (w - 4), Y = (y: number) => h - 2 - (y / most) * (h - 5)
      g.strokeStyle = C.rule; g.lineWidth = 1; g.beginPath(); g.moveTo(0, h - 1.5); g.lineTo(w, h - 1.5); g.stroke()
      let now = at_.at(-1)
      if (now) {
        const line = () => { g.beginPath(); at_.forEach(([t, y]) => g.lineTo(X(t), Y(y))) }
        g.strokeStyle = g.fillStyle = hue(); line(); g.lineTo(X(now[0]), h - 2); g.lineTo(X(at_[0][0]), h - 2); g.globalAlpha = 0.18; g.fill(); g.globalAlpha = 1; line(); g.lineWidth = 1.8; g.lineJoin = "round"; g.stroke()
        if (p) now = at_.reduce((a, b) => (Math.abs(X(b[0]) - p.x) < Math.abs(X(a[0]) - p.x) ? b : a))
        g.beginPath(); g.arc(X(now[0]), Y(now[1]), 3, 0, 7); g.fill()
      }
      says(v, now ? show(now[1]) : "–")
    })
  }
  function drawReasons() {
    drawPushes()
    const parts = PARTS[follow], seen = [...story].filter(([s]) => s <= at && s >= Math.max(from_, at - SPAN)).sort((a, b) => a[0] - b[0]), most = Math.max(0.5, ...seen.flatMap(([, v]) => v.how))
    rows("reasons", parts).forEach(({ c, v }, k) => spark(c, v, seen.map(([s, all]) => [s, all.how[k]]), [at - SPAN, at], most, () => C[parts[k].hue], (x) => (x < 0.1 ? "nothing" : x < 0.5 ? "a little" : x < 1.2 ? "clearly" : "a lot")))
    const [a, b, d] = read.say, f = scene.falcon, now = story.get(at - (at % 2))?.how ?? [], top = now.indexOf(Math.max(...now))
    const why = ["due to the falcon", "due to its neighbours", "due to the edge", ""][now[top] > 0.15 ? top : 3], turn = Math.abs(a) < 0.12 ? "Flying straight on" : `Turning ${a > 0 ? "left" : "right"}${Math.abs(a) > 0.7 ? " sharply" : Math.abs(a) < 0.35 ? " a little" : ""}`
    // Two lines, whatever there is to say, so that what is below stays where it is
    const pace = b > 0.3 ? "speeding up" : b < -0.3 ? "slowing down" : "", because = why && (Math.abs(a) >= 0.12 || pace) ? why : "", more = [pace, because && `mostly ${because}`].filter(Boolean).join(", ")
    const [first_, second] = follow === "prey" ? [turn, more] : f.dive > 0 ? ["Diving now", ""] : f.wait > 0.05 ? ["Following bird 1", `It can dive again in ${f.wait.toFixed(1)} s`] : ["Ready to dive", `${Math.round(d * 100)}% sure`]
    says("says", first_); says("says-why", second && second[0].toUpperCase() + second.slice(1))
  }
  // Birds: a tug of war between left and right. The falcon: which birds it is after
  function drawPushes() {
    const box = $("pushes"), side = follow
    says("pushes-title", side === "prey" ? "What pushes it left or right" : "Which birds it is after")
    says("pushes-say", side === "prey" ? "How much further each one makes it turn. Longest bar: a full turn of the wheel." : "Share of its attention. The numbers are on the birds in the match.")
    if (side === "prey") {
      const parts = PARTS.prey, now = story.get(at - (at % 2))?.push ?? [0, 0, 0, 0]
      if (box.dataset.side !== side) { box.dataset.side = side; box.className = "tug"; box.replaceChildren(...["", ...parts.map((p) => p.name), "All together"].map((name, k) => { const li = el("li", "", ["ends", "red", "blue", "soft", "soft", "ink"][k]); li.append(el("span", name)); if (k) li.append(el("i")); else li.append(el("em", "Left"), el("em", "Right")); return li })) }
      ;[...now, read.say[0]].forEach((v, k) => { const i = box.children[k + 1].children[1] as HTMLElement, s = clamp(v, -1, 1); i.style.setProperty("--from", `${50 - Math.max(0, s) * 50}%`); i.style.setProperty("--long", `${Math.abs(s) * 50}%`) })
      return
    }
    const all = targets()
    if (box.dataset.side !== side || box.childElementCount !== 3) { box.dataset.side = side; box.className = "targets"; box.replaceChildren(...[1, 2, 3].map((n) => { const li = el("li"); li.append(el("b", String(n)), el("i"), el("span")); return li })) }
    ;[0, 1, 2].forEach((k) => { const o = all[k], li = box.children[k] as HTMLElement; li.style.visibility = o ? "" : "hidden"; if (!o) return; const d = Math.hypot(scene.pos[o.i * 2] - scene.falcon.x, scene.pos[o.i * 2 + 1] - scene.falcon.y), c = scene.crowd[o.i]; li.style.setProperty("--v", String(o.share)); says(li.children[2] as HTMLElement, `${Math.round(o.share * 100)}%, ${d.toFixed(2)} away, ${c ? `${c} bird${c > 1 ? "s" : ""} close to it` : "alone"}`) })
  }
  const usual = () => (world.value === "Official" ? board.prey.find((e) => e.id === sides.prey.id)?.everyone[sides.predator.id] : undefined), secs = (v: number) => `${Math.round(v)} s`
  function drawCharts() {
    const now = scene.time, till = catches.filter((c) => c.step <= at), span: [number, number] = [Math.max(0, now - 60), Math.max(60, now)]
    { // caught a minute, over the last minute
      const often = usual(), all: [number, number][] = []
      let a = 0, b = 0
      for (let t = 0.5; t <= now; t += 0.5) { while (b < till.length && till[b].t <= t) b++; while (a < b && till[a].t < t - 10) a++; if (t >= span[0]) all.push([t, ((b - a) / Math.min(10, t)) * 60]) }
      const high = Math.ceil((Math.max(20, often ?? 0, ...all.map((p) => p[1])) * 1.05) / 20) * 20
      lines("chart-rate", () => ({ lines: [{ name: "", colour: C.red, at: all, fill: true }], x: span, y: [0, high], xs: secs, ys: (v) => String(Math.round(v)), mark: often === undefined ? undefined : { v: often, name: `usual: ${Math.round(often)}` } }))
      says("rate", all.length ? String(Math.round(all.at(-1)![1])) : "–")
    }
    { // what each dive brought
      const done = dives.filter((d) => d.step <= at - 8), n = [0, 0, 0, 0, 0, 0]
      for (const d of done) n[Math.min(5, d.n)]++
      columns("chart-dives", () => n.map((v, k) => ({ name: k === 5 ? "5+" : String(k), v, colour: k ? C.red : C.mute, text: done.length ? `${Math.round((v / done.length) * 100)}%` : "" })))
      says("dives", done.length ? mean(done.map((d) => d.n)).toFixed(1) : "–")
    }
    { // how many are left after so many seconds: birds still flying count for as long as they have flown (Kaplan-Meier)
      const born = new Float64Array(scene.n), far = Math.max(20, Math.ceil(now / 20) * 20), curve: [number, number][] = [[0, 1]]
      for (const c of till) born[c.i] = c.t
      const flying = Array.from(born, (t) => now - t).sort((x, y) => x - y), ends = till.map((c) => c.age).sort((x, y) => x - y)
      let share = 1, half: number | undefined, a = 0
      ends.forEach((t, k) => { while (a < flying.length && flying[a] < t) a++; curve.push([t, share]); share *= 1 - 1 / Math.max(1, ends.length - k + flying.length - a); curve.push([t, share]); if (half === undefined && share <= 0.5) half = t })
      curve.push([now, share])
      lines("chart-life", () => ({ lines: [{ name: "", colour: C.ink, at: curve }], x: [0, far], y: [0, 1], xs: secs, ys: (v) => `${Math.round(v * 100)}%` }))
      says("half", half !== undefined ? `half by ${Math.round(half)} s` : now > 1 ? `${Math.round(share * 100)}% at ${Math.round(now)} s` : "–")
    }
    const seen = looks.filter((l) => l.t <= now && l.t >= span[0])
    rows("flocking", [{ name: "In tight groups", hue: "ink" }, { name: "Same direction", hue: "ink" }]).forEach(({ c, v }, k) => spark(c, v, seen.map((l) => [l.t, k ? l.alike : l.tight]), span, 1, () => C.ink, (x) => `${Math.round(x * 100)}%`))
    says("clock", `${Math.floor(now / 60)}:${String(Math.floor(now % 60)).padStart(2, "0")}`)
    says("caught", String(till.length))
  }
  // The whole match on one line. Each bar is a dive, as tall as what it caught
  const slide = $<HTMLInputElement>("time")
  let held = false
  function drawTime() {
    const hi = Math.max(end(), first + 1200)
    slide.min = String(first); slide.max = String(hi)
    if (!held) slide.value = String(at)
    chart("timeline", (g, w, h) => {
      const X = (s: number) => 1 + ((s - first) / (hi - first)) * (w - 2), b = h - 16, most = Math.max(3, ...dives.map((d) => d.n)), wide = clamp((w / (hi - first)) * 12, 2, 7)
      g.fillStyle = C.rule; g.fillRect(0, b, X(end()), 2)
      const gap = [5, 10, 20, 30, 60].find((v) => (X(first + v * 20) - X(first)) > 44) ?? 60
      for (let t = Math.ceil((first * STEP) / gap) * gap; t / STEP <= hi; t += gap) write(g, `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`, clamp(X(t / STEP), 12, w - 14), h - 2, "center")
      for (const d of dives) if (d.step >= first) { const t = d.n ? 5 + (d.n / most) * (b - 8) : 4; g.globalAlpha = d.step <= at ? 1 : 0.4; g.fillStyle = d.n ? C.red : C.mute; g.fillRect(X(d.step) - wide / 2, b - t, wide, t) }
      g.globalAlpha = 1; g.fillStyle = C.ink; g.fillRect(X(at) - 1, 0, 2, b + 3); g.beginPath(); g.arc(X(at), 4, 4, 0, 7); g.fill()
    })
    const late = at < end()
    $("live").hidden = !late
    sky.classList.toggle("past", late)
  }
  slide.addEventListener("pointerdown", () => (held = true))
  for (const k of ["pointerup", "pointercancel", "change"]) slide.addEventListener(k, () => (held = false))
  slide.addEventListener("input", () => go(+slide.value))
  $("live").addEventListener("click", () => { go(end()); play(true) })
  // Back to just before a catch, inside the head of the bird that was caught
  $("last-catch").addEventListener("click", () => {
    const c = [...catches].reverse().find((x) => x.step < at - 2 - (until > 0 ? until - at : 0) && x.step > first + 5)
    if (!c) { says("moment", "Nothing was caught before this moment."); return }
    const start = Math.max(first, c.step - 40, c.step - Math.floor(c.age / STEP) + 1)
    chosen = c.i
    go(start)
    look("prey")
    until = c.step - 1
    says("moment", `This bird is about to be caught, at ${Math.floor(c.t / 60)}:${String(Math.floor(c.t % 60)).padStart(2, "0")}.`)
    play(true)
  })

  let last = 0, thought = 0, surveyed = 0, settled = false
  function frame(now: number) {
    requestAnimationFrame(frame)
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (!document.hidden && !$("view-models").hidden) compare.animate(now)
    if (document.hidden || $("view-match").hidden) return
    if (running) {
      owed += (dt * (until > 0 ? Math.min(0.5, speed) : speed)) / STEP
      const t = performance.now()
      while (owed >= 1 && running) { advance(); owed--; if (performance.now() - t > 24) { owed = Math.min(owed, 0.99); break } }
    }
    if (redo) restart()
    if (running || stale) calm = 0
    if ((running && now - thought > 100) || stale) { thought = now; think(); drawReasons(); drawCharts(); drawTime() }
    if (now - surveyed > 200 && (running || !settled) || stale) { surveyed = now; settled = !!foresee(); drivers() }
    stale = more
    // Nothing moves for a while: nothing to draw
    if (calm++ > 90) return
    drawSky(running ? Math.min(1, owed) : 1)
    drawFuture(running ? Math.min(1, owed) : 1)
  }

  // ---- Controls
  const pause = $("pause"), play = (on: boolean) => { if (running !== on) stale = true; running = on; if (!on) owed = 0; pause.querySelector("use")!.setAttribute("href", `/icons.svg#${on ? "pause" : "play"}`); pause.setAttribute("aria-label", on ? "Pause" : "Play") }
  pause.addEventListener("click", () => { says("moment", ""); play(!running) })
  $("one").addEventListener("click", () => { play(false); until = -1; says("moment", ""); advance(); stale = true })
  $("again").addEventListener("click", () => { seed++; restart(); play(true) })
  document.querySelectorAll<HTMLInputElement>("[name=paint]").forEach((x) => { if (x.checked) paint.value = x.value; x.addEventListener("change", () => { paint.value = x.value; legend = ""; stale = true }) })
  document.querySelectorAll<HTMLInputElement>("[name=speed]").forEach((x) => { if (x.checked) speed = +x.value; x.addEventListener("change", () => (speed = +x.value)) })
  addEventListener("keydown", (e) => { const t = e.target as HTMLElement; if ($("view-match").hidden || /^(INPUT|SELECT|BUTTON|A|SUMMARY)$/.test(t.tagName)) return; if (e.key === " ") { e.preventDefault(); play(!running) } else if (e.key === "ArrowLeft") go(at - 1); else if (e.key === "ArrowRight") { play(false); advance(); stale = true } })
  const heads = [...document.querySelectorAll<HTMLInputElement>("[name=inside]")], look = (side: Side) => { follow = side; heads.forEach((r) => (r.checked = r.value === side)); forget(); tellFuture(); think(); stale = true }
  heads.forEach((r) => r.addEventListener("change", () => look(r.value as Side)))
  // The same without a mouse: up and down go from bird to bird
  sky.addEventListener("keydown", (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!by) return; e.preventDefault(); chosen = (chosen + by + scene.n) % scene.n; until = -1; look("prey") })
  sky.addEventListener("click", (e) => {
    const x = (e.offsetX - left) / zoom, y = (top - e.offsetY) / zoom, f = Math.hypot(scene.falcon.x - x, scene.falcon.y - y)
    let near = 1e9
    for (let i = 0; i < scene.n; i++) { const d = Math.hypot(scene.pos[i * 2] - x, scene.pos[i * 2 + 1] - y); if (d < near) { near = d; if (d < f) chosen = i } }
    until = -1
    look(f <= near ? "predator" : "prey")
  })
  for (const s of SIDES) menus[s].addEventListener("change", () => use(s, menus[s].value))
  const picker = $<HTMLInputElement>("file"), drop = $("drop")
  picker.addEventListener("change", () => { if (picker.files?.[0]) open(picker.files[0]); picker.value = "" })
  for (const k of ["dragover", "dragleave", "drop"]) document.addEventListener(k, (e) => { e.preventDefault(); drop.classList.toggle("over", k === "dragover"); const f = (e as DragEvent).dataTransfer?.files[0]; if (k === "drop" && f) { location.hash = "yours"; open(f) } })
  for (const id of ["heat", "links", "trails"]) $(id).addEventListener("change", () => (stale = true))

  // ---- Measuring: whole matches in the background, like those of the judge, but from the practice starts: its own are secret
  function measure(tasks: Omit<Task, "id">[], tick: (n: number) => void, stopper?: (halt: (why: Error) => void) => void) {
    return new Promise<Result[]>((yes, no) => {
      const crew = Array.from({ length: Math.min(tasks.length, clamp((navigator.hardwareConcurrency || 4) - 2, 1, 6)) }, () => new Worker(new URL("./lab-worker.ts", import.meta.url), { type: "module" })), out: Result[] = []
      let next = 0, n = 0
      const stop = () => crew.forEach((w) => w.terminate())
      stopper?.((why) => { stop(); no(why) })
      for (const w of crew) {
        const go = () => { if (next < tasks.length) w.postMessage({ ...tasks[next], id: next++ }) }
        w.onerror = () => { stop(); no(new Error("The matches could not run")) }
        w.onmessage = ({ data }) => { if (data.error) { stop(); no(new Error(data.error)); return } out[data.id] = data.result; tick(++n); if (n === tasks.length) { stop(); yes(out) } else go() }
        go()
      }
    })
  }
  const seeds = Array.from({ length: board.seeds }, (_, i) => 1000 + i)
  const buttons = [$<HTMLButtonElement>("measure"), $<HTMLButtonElement>("score-own")]
  let testing = false
  async function test(out: HTMLElement, run: (say: (n: number, of: number) => void) => Promise<string>) {
    testing = true
    buttons.forEach((b) => (b.disabled = true))
    out.textContent = "Playing…"
    try { out.textContent = await run((n, of) => (out.textContent = `Playing… ${n} of ${of} matches`)) } catch (e) { out.textContent = (e as Error).message }
    buttons.forEach((b) => (b.disabled = false))
    testing = false
  }
  buttons[0].addEventListener("click", () => test($("measured"), async (say) => {
    $("chart-test").hidden = true
    const { prey, predator } = sides, often = usual(), r = await measure(seeds.map((seed) => ({ rules: { ...rules }, seed, seconds: board.seconds, prey: prey.flyer, predator: predator.flyer })), (n) => say(n, seeds.length)), c = r.map((x) => x.catches), m = mean(c)
    dots("chart-test", [...c.map((v, k) => ({ v, name: `Match ${k + 1}` })), { v: m, big: true, name: m.toFixed(1) }], () => C.red, often === undefined ? undefined : { v: often, name: `usual ${Math.round(often)}` })
    return `${predator.name} caught ${m.toFixed(1)} ${prey.name} birds a minute on average. Each grey dot is one match.`
  }))
  buttons[1].addEventListener("click", () => test($("own-result"), async (say) => {
    const side = card_, foe = side === "prey" ? "predator" : "prey", me = own[side]!, panel = await Promise.all(board.panel[side].map((id) => choose(foe, id)))
    $("own-against").replaceChildren()
    const tasks = panel.flatMap((p) => seeds.map((seed) => ({ rules: WORLDS.Official.rules, seed, seconds: board.seconds, [side]: me.flyer, [foe]: p.flyer }) as Omit<Task, "id">)), got = await measure(tasks, (n) => { say(n, tasks.length); $("own-card").style.setProperty("--done", String(n / tasks.length)) }, (h) => (halt = h)), score = mean(got.map((r) => r.catches))
    $("own-card").style.setProperty("--done", "0")
    halt = undefined
    me.mark = score
    const place = board[side].filter((e) => (side === "prey" ? e.score < +score.toFixed(1) : e.score > +score.toFixed(1))).length + 1, each = panel.map((p, k) => ({ name: p.name, v: mean(got.slice(k * seeds.length, (k + 1) * seeds.length).map((r) => r.catches)) })), most = Math.max(...each.map((x) => x.v))
    ladder()
    $("own-against").replaceChildren(...each.map((x) => { const li = el("li"), i = el("i"); i.style.setProperty("--v", String(x.v / most)); li.append(el("span", `${side === "prey" ? "Hunted by" : "Hunting"} ${x.name}`), i, el("em", x.v.toFixed(1))); return li }))
    return `About ${Math.round(score)} birds a minute, around place ${place} of ${board[side].length + 1}. The judge uses other starting positions.`
  }))
  $("watch-own").addEventListener("click", async () => { await use(card_, MINE); look(card_); location.hash = "match" })

  // ---- The leaderboard
  let shown: Side = "prey"
  const all = SIDES.flatMap((s) => board[s].flatMap((e) => Object.values(e.worlds))), TICK = 50, END = Math.ceil(Math.max(...all) / TICK) * TICK, x = (v: number) => `${(v / END) * 100}%`
  $("axis").replaceChildren(...Array.from({ length: END / TICK / 2 + 1 | 0 }, (_, k) => { const s = el("span", String(k * TICK * 2)); s.style.setProperty("--x", x(k * TICK * 2)); return s }))
  function table() {
    says("ranks-say", shown === "prey" ? "Birds want to be caught less: a low score is good." : "Falcons want to catch more: a high score is good.")
    $("ranks").replaceChildren(...board[shown].map((e, k) => {
      const row = el("tr"), who = el("td"), more = el("small"), score = el("td", "", "score"), where = el("td", "", "axis"), track = el("div", "", "track"), use = el("button", "Watch", "b") as HTMLButtonElement
      const link = (text: string, href: string) => { const a = el("a", text) as HTMLAnchorElement; a.href = href; return a }
      more.append(e.rule ? "Hand-written rule" : link(e.method, `https://github.com/${REPO}/blob/main/models/${shown}/${encodeURIComponent(e.id)}/method.md`), " · ", e.github ? link(e.author, `https://github.com/${encodeURIComponent(e.github)}`) : e.author)
      if (e.link?.startsWith("https://")) more.append(" · ", link("Paper or code", e.link))
      who.append(el("b", e.name), more); who.title = e.about ?? ""
      score.append(el("b", e.score.toFixed(1)), ` ± ${e.error.toFixed(1)}`)
      track.style.setProperty("--tick", x(TICK))
      const put = (cls: string, v: number, title: string, w = 0) => { const i = el("i", "", cls); i.style.setProperty("--x", x(v)); if (w) i.style.setProperty("--w", x(w)); i.title = title; track.append(i) }
      put("err", e.score, "", e.error * 2); put("fog", e.worlds.Fog, `Fog: ${e.worlds.Fog}`); put("shelter", e.worlds["No shelter"], `No shelter: ${e.worlds["No shelter"]}`); put("score", e.score, `Score: ${e.score} ± ${e.error}`)
      where.append(track)
      use.type = "button"; use.addEventListener("click", () => choosing(shown, e.id))
      const last = el("td"); last.append(use)
      const versus = el("button", "Compare", "b") as HTMLButtonElement
      versus.type = "button"; versus.addEventListener("click", () => { const best = board[shown][k ? 0 : 1].id; compared(shown, e.id, best); location.hash = "models" })
      last.append(versus)
      row.append(el("td", String(k + 1)), who, score, where, el("td", `${nameOf(shown === "prey" ? "predator" : "prey", e.worst)} (${Math.round(e.against[e.worst])})`), last)
      return row
    }))
  }
  const choosing = async (side: Side, id: string) => { await use(side, id); look(side); location.hash = "match"; scrollTo(0, 0) }
  document.querySelectorAll<HTMLInputElement>("[name=ranking]").forEach((r) => r.addEventListener("change", () => { shown = r.value as Side; table() }))
  function pairs() {
    const t = $("pairs"), most = Math.max(...board.prey.flatMap((p) => Object.values(p.everyone))), head = el("tr")
    head.append(el("th", "Birds / Falcons"), ...board.predator.map((q) => { const h = el("th", q.name); h.setAttribute("scope", "col"); return h }))
    t.replaceChildren(head, ...board.prey.map((p) => { const row = el("tr"), h = el("th", p.name); h.setAttribute("scope", "row"); row.append(h, ...board.predator.map((q) => { const cell = el("td"), v = p.everyone[q.id], b = el("button", v === undefined ? "–" : String(Math.round(v))) as HTMLButtonElement; b.type = "button"; b.style.setProperty("--v", String((v ?? 0) / most)); b.title = `Watch ${q.name} hunt ${p.name}: ${v ?? "–"} catches a minute`; b.addEventListener("click", async () => { await use("predator", q.id); await choosing("prey", p.id) }); cell.append(b); return cell })); return row }))
  }

  // ---- Two models side by side
  const compare = startModels(async (side) => { const got = await fetch(`/bench/moments-${side}.bin`); if (!got.ok) throw new Error("The recorded moments could not be loaded"); return { flock: (await fetched("prey", "selfish")).flyer, moments: new Float32Array(await got.arrayBuffer()) } }, (side, id) => { const e = board[side].find((x) => x.id === id); return e && { score: e.score, fog: e.worlds.Fog, bare: e.worlds["No shelter"], habits: e.habits } })
  const card = (side: Side, m: string, id: string) => { const mark = id === MINE ? own[side]?.mark : undefined; const k = board[side].findIndex((e) => e.id === id), e = board[side][k]; says(`${m}-score`, e ? e.score.toFixed(1) : mark?.toFixed(1) ?? "–"); says(`${m}-place`, e ? `place ${k + 1} of ${board[side].length}` : mark === undefined ? "not scored yet" : "your own file"); says(`${m}-about`, e ? (e.rule ? RULES[side][e.id].about : `${e.about ?? e.method}. ${e.method}.`) : "") }
  const two = [$<HTMLSelectElement>("model-a"), $<HTMLSelectElement>("model-b")], kinds = [...document.querySelectorAll<HTMLInputElement>("[name=compared]")], loaded = new Map<string, Known>()
  let kindOf: Side = "prey", ready = false, pairing = 0
  const fetched = async (side: Side, id: string) => { const key = `${side}/${id}`; if (id === MINE) return choose(side, id); if (!loaded.has(key)) loaded.set(key, await choose(side, id)); return loaded.get(key)! }
  async function compared(side: Side, a: string, b: string) {
    kindOf = side; ready = true
    kinds.forEach((r) => (r.checked = r.value === side))
    two.forEach((m, k) => fill(m, side, k ? b : a)); card(side, "model-a", a); card(side, "model-b", b)
    const turn = ++pairing
    $("models").classList.add("busy")
    try { const [x, y] = await Promise.all([fetched(side, a), fetched(side, b)]); if (turn === pairing) await compare(side, x, y) } catch (e) { if (turn === pairing) { $("models").classList.remove("busy"); problem((e as Error).message) } }
  }
  two.forEach(dropdown)
  const pairOf = (side: Side): [string, string] => (side === "prey" ? ["selfish", "Boids"] : ["champion", "Ambusher"])
  kinds.forEach((r) => r.addEventListener("change", () => compared(r.value as Side, ...pairOf(r.value as Side))))
  two.forEach((m) => m.addEventListener("change", () => compared(kindOf, two[0].value, two[1].value)))
  $("compare-own").addEventListener("click", () => { compared(card_, MINE, board[card_][0].id); location.hash = "models" })

  const start = WORLDS[asked.get("world") ?? ""]
  if (start) Object.assign(rules, start.rules)
  show()
  sides = { prey: await choose("prey", asked.get("prey") ?? "selfish"), predator: await choose("predator", asked.get("predator") ?? "champion") }
  for (const s of SIDES) { list(s); menus[s].value = sides[s].id }
  recast()
  restart()
  look("prey")
  table()
  pairs()
  ladder()
  $("fresh").textContent = live ? "Live scores from GitHub" : "Scores saved with this page"
  // One thing at a time: the address says which
  const tabs = [...document.querySelectorAll<HTMLAnchorElement>("[data-view]")], turn = () => { const v = tabs.find((t) => t.hash === location.hash)?.dataset.view ?? "match"; for (const t of tabs) { $(`view-${t.dataset.view}`).hidden = t.dataset.view !== v; if (t.dataset.view === v) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current") } stale = true; if (v === "models" && !ready) compared("prey", ...pairOf("prey")); repaint() }
  addEventListener("hashchange", () => { turn(); scrollTo(0, 0) })
  turn()
  const redress = () => { colours(); repaint(); stale = true }
  new MutationObserver(redress).observe(document.documentElement, { attributeFilter: ["class"] })
  addEventListener("resize", redress)
  requestAnimationFrame(frame)
}
startGlide()
