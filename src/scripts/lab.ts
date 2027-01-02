import { Arena, OFFICIAL, VERSION, DT, NEAR, OWN, FACTS, PREDATOR_OBS, PREY_OBS, SUBSTEPS, WORLDS, shape, type Rules } from "../bench/engine"
import { LIMITS, Model } from "../bench/onnx"
import { RULES, places, type Pilot, type Result, type Side } from "../bench/play"
import type { Ask, Flyer, Moment, Painted, Task, Told } from "./lab-worker"
import { $, C, chart, clamp, colours, columns, dart, dial, dots, el, lines, mean, repaint, says, sheet, write } from "./lab-draw"
import { startBoard, type Board } from "./lab-board"
import { camera, finest } from "./lab-camera"
import { LARGE, spot, unspot, type Moment as Seen, type Place } from "./lab-feathers"
import { MINUTE, startFly, YOU, type Rival } from "./lab-fly"
import { picture, type Film } from "./lab-film"
import { dropdown } from "./lab-pick"
import { startGlide } from "./glide"
import { startModels, type Known } from "./lab-models"
import type { Gym, Lab, Shown } from "./lab-train"
import { PARTS, answer, flier, rule } from "./lab-study"

// Flock Lab: any two models in one sky, what goes on inside them, and the leaderboard
const REPO = "jlamprou/flock-benchmark", LIVE = `https://raw.githubusercontent.com/${REPO}/main/`, HERE = "/bench/"
type Chosen = { id: string; name: string; pilot: Pilot; flyer: Flyer; mark?: number; trained?: boolean; human?: boolean }
const MINE = "_own" // no folder on the leaderboard can have this name
const SIDES: Side[] = ["prey", "predator"], STEP = DT * SUBSTEPS
const NONE: Chosen = { id: "", name: "", pilot: { act: () => [] }, flyer: {} } // somebody that only the code of a visitor knows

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
  let away: { sides: Record<Side, Chosen>; stale: boolean; back(): void } | undefined
  let sides!: Record<Side, Chosen>, seed = 1, arena = new Arena(rules, seed), running = true, speed = 1, owed = 0
  const nameOf = (side: Side, id: string) => board[side].find((e) => e.id === id)?.name ?? id

  // ---- Choosing who flies
  async function choose(side: Side, id: string): Promise<Chosen> {
    if (id === MINE && own[side]) return own[side]!
    if (id === YOU && side === "predator") return you
    if (Object.hasOwn(RULES[side], id)) {
      return { id, name: id, pilot: rule(side, id), flyer: { rule: id } }
    }
    if (!board[side].some((e) => e.id === id)) id = board[side].find((e) => !e.rule)!.id
    const file = await get(`models/${side}/${id}/model.onnx`)
    return { id, name: nameOf(side, id), pilot: flier(new Model(file), side), flyer: { file } }
  }
  const everybody = (side: Side) => [...board[side]].sort((a, b) => +!!a.rule - +!!b.rule).map((e) => ({ id: e.id, name: e.name, by: e.rule ? RULES[side][e.id]?.about : e.author, score: e.score.toFixed(1), group: e.rule ? "Built in" : "Leaderboard" }))
  const menus = Object.fromEntries(SIDES.map((s) => [s, $<HTMLSelectElement>(`pick-${s}`)])) as Record<Side, HTMLSelectElement>
  function fill(menu: HTMLSelectElement, side: Side, was?: string) {
    menu.replaceChildren()
    const group = (label: string, all: [string, string, string?, string?][]) => { if (!all.length) return; const g = document.createElement("optgroup"); g.label = label; for (const [v, t, by, score] of all) { const o = new Option(t, v); if (by) o.dataset.by = by; if (score) o.dataset.score = score; g.append(o) } menu.append(g) }
    if (side === "predator" && menu === menus.predator) group("Fly it yourself", [[YOU, "You", "for one minute"]])
    if (own[side]) group("Yours", [[MINE, own[side]!.name, own[side]!.trained ? "trained here" : "your file"]])
    for (const g of ["Leaderboard", "Built in"]) group(g, everybody(side).filter((e) => e.group === g).map((e) => [e.id, e.name, e.by, e.score]))
    if (was) menu.value = was
  }
  const list = (side: Side) => fill(menus[side], side, home()?.[side].id)
  const problem = (text: string) => { if (/fetch|load failed|network/i.test(text)) text = "Something did not load. Please check your connection and try again."; $("problem").textContent = text; $("problem").hidden = !text }
  async function use(side: Side, id: string) {
    const turn = ++asks[side], had = home()[side], put = (c: Chosen) => { menus[side].value = c.id; if (side === "predator" && !c.human) copilot = c.id; if (away) { away.sides = { ...away.sides, [side]: c }; away.stale = true; return } sides[side] = c; recast(); restart() }
    try { problem(""); const got = await choose(side, id); if (turn === asks[side]) put(got) } catch (e) { if (turn !== asks[side]) return; problem((e as Error).message); put(had) }
  }
  const home = () => (away ? away.sides : sides)
  const asks = { prey: 0, predator: 0 } // the last choice counts, not the last one to arrive
  let halt: ((why: Error) => void) | undefined // stops the test of your model
  // Everybody on the leaderboard, with a place for yours
  function standing(box: HTMLElement, side: Side, name: string, score?: number, doing = "", error = 0) {
    const all: { name: string; v?: number; error: number; rule?: boolean }[] = board[side].map((e) => ({ name: e.name, v: e.score, error: e.error, rule: e.rule })), low = side === "prey", me = { name, v: score, error }, most = Math.max(...all.map((a) => a.v!), score ?? 0)
    const k = score === undefined ? all.length : all.findIndex((a) => (low ? a.v! > score : a.v! < score))
    all.splice(k < 0 ? all.length : k, 0, me)
    const sent = all.filter((a) => !a.rule && a.v !== undefined), place = places(sent.map((a) => ({ score: a.v!, error: a.error })))
    const at = all.indexOf(me), shown = all.length > 14 ? all.filter((_, i) => i < 5 || Math.abs(i - at) < 4) : all, jump = (a: (typeof all)[0], i: number) => { const gone = i ? all.indexOf(a) - all.indexOf(shown[i - 1]) - 1 : 0; return gone ? [el("li", `${gone} more`, "gone")] : [] }
    box.replaceChildren(...shown.flatMap((a, i) => { const li = el("li", "", a === me ? "me" : a.rule ? "built" : ""), bar = el("i"); bar.style.setProperty("--v", String((a.v ?? 0) / most)); li.append(el("span", a.rule ? "" : a.v === undefined ? "–" : String(place[sent.indexOf(a)])), el("b", a.name), bar, el("em", a.v === undefined ? doing || "?" : a.v.toFixed(1))); return [...jump(a, i), li] }))
  }
  // Phones do not know this kind of file and would not let you choose it
  if (matchMedia("(pointer: coarse)").matches) $("file").removeAttribute("accept")
  $("example").addEventListener("click", async () => { try { await open(new File([await get("models/prey/solitary/model.onnx")], "example-birds.onnx")) } catch (e) { problem((e as Error).message) } })
  document.querySelectorAll<HTMLButtonElement>(".copy").forEach((b) => b.addEventListener("click", async () => {
    const text = b.closest(".code")!.querySelector("div:not(.off) > pre")!.textContent!.trim()
    try { await navigator.clipboard.writeText(text); says(b, "Copied") } catch { says(b, "Select it and copy it") }
    setTimeout(() => says(b, "Copy"), 1800)
  }))
  // From now on this one is yours, on every page of the lab
  function mine_(side: Side, me: Chosen) { halt?.(new Error("Not scored yet")); own[side] = me; list(side) }
  async function open(file: File) {
    let first = ""
    if (file.size > LIMITS.bytes) { problem(`${file.name} is larger than ${LIMITS.bytes / 1e6} MB`); return }
    const bytes = await file.arrayBuffer().catch(() => undefined)
    if (!bytes) { problem(`${file.name} could not be read. Is it a folder?`); return }
    problem("")
    // The number of inputs tells which side it plays
    let side: Side | undefined
    for (const s of SIDES) try { flier(new Model(bytes), s); side = s; break } catch (e) { const m = (e as Error).message; first = first && /sees \d+ numbers/.test(m) ? first : m }
    if (side) { try { await (await train())?.open(side, file.name.replace(/\.onnx$/i, ""), bytes) } catch (e) { problem((e as Error).message) } return }
    problem(`${file.name}: ${first}. Birds take ${PREY_OBS} numbers and give 2, falcons take ${PREDATOR_OBS} and give 3.`)
  }

  // ---- The world
  const LOOKS: [keyof Rules, string, number, number, number, string][] = [
    ["birds", "Birds", 20, 600, 10, ""], ["sight", "How far birds see", 0.1, 1, 0.05, ""], ["alarm", "How far they notice the falcon", 0.2, 2, 0.1, ""], ["preySpeed", "Bird speed", 0.4, 1.4, 0.02, ""], ["agility", "How sharply birds turn", 2, 14, 0.5, ""],
    ["predatorSpeed", "Falcon speed", 0.6, 2, 0.02, ""], ["diveSpeed", "Dive speed", 1, 3, 0.1, ""], ["diveWait", "Wait between dives", 0.5, 5, 0.1, " s"], ["reach", "Reach of its claws", 0.02, 0.2, 0.005, ""], ["shelter", "Protection of a group", 0, 1.5, 0.05, ""],
  ]
  const sliders = LOOKS.map(([key, label, min, max, step, unit]) => {
    const d = dial(label, [min, max, step], { get: () => rules[key], set(v) { rules[key] = v; show(); redo = true }, usual: () => OFFICIAL[key], text: (v) => +v.toFixed(3) + unit })
    $("rules").append(d.row)
    return d.show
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
  type Shot = { pos: Float32Array; vel: Float32Array; falcon: Arena["falcon"]; time: number; caught: number[]; rules?: Rules; shapes?: Film["about"]["shapes"] } // a film may be from another world in every picture
  type Catch = { step: number; t: number; i: number; x: number; y: number; age: number }
  const KEEP = 3600
  let tape: Shot[] = [], catches: Catch[] = [], dives: { step: number; t: number; n: number }[] = [], looks: { t: number; tight: number; alike: number }[] = []
  let first = 0, at = 0, scene = arena, ghost = arena, spare = arena // the live match is arena; ghost shows an earlier moment, spare answers questions about others
  let chosen = 0, follow: Side = "prey", until = -1, old: ArrayLike<number> = [], before = { ...arena.falcon }, lost = new Set<number>()
  let reel: Shown | undefined, coming: Shown | undefined, frame_ = 0, scenes: number[] = [], looping = false // a film from the training, and where its pieces begin
  const end = () => first + tape.length - 1, shot = (step: number) => tape[step - first]
  const begins = () => scenes.filter((s) => s <= at).at(-1) ?? first, record = (caught: number[], more?: Partial<Shot>) => { tape.push({ ...more, pos: Float32Array.from(arena.pos), vel: Float32Array.from(arena.vel), falcon: { ...arena.falcon }, time: arena.time, caught }); if (tape.length > KEEP) { tape.shift(); first++ } }
  function load(a: Arena, step: number) { const s = shot(step); a.pos.set(s.pos); a.vel.set(s.vel); Object.assign(a.falcon, s.falcon); a.time = s.time; if (s.rules) a.rules = s.rules; (a as unknown as { look(): void }).look(); return a }
  function seek(step: number) {
    at = clamp(step, first, end())
    scene = at === end() ? arena : load(ghost, at)
    const now = shot(at), p = scenes.includes(at) ? now : shot(Math.max(first, at - 1))
    old = p.pos
    before = Math.hypot(p.falcon.x - now.falcon.x, p.falcon.y - now.falcon.y) > 0.3 ? now.falcon : p.falcon
    if (now.rules) Object.assign(rules, now.rules)
    lost = new Set(now.caught)
    for (const i of lost) keen.delete(i)
  }
  let round = 0, redo = false
  function restart() {
    redo = looping = false
    scenes = []; reel = coming = undefined
    arena = new Arena(rules, seed); ghost = new Arena(rules, seed); spare = new Arena(rules, seed)
    tape = []; catches = []; dives = []; looks = []
    owed = first = 0
    until = -1
    if (chosen >= arena.n) chosen = 0
    record([])
    seek(0)
    forget()
    fly.reset(!away && !!sides.predator.human)
    for (const id of ["fly", "air-fly"]) says($(id).querySelector("span")!, sides.predator.human ? "Stop flying" : "Fly it yourself")
    $<HTMLButtonElement>("measure").disabled = !!sides.predator.human
    if (sides.predator.human && !away) { play(false); eye.whole(); tellFuture() }
    if (away) { round++; think(); stale = true; return }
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
    if (looping && at === end() && !coming) seek(begins())
    else if (reel && at === end()) { roll(); return }
    else if (at < end()) { seek(at + 1); if (at === until) { until = -1; play(false); says("moment", "The moment before the catch. Look at what its head was busy with.") } return }
    if (reel) return
    if (!away && fly.still()) { play(false); return } // before the start, and after the minute
    const had = arena.dives, caught = arena.step(sides.prey.pilot.act(arena.preyObs, arena.n), sides.predator.pilot.act(arena.predatorObs, 1)), step = end() + 1, t = arena.time
    if (arena.dives > had) dives.push({ step, t, n: 0 })
    if (caught.length && dives.length && arena.falcon.wait > rules.diveWait - 0.45) dives.at(-1)!.n += caught.length
    arena.lost.forEach((l, k) => catches.push({ step, t, i: caught[k], ...l }))
    record(caught)
    if (step % 10 === 0) { const s = shape(arena); looks.push({ t, tight: s.tight, alike: Math.max(0, s.alignment) }) }
    seek(step)
  }
  // The next picture of the film. When a piece is over and there is no other yet, it is seen again
  function roll() {
    let cut = false
    if (frame_ >= reel!.film.about.frames) {
      if (!coming) { looping = true; seek(begins()); return }
      reel = coming; coming = undefined; frame_ = 0; cut = true; looping = false
      if (SIDES.some((s) => sides[s] !== reel!.who[s])) { sides = { ...reel.who }; recast(false) }
    }
    const { film } = reel!, { about } = film, p = picture(film, frame_++), n = about.birds, was = arena, here = tape.length ? end() + 1 : 0, now: Rules = { ...about.rules, width: p.size[0], height: p.size[1] }, jumped: number[] = []
    if (arena.n !== n) { arena = new Arena(now, 1); ghost = new Arena(now, 1); spare = new Arena(now, 1); arena.time = was.time; if (chosen >= n) chosen = 0; tape = []; catches = []; dives = []; scenes = []; first = 0; at = 0; cut = true }
    const from = arena.pos.slice(), dived = arena.falcon.dive > 0, step = tape.length ? here : 0
    arena.rules = now
    arena.move(p.birds, p.falcon)
    arena.time += STEP
    if (cut || !tape.length) { scenes.push(step); scenes = scenes.filter((s) => s >= first); forget() }
    else {
      if (!dived && arena.falcon.dive > 0) dives.push({ step, t: arena.time, n: 0 })
      const since = begins()
      for (let i = 0; i < n; i++) {
        if (p.caught[i] > 0) { catches.push({ step, t: arena.time, i, x: from[i * 2], y: from[i * 2 + 1], age: (step - since) * STEP }); if (dives.length) dives.at(-1)!.n++ }
        if (p.caught[i] > 0 || Math.hypot(arena.pos[i * 2] - from[i * 2], arena.pos[i * 2 + 1] - from[i * 2 + 1]) > 0.3) jumped.push(i)
      }
    }
    record(jumped, { rules: now, shapes: about.shapes })
    seek(end())
  }
  const go = (step: number) => { if (!sides) return; looping = false; play(false); until = -1; says("moment", ""); seek(step); think(); stale = true }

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
    const side = follow, { pilot } = sides[side]
    if (closed(side)) { read = { say: [0, 0, 0], who: [] }; story.clear(); keen.clear(); from_ = at; more = false; return }
    const w = width(side), obs = sees(scene, side, chosen).slice(), parts = PARTS[side]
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
    const born = side === "prey" ? Math.max(begins(), ...catches.filter((x) => x.i === chosen && x.step <= at).map((x) => x.step)) : begins()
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
  const cast = () => { owing = false; casted = performance.now(); seer!.postMessage({ cast: { prey: sides.prey.flyer, predator: sides.predator.flyer } }) }
  let owing = false, casted = 0
  function recast(anew = true) {
    if (!anew) { cast(); told = undefined; return }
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
    cast()
    busy = resting = 0
    painting = false
    told = undefined
  }
  const targets = () => [...keen].map(([i, share]) => ({ i, share })).filter((x) => x.share > 0.03).sort((a, b) => b.share - a.share).slice(0, 3)
  // Only the code of the visitor knows the physics of a world of their own, and models that are nowhere else
  const closed = (s: Side) => sides[s] === NONE || !!sides[s].human, foretold = () => !reel?.film.about.own && !SIDES.some(closed)
  function foresee() {
    const s = shot(at), now = { round, rules: { ...rules }, pos: s.pos, vel: s.vel, falcon: s.falcon }
    if (paint.value === "drive" && !painting && sides.prey !== NONE) { painting = true; seer!.postMessage({ paint: now satisfies Moment }) }
    if (!foretold()) return !painting && !running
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
    const n = scene.n
    if (paint.value === "drive") { if (sides.prey === NONE) { kind = new Uint8Array(0); tell([]) } return } // the worker answers this one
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
  const eye = camera(sky, $("sky-tools"), () => (calm = 0))
  let sight: Place = { x: 0, y: 0, u: 1, turn: 0 } // where the world is in it
  function drawSky(part: number, dt: number) {
    const { g, w, h } = sheet(sky, 1), { width: W, height: H } = rules, { pos, vel, n, falcon: f } = scene
    const place = (i: number): [number, number] => (lost.has(i) ? [pos[i * 2], pos[i * 2 + 1]] : [old[i * 2] + (pos[i * 2] - old[i * 2]) * part, old[i * 2 + 1] + (pos[i * 2 + 1] - old[i * 2 + 1]) * part]), fal: [number, number] = [before.x + (f.x - before.x) * part, before.y + (f.y - before.y) * part]
    const look_ = eye.aim(w, h, W, H, dt, follow === "prey" ? place(chosen) : fal), { u: zoom, X, Y } = look_, spot = (i: number): [number, number] => { const [x, y] = place(i); return [X(x), Y(y)] }, [fx, fy] = [X(fal[0]), Y(fal[1])]
    eye.ground(g, look_, W, H)
    sight = { x: X(0), y: Y(0), u: zoom, turn: 0 }
    // What else is in this world
    g.strokeStyle = C.soft; g.lineWidth = 2; g.fillStyle = C.rule
    for (const [kind, ...v] of shot(at)?.shapes ?? []) { const p = v.map(Number); g.beginPath(); if (kind === "circle") { g.arc(X(p[0]), Y(p[1]), Math.max(1, Math.abs(p[2]) * zoom), 0, 7); g.fill() } else { g.moveTo(X(p[0]), Y(p[1])); g.lineTo(X(p[2]), Y(p[3])) } g.stroke() }
    if (layer("heat")) { g.fillStyle = C.red; g.globalAlpha = 0.14; for (const m of catches) if (m.step <= at) { g.beginPath(); g.arc(X(m.x), Y(m.y), 0.09 * zoom, 0, 7); g.fill() } g.globalAlpha = 1 }
    if (layer("links")) { g.strokeStyle = C.soft; g.globalAlpha = 0.35; g.beginPath(); for (let i = 0; i < n; i++) for (let k = 0; k < NEAR; k++) { const j = scene.near[i * NEAR + k]; if (j < 0) break; g.moveTo(...spot(i)); g.lineTo(...spot(j)) } g.stroke(); g.globalAlpha = 1 }
    if (layer("trails")) for (const [who, c, from] of [["falcon", C.red, begins()], ["bird", C.ink, from_]] as const) {
      if (who === "bird" && follow !== "prey") continue
      g.strokeStyle = c; g.lineWidth = 2
      let last: [number, number] | undefined
      for (let s = Math.max(from, at - 40); s <= at; s++) { const q = shot(s), p: [number, number] = s === at ? (who === "falcon" ? [fx, fy] : spot(chosen)) : who === "falcon" ? [X(q.falcon.x), Y(q.falcon.y)] : [X(q.pos[chosen * 2]), Y(q.pos[chosen * 2 + 1])]; if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.35 * zoom) { g.globalAlpha = (1 - (at - s) / 40) * 0.7; g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke() } last = p }
      g.globalAlpha = 1
    }
    const [cx, cy] = follow === "prey" ? spot(chosen) : [fx, fy]
    // Whom the followed one attends to: the thicker the line, the more it matters
    g.strokeStyle = C.ink
    const busy_ = fly.state === "up" // whoever flies needs to see the birds
    if (!busy_) for (const o of read.who) if (o.i >= 0 && o.share > 0.03) { g.globalAlpha = 0.3 + 0.6 * Math.min(1, o.share * 2); g.lineWidth = 1 + 6 * o.share; g.beginPath(); g.moveTo(cx, cy); g.lineTo(...spot(o.i)); g.stroke() }
    g.globalAlpha = 1
    if (follow === "prey" && !busy_) { g.setLineDash([3, 5]); g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, rules.sight * zoom, 0, 7); g.stroke(); g.setLineDash([]) }
    const size = clamp(0.034 * zoom, 4, 12), { bird, falcon } = sides.predator.human && !away ? LARGE : { bird: 1, falcon: 1 }, way = (i: number) => Math.atan2(vel[i * 2 + 1], vel[i * 2])
    ;[C.ink, C.red, C.blue].forEach((c, k) => { g.fillStyle = c; g.beginPath(); for (let i = 0; i < n; i++) if ((kind[i] ?? 0) === k) dart(g, ...spot(i), way(i), size * bird); g.fill() })
    g.fillStyle = C.red; g.strokeStyle = C.sheet; g.lineWidth = 3; g.beginPath(); dart(g, fx, fy, Math.atan2(f.vy, f.vx), size * (f.dive > 0 ? 2.7 : 2.3) * falcon); g.stroke(); g.fill()
    g.strokeStyle = C.ink; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, size * (follow === "prey" ? 2 * bird : 3 * falcon), 0, 7); g.stroke()
    // The birds the falcon is after, first to third. At an edge of the picture the number goes to the other side
    const off = size * 2.4, right = Math.min(X(W), w - 2) - off - 10, top = Math.max(Y(H), 2) + off + 10
    if (follow === "predator") targets().forEach((o, k) => { const [x, y] = spot(o.i); g.lineWidth = 2; g.beginPath(); g.arc(x, y, size * 1.7, 0, 7); g.stroke(); badge(g, x > right ? x - off : x + off, y < top ? y + off : y - off, k + 1, 9) })
    g.restore()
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
    if (!t) { [...box.children].forEach((li) => { const b = li.querySelector("b")!; says(b, "–"); b.classList.remove("bad") }); return }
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
      if (!foretold()) { const all = reel?.film.about.own ? ["This world has its own physics:", "only your code knows what comes next"] : sides.predator.human ? ["Nobody can tell what comes next:", "only you know where you will fly"] : ["Only your code knows", "how the other side flies"]; g.fillStyle = C.sheet; g.globalAlpha = 0.85; g.fillRect(0, h - 40, w, 40); g.globalAlpha = 1; all.forEach((s, k) => write(g, s, w / 2, h - 23 + k * 16, "center", C.ink, 13, 600)) }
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
    if (closed(follow)) { says("says", sides[follow].human ? "Only you know" : "Only your code knows"); says("says-why", "what this one thinks."); return }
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
    const now = scene.time + 1e-6, till = catches.filter((c) => c.step <= at)
    says("clock", `${Math.floor(now / 60)}:${String(Math.floor(now % 60)).padStart(2, "0")}`)
    says("caught", String(till.length))
    if (away) return // the training has charts of its own
    const span: [number, number] = [Math.max(0, now - 60), Math.max(60, now)]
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
    const late = at < end() && !looping
    $("live").hidden = !late
    sky.classList.toggle("past", late)
  }
  slide.addEventListener("pointerdown", () => (held = true))
  for (const k of ["pointerup", "pointercancel", "change"]) slide.addEventListener(k, () => (held = false))
  slide.addEventListener("input", () => { go(+slide.value); still() })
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
    if (document.hidden || (!away && $("view-match").hidden)) return
    if (owing && now - casted > 2500) cast()
    if (running) {
      owed += (dt * (fly.state === "up" ? 1 : until > 0 ? Math.min(0.5, speed) : speed)) / STEP
      const t = performance.now()
      while (owed >= 1 && running) { advance(); owed--; if (performance.now() - t > 24) { owed = Math.min(owed, 0.99); break } }
    }
    if (redo) restart()
    const caught = () => { let n = catches.length; while (n && catches[n - 1].step > at) n--; return n }
    fly.tick(scene.time, caught())
    if (air?.on) { air.frame(now); tellAir(scene.time, caught()) }
    if (covered) { stale = true; return } // nobody sees the page
    if (running || stale) calm = 0
    if ((running && now - thought > 100) || stale) { thought = now; think(); drawReasons(); drawCharts(); drawTime() }
    if (now - surveyed > 200 && (running || !settled) || stale) { surveyed = now; settled = !!foresee(); drivers() }
    stale = more
    // Nothing moves for a while: nothing to draw
    if (calm++ > 90) return
    drawSky(running ? Math.min(1, owed) : 1, dt)
    drawFuture(running ? Math.min(1, owed) : 1)
  }

  // ---- Any moment of the match, also between two decisions: for the sky of the website, and for clips
  function moment(step: number): Seen {
    const b = clamp(Math.ceil(step), first, end()), a = scenes.includes(b) ? b : Math.max(first, b - 1), part = a === b ? 1 : clamp(step - a, 0, 1), p = shot(a), q = shot(b), n = q.pos.length / 2, pos = new Float32Array(n * 2), vel = new Float32Array(n * 2), come = new Set(q.caught), world = q.rules ?? rules
    for (let i = 0; i < n; i++) for (let k = i * 2; k < i * 2 + 2; k++) { const t = come.has(i) ? 1 : part; pos[k] = p.pos[k] + (q.pos[k] - p.pos[k]) * t; vel[k] = p.vel[k] + (q.vel[k] - p.vel[k]) * t }
    const fresh = new Map<number, number>()
    for (let s = b; s > Math.max(first, b - 10); s--) for (const i of shot(s).caught) if (!fresh.has(i)) fresh.set(i, Math.max(0, step - s + 1) * STEP)
    const gone: Seen["caught"] = []
    for (let k = catches.length - 1; k >= 0; k--) { const c = catches[k], age = (step - c.step + 0.5) * STEP; if (c.step > b || age < 0) continue; if (age > 1.5) break; if (c.step > first) { const { vx, vy } = shot(c.step).falcon; gone.push({ x: c.x, y: c.y, way: Math.atan2(vy, vx), age, i: c.i + c.step }) } }
    // A smooth line through where the falcon was
    const at_ = (s: number) => shot(clamp(s, Math.max(first, a - 12), b)).falcon, trail: [number, number][] = []
    for (let s = Math.max(Math.max(first, begins()), step - 9); s < step; s += 1 / 3) { const k = Math.floor(s), t = s - k, [o, l, m, r] = [k - 1, k, k + 1, k + 2].map(at_), curve = (c: "x" | "y") => 0.5 * (2 * l[c] + (m[c] - o[c]) * t + (2 * o[c] - 5 * l[c] + 4 * m[c] - r[c]) * t * t + (3 * l[c] - o[c] - 3 * m[c] + r[c]) * t * t * t); trail.push([curve("x"), curve("y")]) }
    const f = p.falcon, h = q.falcon, line = (c: "x" | "y" | "vx" | "vy") => f[c] + (h[c] - f[c]) * part
    return { n, width: world.width, height: world.height, pos, vel, fresh, trail, caught: gone, falcon: { x: line("x"), y: line("y"), vx: line("vx"), vy: line("vy"), dive: h.dive > 0 } }
  }
  const shown = () => (running && at > first ? at - 1 + Math.min(1, owed) : at), nowSeen = () => ({ ...moment(shown()), kind })

  // ---- The same match in the sky of the website. It is only loaded when somebody wants to see it
  let air: import("./lab-sky").Air | undefined, loading: Promise<import("./lab-sky").Air> | undefined, covered = false
  const others = [document.querySelector<HTMLElement>(".lab-top")!, $("lab")], onPaper = (): Place => { const r = sky.getBoundingClientRect(); return { ...sight, x: sight.x + r.left, y: sight.y + r.top } }
  const getAir = () => (loading ??= import("./lab-sky").then(({ startAir }) => (air = startAir({
    moment: nowSeen,
    paper() { const r = sky.getBoundingClientRect(); return { place: onPaper(), edge: [r.left, r.top, r.right, r.bottom], fine: finest(sight.u) } },
    mine: () => !!sides.predator.human,
    left(on) { covered = on; document.documentElement.classList.toggle("aloft", on); for (const o of others) o.inert = on; if (!on) { stale = true; calm = 0; drawSky(running ? Math.min(1, owed) : 1, 0) } },
  }))).catch((e) => { loading = undefined; throw e }))
  let told_ = ""
  function tellAir(time: number, n: number) {
    const s = Math.floor(time + 1e-6), who = `${sides.predator.name} against ${sides.prey.name}`, key = `${n} ${s} ${who}`
    if (key === told_) return
    if (told_ && n > parseInt(told_)) { const b = $("air-caught"); b.classList.remove("hit"); void b.offsetWidth; b.classList.add("hit") }
    told_ = key
    says("air-who", who); says("air-caught", String(n)); says("air-clock", `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`)
  }
  // What belongs to the one who flies goes with them
  const flight = [$("flight"), $("reticle"), $("clip")], box = sky.parentElement!
  async function lift(up: boolean) {
    const was = running && fly.state === "up", button = $<HTMLButtonElement>("to-sky")
    try {
      button.classList.add("busy")
      const a = await getAir()
      if (a.on === up || a.busy) return
      if (up) await a.begin()
      if (was) play(false) // a minute is a minute
      told_ = ""
      says("air-who", `${sides.predator.name} against ${sides.prey.name}`)
      $("flight").classList.add("aside")
      if (!up) box.append(...flight)
      await (up ? a.open() : a.close())
      if (up) $("air").append(...flight)
      $("flight").classList.remove("aside")
      if (was) play(true)
      ;(up ? $("to-paper") : button).focus({ preventScroll: true })
    } catch (e) { problem((e as Error).message) } finally { button.classList.remove("busy") }
  }
  const toSky = $("to-sky")
  for (const k of ["pointerenter", "focus"]) toSky.addEventListener(k, () => void getAir().then((a) => a.begin()).catch(() => {}), { once: true })
  toSky.addEventListener("click", () => lift(true)); $("to-paper").addEventListener("click", () => lift(false))
  $("air-theme").addEventListener("click", () => $("header-theme-button").click())
  addEventListener("keydown", (e) => { if (e.key === "Escape" && air?.on && !e.defaultPrevented && $("hours").hidden && !$<HTMLDialogElement>("clip").open) void lift(false) })

  // ---- A visitor as the falcon
  let copilot = "champion" // who flies when they stop
  const fly = startFly({
    here: () => !away && !$("view-match").hidden, arena: sky, air: $("air"), at: (x, y) => unspot(air?.on ? air.place() : onPaper(), x, y), falcon: () => arena.falcon, high: () => { const p = air?.on ? air.place() : onPaper(); return spot(p, arena.falcon.x, arena.falcon.y)[1] < p.y }, wait: () => rules.diveWait,
    go: () => { says("moment", ""); play(true) }, again: () => { seed++; restart() }, stop: () => void use("predator", copilot), clip: () => clip(),
    who: () => `${sides.prey.id === MINE ? `my ${sides.prey.name}` : sides.prey.id}, ${world.value || "own world"}`, rivals,
  })
  const you: Chosen = { id: YOU, name: "You", pilot: fly.pilot, flyer: {}, human: true }, flown = new Map<string, Rival[]>()
  // The leaderboard knows how its falcons do against its birds. Against others they fly now, four matches each
  function rivals(tell: (all: Rival[]) => void) {
    const known = world.value === "Official" && board.prey.find((e) => e.id === sides.prey.id)?.everyone, { prey } = sides, mine = round
    if (known) { tell(board.predator.filter((e) => known[e.id] !== undefined).map((e) => ({ name: e.name, v: known[e.id] }))); return }
    const key = `${prey.id} ${prey.name} ${prey.mark ?? ""} ${JSON.stringify(rules)}`, had = flown.get(key), all: Rival[] = had ?? board.predator.slice(0, 4).map((e) => ({ name: e.name }))
    tell(all)
    if (had) return
    void (async () => {
      for (const [k, e] of board.predator.slice(0, 4).entries()) {
        const foe = await choose("predator", e.id), r = await measure(seeds.slice(0, 4).map((seed) => ({ rules: { ...rules }, seed, seconds: MINUTE, prey: prey.flyer, predator: foe.flyer })), () => {})
        if (round !== mine) return
        all[k].v = mean(r.map((x) => x.catches)); tell(all)
      }
      flown.set(key, all)
    })().catch(() => { if (round === mine) tell(all.filter((r) => r.v !== undefined)) })
  }
  const toFly = async () => { if (sides.predator.human) { await use("predator", copilot); play(true) } else await use("predator", YOU) }
  for (const id of ["fly", "air-fly"]) $(id).addEventListener("click", () => void toFly())

  // ---- A clip to keep or to share
  let clips: ReturnType<typeof import("./lab-clip").startClip> | undefined, resume = false
  async function clip() {
    if (tape.length < 20) { says("moment", "There is nothing to see yet. Let them fly for a few seconds."); return }
    resume = running && fly.state !== "over"
    play(false)
    try {
      clips ??= (await import("./lab-clip")).startClip(() => ({
        from: Math.max(first, begins()), till: end(), catches: [...catches], moment, time: (s) => shot(clamp(Math.round(s), first, end())).time, names: [sides.predator.name, sides.prey.name], mine: !!sides.predator.human, sky: air?.on ? air.photo : undefined,
      }), () => { if (resume) play(true) })
      clips.open()
    } catch (e) { problem((e as Error).message) }
  }
  for (const id of ["to-clip", "air-clip"]) $(id).addEventListener("click", () => void clip())

  // ---- Controls
  const pause = $("pause"), anew = $<HTMLButtonElement>("again"), ANEW = anew.title, play = (on: boolean) => { if (running !== on) stale = true; running = on; if (!on) owed = 0; for (const b of [pause, $("air-pause")]) { b.querySelector("use")!.setAttribute("href", `/icons.svg#${on ? "pause" : "play"}`); b.setAttribute("aria-label", on ? "Pause" : "Play") } }
  // Next to a training, these buttons only hold what is watched. Whoever presses them should know
  const STILL = "The match stands still. The training goes on.", still = () => says("moment", away && learns && !running ? STILL : ""), step = () => { looping = false; play(false); until = -1; still(); advance(); stale = true }
  let learns = false
  for (const b of [pause, $("air-pause")]) b.addEventListener("click", () => { play(!running); still() })
  $("one").addEventListener("click", step)
  anew.addEventListener("click", () => { seed++; restart(); play(true) })
  document.querySelectorAll<HTMLInputElement>("[name=paint]").forEach((x) => { if (x.checked) paint.value = x.value; x.addEventListener("change", () => { paint.value = x.value; legend = ""; stale = true }) })
  document.querySelectorAll<HTMLInputElement>("[name=speed]").forEach((x) => { if (x.checked) speed = +x.value; x.addEventListener("change", () => (speed = +x.value)) })
  addEventListener("keydown", (e) => { const t = e.target as HTMLElement; if (e.defaultPrevented || (away ? t !== document.body && t !== sky : $("view-match").hidden || /^(INPUT|SELECT|BUTTON|A|SUMMARY|TEXTAREA)$/.test(t.tagName))) return; if (e.key === " ") { e.preventDefault(); play(!running); still() } else if (e.key === "ArrowLeft") { go(at - 1); still() } else if (e.key === "ArrowRight") step() })
  const heads = [...document.querySelectorAll<HTMLInputElement>("[name=inside]")], look = (side: Side) => { follow = side; heads.forEach((r) => (r.checked = r.value === side)); if (!sides) return; forget(); tellFuture(); think(); stale = true }
  heads.forEach((r) => r.addEventListener("change", () => look(r.value as Side)))
  // The same without a mouse: up and down go from bird to bird
  sky.addEventListener("keydown", (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!by) return; e.preventDefault(); chosen = (chosen + by + scene.n) % scene.n; until = -1; look("prey") })
  sky.addEventListener("click", (e) => {
    if (eye.dragged()) return
    const [x, y] = eye.at(e.offsetX, e.offsetY), f = Math.hypot(scene.falcon.x - x, scene.falcon.y - y)
    let near = 1e9
    for (let i = 0; i < scene.n; i++) { const d = Math.hypot(scene.pos[i * 2] - x, scene.pos[i * 2 + 1] - y); if (d < near) { near = d; if (d < f) chosen = i } }
    until = -1
    look(f <= near ? "predator" : "prey")
  })
  // The sky and the look inside a head also serve the training. They move there, and the match waits as it is until they come back
  const stage = document.querySelector<HTMLElement>(".stage")!, inside = document.querySelector<HTMLElement>(".inside")!, bench = document.querySelector<HTMLElement>(".bench")!
  function lend(on: boolean) {
    if (on === !!away) return
    stage.classList.toggle("lent", on)
    if (on) {
      const was = { seed, running, arena, ghost, spare, tape, catches, dives, looks, first, at, scene, chosen, follow, until, old, before, lost }, r = { ...rules }
      away = { sides, stale: false, back() { ({ seed, running, arena, ghost, spare, tape, catches, dives, looks, first, at, scene, chosen, follow, until, old, before, lost } = was); Object.assign(rules, r); scenes = []; reel = coming = undefined; looping = false } }
      Object.assign(rules, OFFICIAL)
      sides = { prey: NONE, predator: NONE }
      $("t-stage").append(stage); $("t-head").append(inside)
      restart()
    } else {
      const { sides: s, stale: changed, back } = away!
      back(); sides = s; away = undefined
      bench.prepend(stage, inside)
      heads.forEach((h) => (h.checked = h.value === follow))
      anew.disabled = false; anew.title = ANEW
      recast(); if (changed || sides.predator.human) restart(); else { round++; forget(); tellFuture(); think() }
    }
    eye.whole(); says("moment", ""); play(on || running); legend = ""; stale = true
  }
  const show_: Lab["stage"] = {
    cast(who, side, film) {
      if (!away) return
      const again = follow
      sides = { prey: who.prey ?? NONE, predator: who.predator ?? NONE }
      Object.assign(rules, OFFICIAL)
      recast()
      if (film) { round++; forget(); tape = []; catches = []; dives = []; scenes = []; first = at = owed = 0; arena = new Arena({ ...film.film.about.rules }, 1); ghost = new Arena(arena.rules, 1); spare = new Arena(arena.rules, 1); reel = film; coming = undefined; frame_ = 0; looping = false; until = -1; if (chosen >= arena.n) chosen = 0; roll() } else { seed++; restart() }
      anew.disabled = !!film; anew.title = film ? "Your code decides when its next game begins" : ANEW
      look(sides[again] !== NONE && lookedAt === side ? again : side); lookedAt = side
      says("moment", ""); play(true)
    },
    renew(side, who) { if (!away) return; if (reel) reel.who = { ...reel.who, [side]: who }; if (coming) coming.who = { ...coming.who, [side]: who }; sides[side] = who; owing = true },
    next(film) { if (away && reel) coming = film },
    learns(on) { if (on === learns) return; learns = on; if (away && !running && (on ? !$("moment").textContent : $("moment").textContent === STILL)) still() },
  }
  let lookedAt: Side | undefined
  for (const s of SIDES) menus[s].addEventListener("change", () => use(s, menus[s].value))
  const picker = $<HTMLInputElement>("file"), drop = $("drop")
  picker.addEventListener("change", () => { if (picker.files?.[0]) open(picker.files[0]); picker.value = "" })
  for (const k of ["dragover", "dragleave", "drop"]) document.addEventListener(k, (e) => { e.preventDefault(); drop.classList.toggle("over", k === "dragover"); const f = (e as DragEvent).dataTransfer?.files[0]; if (k === "drop" && f) { location.hash = "yours"; open(f) } })
  for (const id of ["heat", "links", "trails"]) $(id).addEventListener("change", () => (stale = true))

  // ---- Measuring: whole matches in the background, like those of the judge, but from the practice starts: its own are secret
  function measure(tasks: Omit<Task, "id">[], tick: (n: number) => void, stopper?: (halt: (why: Error) => void) => void) {
    return new Promise<Result[]>((yes, no) => {
      const crew = Array.from({ length: Math.min(tasks.length, clamp((navigator.hardwareConcurrency || 4) - 2, 1, 8)) }, () => new Worker(new URL("./lab-worker.ts", import.meta.url), { type: "module" })), out: Result[] = []
      // Networks take much longer than rules. They go first, so that nobody waits for the last one
      const heavy = (t: Omit<Task, "id">) => Number(!!t.prey.file) * 2 + Number(!!t.predator.file), queue = tasks.map((t, id) => ({ ...t, id })).sort((a, b) => heavy(b) - heavy(a))
      let next = 0, n = 0
      const stop = () => crew.forEach((w) => w.terminate())
      stopper?.((why) => { stop(); no(why) })
      for (const w of crew) {
        const go = () => { if (next < queue.length) w.postMessage(queue[next++]) }
        w.onerror = () => { stop(); no(new Error("The matches could not run")) }
        w.onmessage = ({ data }) => { if (data.error) { stop(); no(new Error(data.error)); return } out[data.id] = data.result; tick(++n); if (n === tasks.length) { stop(); yes(out) } else go() }
        go()
      }
    })
  }
  const seeds = Array.from({ length: board.seeds }, (_, i) => 1000 + i)
  const button = $<HTMLButtonElement>("measure")
  let testing = false
  async function test(out: HTMLElement, run: (say: (n: number, of: number) => void) => Promise<string>) {
    testing = true
    button.disabled = true
    out.textContent = "Playing…"
    try { out.textContent = await run((n, of) => (out.textContent = `Playing… ${n} of ${of} matches`)) } catch (e) { out.textContent = (e as Error).message }
    button.disabled = false
    testing = false
  }
  button.addEventListener("click", () => test($("measured"), async (say) => {
    $("chart-test").hidden = true
    const { prey, predator } = sides, often = usual(), r = await measure(seeds.map((seed) => ({ rules: { ...rules }, seed, seconds: board.seconds, prey: prey.flyer, predator: predator.flyer })), (n) => say(n, seeds.length)), c = r.map((x) => x.catches), m = mean(c)
    dots("chart-test", [...c.map((v, k) => ({ v, name: `Match ${k + 1}` })), { v: m, big: true, name: m.toFixed(1) }], () => C.red, often === undefined ? undefined : { v: often, name: `usual ${Math.round(often)}` })
    return `${predator.name} caught ${m.toFixed(1)} ${prey.name} birds a minute on average. Each grey dot is one match.`
  }))
  // The matches of the leaderboard, from the practice starts
  async function judge(me: Chosen, side: Side, tick: (n: number, of: number) => void) {
    const foe = side === "prey" ? "predator" : "prey", panel = await Promise.all(board.panel[side].map((id) => choose(foe, id)))
    const tasks = panel.flatMap((p) => seeds.map((seed) => ({ rules: WORLDS.Official.rules, seed, seconds: board.seconds, [side]: me.flyer, [foe]: p.flyer }) as Omit<Task, "id">)), got = await measure(tasks, (n) => tick(n, tasks.length), (h) => (halt = h)), score = mean(got.map((r) => r.catches))
    halt = undefined
    me.mark = score
    const per = seeds.map((_, s) => mean(panel.map((_, k) => got[k * seeds.length + s].catches))), mine = { score, error: Math.sqrt(per.reduce((a, v) => a + (v - score) ** 2, 0) / (per.length - 1) / per.length) }
    const sent = [...board[side].filter((e) => !e.rule), mine].sort((a, b) => (side === "prey" ? a.score - b.score : b.score - a.score)), each = panel.map((p, k) => ({ name: p.name, v: mean(got.slice(k * seeds.length, (k + 1) * seeds.length).map((r) => r.catches)) }))
    return { ...mine, each, place: places(sent)[sent.indexOf(mine)], of: sent.length }
  }
  const against = async () => { await use("prey", MINE); await use("predator", YOU); location.hash = "match"; scrollTo(0, 0) }
  const watch = async (side: Side) => { await use(side, MINE); look(side); location.hash = "match"; play(true) }

  // ---- The leaderboard
  const choosing = async (side: Side, id: string, foe?: string) => { const o = side === "prey" ? "predator" : "prey"; if (foe) await use(o, foe); await use(side, id); look(side); location.hash = "match"; scrollTo(0, 0) }
  const ranks = startBoard({
    board, live, repo: REPO, files: live ? LIVE : new URL(HERE, location.href).href, about: (side, id) => RULES[side][id]?.about ?? "",
    watch: choosing, compare(side, a, b) { compared(side, a, b); location.hash = "models" },
  })

  // ---- Two models side by side
  const compare = startModels(async (side) => { const got = await fetch(`/bench/moments-${side}.bin`); if (!got.ok) throw new Error("The recorded moments could not be loaded"); return { flock: (await fetched("prey", "selfish")).flyer, moments: new Float32Array(await got.arrayBuffer()) } }, (side, id) => { const e = board[side].find((x) => x.id === id); return e && { score: e.score, fog: e.worlds.Fog, bare: e.worlds["No shelter"], habits: e.habits } })
  const card = (side: Side, m: string, id: string) => { const mark = id === MINE ? own[side]?.mark : undefined; const e = board[side].find((e) => e.id === id); says(`${m}-score`, e ? e.score.toFixed(1) : mark?.toFixed(1) ?? "–"); says(`${m}-place`, e ? (e.place ? `place ${e.place} of ${board[side].filter((o) => !o.rule).length}` : "built in") : mark === undefined ? "not scored yet" : "your own file"); says(`${m}-about`, e ? (e.rule ? RULES[side][e.id].about : `${e.about ?? e.method}. ${e.method}.`) : "") }
  const two = [$<HTMLSelectElement>("model-a"), $<HTMLSelectElement>("model-b")], kinds = [...document.querySelectorAll<HTMLInputElement>("[name=compared]")], loaded = new Map<string, Known>()
  let kindOf: Side = "prey", ready = false, pairing = 0
  const fetched = async (side: Side, id: string) => { const key = `${side}/${id}`; if (id === MINE) return choose(side, id); if (!loaded.has(key)) loaded.set(key, await choose(side, id)); return loaded.get(key)! }
  async function compared(side: Side, a: string, b: string) {
    kindOf = side; ready = true
    kinds.forEach((r) => (r.checked = r.value === side))
    two.forEach((m, k) => fill(m, side, k ? b : a)); card(side, "model-a", a); card(side, "model-b", b)
    const turn = ++pairing
    $("both-models").classList.add("busy")
    try { const [x, y] = await Promise.all([fetched(side, a), fetched(side, b)]); if (turn === pairing) await compare(side, x, y) } catch (e) { if (turn === pairing) { $("both-models").classList.remove("busy"); problem((e as Error).message) } }
  }
  two.forEach(dropdown)
  const pairOf = (side: Side): [string, string] => (side === "prey" ? ["selfish", "Boids"] : ["champion", "Ambusher"])
  kinds.forEach((r) => r.addEventListener("change", () => compared(r.value as Side, ...pairOf(r.value as Side))))
  two.forEach((m) => m.addEventListener("change", () => compared(kindOf, two[0].value, two[1].value)))
  const versus = (side: Side) => { compared(side, MINE, board[side][0].id); location.hash = "models" }

  // How a built-in rule does in the practice sky against somebody, to compare with
  async function simple(side: Side, foe: Chosen) {
    const id = side === "prey" ? "Boids" : "Ambusher", r = WORLDS.Official.rules, less = Math.sqrt(60 / r.birds), small = { ...r, birds: 60, width: r.width * less, height: r.height * less }
    const got = await measure(Array.from({ length: 6 }, (_, k) => ({ rules: small, seed: 500 + k, seconds: 40, [side]: { rule: id }, [side === "prey" ? "predator" : "prey"]: foe.flyer }) as Omit<Task, "id">), () => {}), v = mean(got.map((x) => x.catches))
    return { v, name: `${id}: ${Math.round(v)}` }
  }

  // ---- Training, which is only loaded by those who want it
  const link: Lab = {
    known: () => SIDES.flatMap((s) => board[s].filter((e) => !e.rule).map((e) => `${s}/${e.id}`)),
    nobody: NONE, stage: show_, get, choose, list: everybody, judge, simple, standing, watch, fly: against, compare: versus, stop: () => halt?.(new Error("Not scored yet")),
    panel: (side) => board.panel[side].map((id) => ({ id, name: nameOf(side === "prey" ? "predator" : "prey", id) })),
    read(side, bytes) { const model = new Model(bytes); return { pilot: flier(model, side), weights: model.numbers } },
    async take(side, name, bytes, mark, trained) { const me: Chosen = { id: MINE, name, mark, pilot: flier(new Model(bytes), side), flyer: { file: bytes }, trained }; mine_(side, me); if (home()[side].id === MINE) await use(side, MINE); return me },
  }
  let gym: Promise<Gym | undefined> | undefined
  const train = () => (gym ??= import("./lab-train").then((m) => m.startTrain(link)).catch((e) => { gym = undefined; problem((e as Error).message); return undefined }))

  $("world-code").addEventListener("click", async () => { const numbers = Object.fromEntries(LOOKS.map(([k]) => [k, +rules[k].toFixed(3)])); location.hash = "yours"; try { await (await train())?.world(numbers) } catch (e) { problem((e as Error).message) } })
  const start = WORLDS[asked.get("world") ?? ""]
  if (start) Object.assign(rules, start.rules)
  show()
  sides = { prey: await choose("prey", asked.get("prey") ?? "selfish"), predator: await choose("predator", asked.get("predator") ?? "champion") }
  for (const s of SIDES) { list(s); menus[s].value = sides[s].id }
  recast()
  restart()
  look("prey")
  // One thing at a time: the address says which
  const tabs = [...document.querySelectorAll<HTMLAnchorElement>("[data-view]")], turn = () => { const code = /^#yours(:|$)/.test(location.hash), at = location.hash.split("?")[0], v = code ? "train" : tabs.find((t) => t.hash === at)?.dataset.view ?? "match"; for (const t of tabs) { $(`view-${t.dataset.view}`).hidden = t.dataset.view !== v; if (t.dataset.view === v) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current") } if (v !== "match" && fly.state === "up") restart(); lend(v === "train"); stale = true; if (v === "leaderboard") ranks.show(location.hash); if (v === "models" && !ready) compared("prey", ...pairOf("prey")); if (v === "train") { if (code && !gym) { $("t-easy").hidden = true; $("t-code").hidden = $("t-ide").hidden = false } train().then((g) => { g?.turn(code || $<HTMLInputElement>("t-own").checked); g?.look() }) } repaint() }
  addEventListener("hashchange", () => { turn(); scrollTo(0, 0) })
  turn()
  try { if (localStorage.getItem("flock-trained") || JSON.parse(localStorage.getItem("flock-models") ?? "{}").any) train() } catch { /* not allowed to remember */ }
  const redress = () => { colours(); repaint(); stale = true }
  new MutationObserver(redress).observe(document.documentElement, { attributeFilter: ["class"] })
  addEventListener("resize", redress)
  requestAnimationFrame(frame)
}
startGlide()
