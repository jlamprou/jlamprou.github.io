import { DT, SUBSTEPS, WORLDS } from "../bench/engine"
import { awake, slept } from "./awake"
import type { Pilot, Side } from "../bench/play"
import { fresh, onnx, zip, type Plan } from "../bench/save"
import { fast } from "../bench/simd"
import { $, C, S, dial, el, lines, mean, repaint, says } from "./lab-draw"
import { NAMES, about as aboutOf, startCode, template } from "./lab-code"
import { OLD, OTHER, OWN, startFoes, type Known } from "./lab-foes"
import { film, type About, type Film } from "./lab-film"
import { dropdown } from "./lab-pick"
import { BEFORE, MINE, called as inPython, program } from "./lab-program"
import { cores, ready, rest, run as begin, type Going } from "./lab-run"
import { openShelf, type Each, type Model, type Points, type Stage } from "./lab-shelf"
import { read as inSeconds, timer, words } from "./lab-time"
import type { Flyer } from "./lab-worker"
import type { News } from "./py-worker"

// Train your own: a train.py that runs in this browser. The buttons write it, or somebody writes it by hand, and everything
// else is the same for both. Nothing leaves the device
export type Chosen = { id: string; name: string; pilot: Pilot; flyer: Flyer; mark?: number }
// A piece of a film from the practice, and whoever plays in it
export type Shown = { film: Film; who: Record<Side, Chosen> }
export type Lab = {
  nobody: Chosen // plays in a film, but only the code of the visitor knows how
  // The sky and the look inside a head, which are borrowed from the match while this page is open
  stage: {
    cast(who: Partial<Record<Side, Chosen>>, side: Side, film?: Shown): void // a new match of these two, or a film with them
    renew(side: Side, who: Chosen): void // this one has learned something
    next(film: Shown): void // what comes after the piece that is on
    learns(on: boolean): void // does a training run while this is watched?
  }
  known(): string[] // everybody on the leaderboard, as "prey/solitary"
  get(path: string): Promise<ArrayBuffer>
  choose(side: Side, id: string): Promise<Chosen>
  list(side: Side): Known[] // everybody on the leaderboard and the built-in rules
  take(side: Side, name: string, bytes: ArrayBuffer, score: number | undefined, here: boolean): Promise<Chosen>
  read(side: Side, bytes: ArrayBuffer): { pilot: Pilot; weights: number }
  judge(me: Chosen, side: Side, tick: (n: number, of: number) => void): Promise<{ score: number; error: number; each: Each; place: number; of: number }>
  simple(side: Side, foe: Chosen): Promise<{ name: string; v: number }> // how a built-in rule does in the practice against this one
  panel(side: Side): { id: string; name: string }[] // whom this side meets on the leaderboard
  standing(box: HTMLElement, side: Side, name: string, score?: number, doing?: string, error?: number): void
  watch(side: Side): void
  fly(): void // the visitor against their own birds
  compare(side: Side): void
  stop(): void
}
export type Gym = { open(side: Side, name: string, bytes: ArrayBuffer): Promise<void>; turn(code: boolean): void; look(): void; world(numbers: Record<string, number>): Promise<void> }
// What live.show() tells
type Live = { name: string; version: number; points: Points; each?: Record<string, Points>; numbers?: Record<string, Points>; notes?: [number, string][]; shares?: Record<string, number>; seconds: number; left: number | null }
type Met = { id: string; name: string; pilot?: Pilot; file?: ArrayBuffer }
type Told = { id: string; sky?: About; numbers?: Record<string, Points>; models: Partial<Record<Side, Live & { done: boolean }>> }
const PORT = "http://127.0.0.1:8377/", FROM = "https://raw.githubusercontent.com/jlamprou/flock-benchmark/main/" // python/live.py of the benchmark answers at the first one
const FILM = "_film", HOW = "flock-code-how", PLACES = ["wind", "trees", "night", "round", "ring", "tired"], SIDES: Side[] = ["predator", "prey"], STEP = DT * SUBSTEPS
const START: Record<Side, Plan> = {
  predator: { side: "predator", hidden: [128, 64], reward: { catch: 1, near: 0.1, miss: 0, edge: 0, friends: 0 }, ahead: 0.97, pace: 1e-3, loose: -1 },
  prey: { side: "prey", hidden: [64, 64], reward: { catch: 1, near: 0.1, miss: 0, edge: 0.02, friends: 0 }, ahead: 0.98, pace: 1e-3, loose: -1 },
}
const copy = (p: Plan): Plan => ({ ...p, hidden: [...p.hidden], reward: { ...p.reward } })
const minutes = (s: number): string => s === Infinity ? "Until you stop it" : s >= 3600 ? `${Math.floor(s / 3600)}:${minutes(s % 3600).padStart(5, "0")}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
const long = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : s < 172800 ? `${(s / 3600).toFixed(s < 36000 ? 1 : 0)} h` : `${(s / 86400).toFixed(1)} days`)
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").slice(0, 30).replace(/^-|-$/g, "")
// Long curves keep half of their points
const thin = (all: Points): Points => (all.length < 1000 ? all : all.filter((_, k) => k % 2 === 1 || k === all.length - 1))

export async function startTrain(lab: Lab): Promise<Gym> {
  const plans: Record<Side, Plan> = { prey: copy(START.prey), predator: copy(START.predator) }, places: Record<Side, string> = { prey: "", predator: "" }, shelf = await openShelf(lab.read, START)
  let side: Side = "predator", length = 180, code = false, line: { v: number; name: string; under: boolean } | undefined
  let run: Run | undefined, scoring: Model | undefined, job: Promise<void> = Promise.resolve(), starting = false
  let joined = false, met = "" // do we listen to a training somewhere else, and to which run?
  const seen: Record<Side, string> = { prey: "", predator: "" }, met_: Partial<Record<Side, Met[]>> = {}, trouble: Partial<Record<Side, string>> = {}, able = fast()
  const now = (s = side) => shelf.now(s), word = (s = side) => (s === "prey" ? "birds" : "falcon"), usual = (s: Side) => (s === "prey" ? "My birds" : "My falcon"), say = (text: string) => says("t-say", text)
  // One that learns in this run. from: how it was when that began
  type Learner = { side: Side; model?: Model; from?: ReturnType<typeof before>; stage?: Stage; changed: boolean; met?: { at: number; part: Record<string, number> } } // met: how long it has played against whom
  type Run = { side: Side; by: "buttons" | "code"; trains: boolean; race: boolean; gpu: boolean; name: string; long: number; files: Record<string, string>; rule: boolean; place: string; going: Going; mine: Learner; rival: Learner; odd: string; begun: number; stored: number; moved?: boolean }
  const busy = () => (run ? ("training" as const) : scoring ? ("scoring" as const) : ("" as const)), live = (s: Side) => !!now(s)?.live
  const before = (m: Model) => ({ curve: m.curve, lines: m.lines, notes: m.notes, seconds: m.seconds, flown: m.flown, stages: m.stages, score: m.score, error: m.error, place: m.place, each: m.each })

  // ---- Whom it practises against. Several share the games, and the other side can be yours, or learn at the same time
  const foes = startFoes({
    side: () => side, busy, fixed: () => !!run && (run.by !== "buttons" || !("Suspending" in WebAssembly)), list: (s) => lab.list(s), panel: (s) => lab.panel(s).map((p) => p.id),
    mine: (s) => { const m = now(s); return m && { name: m.name, older: m.past.length, code: !races(m) } },
    drawn: (s) => Object.keys(now(s)?.lines ?? {}),
    // The match that is on goes on, unless whoever it was against has left
    changed() { const was = seen[side]; if (!run) show(); strip(); if (seen[side] !== was) watch() },
    mixed() {
      const r = run, now = (s: Side) => ({ [OTHER[s]]: Object.fromEntries(foes.of(s).map((f) => [inPython(f.id, r!.race), f.share])) })
      if (r?.by === "buttons") { r.moved = true; r.going.mix({ ...now(r.side), ...(r.race ? now(OTHER[r.side]) : {}) }) }
    },
  })
  const races = (m: Model) => m.by === "buttons" && !!m.last && !!m.plan // can it go on learning in an arms race?
  // Whom it can be watched against: its opponents, or in their own code whoever that loads
  function crowd(): Met[] {
    const first = reel ? [{ id: FILM, name: "The practice" }] : []
    if (run ? run.by === "buttons" : !code) return [...first, ...foes.of(side).map((f) => ({ id: f.id, name: foes.name(side, f.id) }))]
    const got = Object.keys(now()?.lines ?? {}).map((id): Met => met_[side]?.find((m) => m.id === id) ?? { id, name: called(id) })
    if (run?.side === side) for (const m of met_[side] ?? []) if (!got.some((g) => g.id === m.id)) got.push(m)
    return [...first, ...(got.length ? got : lab.panel(side))]
  }
  const called = (id: string, s = side) => (id === OWN || id === OLD ? foes.name(s, id) : lab.list(OTHER[s]).find((k) => k.id === id)?.name ?? (id.startsWith("rival") ? `R${id.slice(1)}` : id.split(/[\\/]/).pop()!.replace(/\.onnx$/, "")))
  const flown = (m: Met) => [FILM, OWN, OLD].includes(m.id) || !!m.pilot || (m.id.startsWith("rival") ? !!now(OTHER[side]) : lab.list(OTHER[side]).some((k) => k.id === m.id)) // can this page fly it too?
  // Their colours are those of the lines in the chart
  const box = $("t-strip"), last = (id: string) => { const all = now()?.lines[id]; return all?.length ? mean(all.slice(-6).map((p) => p[1])) : undefined }
  let now_ = "", reel: Shown | undefined, rates: [string, HTMLElement][] = []
  function strip() {
    const all = crowd()
    if (!all.some((m) => m.id === seen[side])) seen[side] = all.find((m) => m.id !== FILM && flown(m))?.id ?? (reel ? FILM : "")
    const is = JSON.stringify([side, seen[side], all.map((m) => [m.id, m.name, flown(m)])])
    if (is !== now_) {
      now_ = is; rates = []
      box.replaceChildren(...all.map((m) => { const b = el("button") as HTMLButtonElement, n = el("em"); b.type = "button"; b.style.setProperty("--c", m.id === FILM ? "var(--ink)" : `var(--s${foes.slot(side, m.id) + 1})`); b.setAttribute("aria-pressed", String(m.id === seen[side])); b.title = m.id === FILM ? "What it plays right now, in the world where it practises" : `Watch it against ${m.name}`; if (!flown(m)) { b.disabled = true; b.title = "Only your code knows how this one flies. Watch the practice instead" } b.append(el("i", "", "wing"), el("b", m.name), n); b.addEventListener("click", () => { seen[side] = m.id; strip(); watch() }); if (m.id === FILM) n.remove(); else rates.push([m.id, n]); return b }))
    }
    for (const [id, n] of rates) { const v = last(id); says(n, v === undefined ? "–" : v.toFixed(0)) }
  }
  // Who that is, ready to fly here
  const known_ = new Map<string, Promise<Chosen>>(), choose = (s: Side, id: string) => { const key = `${s}/${id}`; if (!known_.has(key)) known_.set(key, lab.choose(s, id).catch((e) => { known_.delete(key); throw e })); return known_.get(key)! }
  const theirs = (m: Model): Chosen => ({ id: "", name: m.name, pilot: shelf.pilot(m), flyer: { file: m.bytes } }), born: Partial<Record<Side, { hidden: string; who: Chosen }>> = {}
  // Somebody who knows nothing yet
  function newborn(s: Side): Chosen {
    const hidden = String(plans[s].hidden)
    if (born[s]?.hidden !== hidden) { const file = onnx(plans[s], fresh(plans[s])).buffer; born[s] = { hidden, who: { id: "", name: usual(s), pilot: lab.read(s, file).pilot, flyer: { file } } } }
    return born[s]!.who
  }
  const mine = (s = side) => { const m = now(s); return m ? theirs(m) : newborn(s) }
  async function enemy(): Promise<Chosen> {
    const o = OTHER[side], id = seen[side], m = now(o), known = met_[side]?.find((x) => x.id === id)
    if (known?.pilot) return { id: "", name: known.name, pilot: known.pilot, flyer: { file: known.file } }
    if ((id === OLD || id === "rival, earlier") && m?.past.length) { const p = m.past[(Math.random() * m.past.length) | 0]; return { id: "", name: `${m.name}, earlier`, pilot: lab.read(o, p.bytes).pilot, flyer: { file: p.bytes } } }
    if (id === OWN || id === OLD || id.startsWith("rival")) return mine(o)
    return choose(o, lab.list(o).some((k) => k.id === id) ? id : lab.panel(side)[0].id)
  }

  // ---- What it wants, and the settings behind it
  type Slider = [name: string, min: number, max: number, step: number, get: (p: Plan) => number, set: (p: Plan, v: number) => void, text: (v: number) => string]
  const plus = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0"), minus = (v: number) => (v ? `−${v}` : "0"), neat = (v: number) => +v.toFixed(4)
  const WANTS: Record<Side, Slider[]> = {
    predator: [["Catching a bird", 0, 2, 0.1, (p) => p.reward.catch, (p, v) => (p.reward.catch = v), plus], ["Being close to a bird", 0, 0.5, 0.01, (p) => p.reward.near, (p, v) => (p.reward.near = v), plus], ["A dive that misses", 0, 1, 0.05, (p) => p.reward.miss, (p, v) => (p.reward.miss = v), minus]],
    prey: [["Being caught", 0, 2, 0.1, (p) => p.reward.catch, (p, v) => (p.reward.catch = v), minus], ["Being near the falcon", 0, 0.3, 0.01, (p) => p.reward.near, (p, v) => (p.reward.near = v), minus], ["Being close to other birds", -0.05, 0.05, 0.005, (p) => p.reward.friends, (p, v) => (p.reward.friends = v), plus]],
  }
  const DEEP: Slider[] = [
    ["Neurons in its first layer", 32, 256, 32, (p) => p.hidden[0], (p, v) => (p.hidden = [v, p.side === "prey" ? v : v / 2]), String],
    ["How far ahead it thinks", 0.5, 6, 0.1, (p) => neat(STEP / (1 - p.ahead)), (p, v) => (p.ahead = 1 - STEP / v), (v) => `${v.toFixed(1)} s`],
    ["How fast it learns", 1, 30, 1, (p) => neat(p.pace * 1e4), (p, v) => (p.pace = v / 1e4), (v) => (v / 1e4).toFixed(4)],
    ["Random tries at first", 0.1, 1, 0.05, (p) => neat(Math.exp(p.loose)), (p, v) => (p.loose = Math.log(v)), (v) => v.toFixed(2)],
  ]
  function sliders(box: HTMLElement, all: Slider[]) {
    box.replaceChildren(...all.map(([name, min, max, step, get, set, text]) => {
      const d = dial(name, [min, max, step], { get: () => neat(get(plans[side])), set: (v) => { set(plans[side], v); if (name.startsWith("Neurons") && !now()) preview() }, usual: () => neat(get(START[side])), text })
      d.input.disabled = !!busy() || (all === DEEP && (step === 32 || step === 0.05) && !!now()?.plan) // what it is made of cannot change any more
      return d.row
    }))
  }
  // Which skies it practises in. At least one
  const skies = $("t-worlds"), chosenWorlds = () => plans[side].worlds ?? ["Official"]
  skies.replaceChildren(...Object.entries(WORLDS).map(([id, w]) => { const row = el("label"), tick = document.createElement("input"); Object.assign(tick, { type: "checkbox", value: id }); row.title = w.about; row.append(tick, id); tick.addEventListener("change", () => { const all = Object.keys(WORLDS).filter((k) => skies.querySelector<HTMLInputElement>(`[value="${k}"]`)!.checked); if (all.length) plans[side].worlds = all; else tick.checked = true }); return row }))
  // And its physics: one of ours, or their own world.py
  const place = $<HTMLSelectElement>("t-place"), option = (value: string, text: string, by = "", score = "") => { const o = new Option(text, value); o.dataset.by = by; if (score) o.dataset.score = score; return o }, worlds_: Record<string, string> = {}
  place.append(option("", "The official physics", "As on the leaderboard")); dropdown(place)
  // Whoever looks at the code sees their own world.py there, so that is the one that counts then
  const placeOf = (s: Side) => (code && editor.world(s) ? "own" : places[s]), worldOf = (s: Side) => { const p = placeOf(s); return p === "own" ? editor.world(s) : p ? worlds_[p] : undefined }
  place.addEventListener("change", () => { places[side] = place.value; show() })
  function physics() {
    const own = !!editor.world(side)
    if (!own && places[side] === "own") places[side] = ""
    const is = [...PLACES.filter((id) => worlds_[id]), ...(own ? ["own"] : [])]
    if (String([...place.options].slice(1).map((o) => o.value)) !== String(is)) place.replaceChildren(place.options[0], ...is.map((id) => option(id, id === "own" ? "Your own" : NAMES[id], id === "own" ? "world.py in your code" : aboutOf(worlds_[id]))))
    place.value = places[side]; place.closest(".long")!.classList.toggle("off", !!busy()); place.previousElementSibling?.previousElementSibling?.toggleAttribute("disabled", !!busy())
  }
  $("t-more").addEventListener("click", () => { const on = $("t-more-box").hidden; $("t-more-box").hidden = !on; $("t-more").setAttribute("aria-expanded", String(on)); says("t-more", on ? "Fewer settings" : "More settings") })
  const time = timer($("t-time"), "For how long?", 180, (s) => { length = s; try { localStorage.setItem("flock-long", String(s)) } catch { /* not allowed to remember */ } if (!now()) repaint(); if (code) editor.show() }), kinds = [...document.querySelectorAll<HTMLInputElement>("[name=t-side]")]
  try { const s = inSeconds(localStorage.getItem("flock-long") ?? ""), v = Number(localStorage.getItem("flock-long")); if (s && v >= 10) { length = v; time.set(v) } } catch { /* not allowed to remember */ }

  // ---- Where it runs. The graphics card needs a browser that lets Python wait for it
  const ons = [...document.querySelectorAll<HTMLInputElement>("[name=t-on]")], on = () => ons.find((r) => r.checked)!.value as "cpu" | "gpu", pick = (v: string) => ons.forEach((r) => (r.checked = r.value === v))
  const card = ("gpu" in navigator && "Suspending" in WebAssembly ? navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).then((a) => !!a && !a.info.isFallbackAdapter, () => false) : Promise.resolve(false)).then((able) => {
    let was: string[] = []
    try { was = JSON.parse(localStorage.getItem(HOW) ?? "[]") } catch { /* from an older version of this page */ }
    const gpu = ons.find((r) => r.value === "gpu")!
    gpu.disabled = !able
    gpu.closest("label")!.title = able ? "Your graphics card" : "This browser does not let the page use a graphics card for this. Chrome and Edge usually do"
    pick(able && was[1] !== "cpu" ? "gpu" : "cpu")
  })
  ons.forEach((r) => r.addEventListener("change", () => { try { localStorage.setItem(HOW, JSON.stringify(["", on()])) } catch { /* not allowed to remember */ } warm() }))

  // ---- Which model: a new one, or one from the shelf
  const which = $<HTMLSelectElement>("t-which"), gone = $<HTMLButtonElement>("t-delete"), its = $<HTMLButtonElement>("t-its-code")
  let shelved = "", sure = 0
  const day = (t: number) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? `today ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) }
  const facts_ = (m: Model) => [m.live ? "learning now" : m.seconds ? `${m.rule ? "tried" : "trained"} for ${words(Math.max(1, Math.round(m.seconds)))}` : m.by === "file" ? "a file you opened" : "", { buttons: "", code: "your code", file: "", link: "your own PyTorch" }[m.by], day(m.at)].filter(Boolean).join(", ")
  function shelve() {
    const all = shelf.list(side), is = JSON.stringify([side, all.map((m) => [m.id, m.name, m.live ? 0 : Math.round(m.seconds), m.score])])
    if (is !== shelved) { shelved = is; which.replaceChildren(option("", "A new one", "It begins from nothing"), ...all.map((m) => option(m.id, m.name, facts_(m), m.score === undefined ? "–" : m.score.toFixed(1)))) }
    which.value = now()?.id ?? ""
  }
  which.append(option("", "A new one")); dropdown(which)
  const using = (id: string) => { shelf.use(side, id); const m = now(); if (m?.plan) { plans[side] = copy(m.plan); places[side] = m.stages.at(-1)?.place ?? "" } line = undefined; delete trouble[side]; unfilm(); show(); preview(); if (m) lab.take(side, m.name, m.bytes, m.score, m.by === "buttons" || m.by === "code") }
  which.addEventListener("change", () => using(which.value))
  gone.addEventListener("click", () => {
    const m = now()
    if (!m) return
    if (performance.now() - sure > 4000) { sure = performance.now(); says(gone, "Really delete it?"); setTimeout(() => { if (performance.now() - sure >= 3900) says(gone, "Delete it") }, 4000); return }
    sure = 0; says(gone, "Delete it"); shelf.remove(m.id); using("")
  })
  // Whoever was the rival, or comes from an older version of this page, has no train.py yet: its buttons can write it
  const world_ = (m: Model) => m.files?.["world.py"] ?? worlds_[m.stages.at(-1)?.place ?? ""], drawnUp = (m: Model) => m.by === "buttons" && !!m.plan && !!m.stages.length && m.stages.every((s) => s.against.every((a) => a.id)) && (m.stages.at(-1)!.place !== "own" || !!m.files?.["world.py"]), hasCode = (m: Model) => !!m.files?.["train.py"] || drawnUp(m)
  its.addEventListener("click", async () => {
    const m = now()
    if (!m || !hasCode(m)) return
    try { await prepare() } catch { say("The template could not be loaded. Is there a connection?"); return }
    const files = { ...(m.files?.["train.py"] ? {} : program(m.side, { stages: [m.stages.at(-1)!], panel: panels(), base: base[m.side]!, world: world_(m) })), ...m.files }
    places[side] = files["world.py"] ? m.stages.at(-1)?.place ?? "" : ""
    turn_(true); await editor.open(side, !!m.rule, files, m.name); $("t-ide").scrollIntoView({ block: "start" })
  })

  // ---- The code. What the buttons say is where it begins
  const base: Partial<Record<Side, Record<string, string>>> = {}
  async function prepare() {
    await Promise.all([...SIDES.map(async (s) => { if (base[s]) return; const [train, model] = await Promise.all(["train.py", "model.py"].map((f) => template(`${s}/${f}`))); base[s] = { "train.py": train, "model.py": model } }), ...PLACES.map(async (id) => { try { worlds_[id] ??= await template(`worlds/${id}.py`) } catch { /* then it is not offered */ } })])
  }
  const with_ = (s: Side) => foes.of(s).map((f) => ({ id: f.id, name: foes.name(s, f.id), share: f.share }))
  // How hard somebody is, to begin with the easy ones
  const ease = (s: Side) => { const all = with_(s), score = (id: string) => { const v = Number(lab.list(OTHER[s]).find((k) => k.id === id)?.score); return Number.isFinite(v) && v ? (s === "prey" ? v : -v) : 1e6 }; return foes.how() === "easy" ? all.sort((a, b) => score(a.id) - score(b.id)) : all }
  function stageOf(s: Side, goes?: Model): Stage {
    const o = OTHER[s], m = now(o), plan = (p: Side, has?: Model) => { const c = copy(plans[p]); if (has?.plan) c.hidden = [...has.plan.hidden]; return c }
    return { seconds: length === Infinity ? 600 : length, against: ease(s), plan: plan(s, goes), on: on(), hard: foes.how() === "adaptive", joins: foes.how() === "easy", ...(placeOf(s) ? { place: placeOf(s) } : {}), ...(foes.both() ? { together: { name: m && races(m) ? m.name : usual(o), plan: plan(o, m && races(m) ? m : undefined), against: with_(o) } } : {}) }
  }
  const panels = () => ({ prey: lab.panel("prey").map((p) => p.id), predator: lab.panel("predator").map((p) => p.id) })
  const written = (s: Side, stages: Stage[], world = worldOf(s)) => program(s, { stages, panel: panels(), base: base[s]!, world })
  const editor = startCode({
    side: () => side, go: () => (run ? stop() : start(false, true)), edited: () => show(),
    buttons: (s) => { if (!base[s]) throw new Error("no"); const { "world.py": w, ...files } = written(s, [stageOf(s, goesOn() ? now(s) : undefined)]); return w && placeOf(s) !== "own" ? { ...files, "world.py": w } : files }, // their own world is theirs
  })
  document.querySelectorAll("[name=c-kind]").forEach((r) => r.addEventListener("change", () => show()))
  // Did they write anything themselves? Otherwise it is what the buttons say, whichever way they look at it
  const byHand = (s = side) => code && (editor.rule() || editor.changed(s).length > 0)
  const goesOn = (m = now()) => { if (!m?.last || m.live) return false; return byHand() ? !editor.rule() && editor.resumes(side) : m.by === "buttons" && !!m.plan }

  const turnTo = (s: Side) => { if (s !== side) line = undefined; side = s; show(); preview() }
  kinds.forEach((r) => r.addEventListener("change", () => turnTo(r.value as Side)))
  // The address says which way it is, so that it can be shared
  const ways = [...document.querySelectorAll<HTMLInputElement>("[name=t-way]")], turn_ = (to: boolean) => {
    if (to !== code) { if (!to && editor.world(side)) places[side] = "own"; code = to; show(); strip() }
    ways.forEach((r) => (r.checked = (r.value === "code") === code))
    if (!$("view-train").hidden) try { window.history.replaceState(null, "", code ? "#yours" : "#train") } catch { /* it stays as it was */ }
  }
  ways.forEach((r) => r.addEventListener("change", () => turn_(r.value === "code")))

  // ---- Everything on the page that depends on where we are
  const go = $<HTMLButtonElement>("t-go"), anew = $<HTMLButtonElement>("t-again"), quick = $<HTMLButtonElement>("c-run"), join = $<HTMLButtonElement>("t-join"), after = ["t-watch", "t-compare", "t-score", "t-fly"].map((id) => $<HTMLButtonElement>(id)), title = $<HTMLInputElement>("t-name")
  function show() {
    const m = now(), locked = !!busy(), here = !!run && (run.side === side || run.race), more = goesOn(), hand = byHand(), code_ = !!m && hasCode(m), folder = code_ && !m!.live
    kinds.forEach((r) => (r.checked = r.value === side))
    $("t-easy").hidden = code; $("t-code").hidden = $("t-ide").hidden = !code
    document.querySelectorAll<HTMLElement>("[data-code]").forEach((e) => e.classList.toggle("off", e.dataset.code !== side))
    document.querySelectorAll<HTMLElement>("[data-prey]").forEach((e) => says(e, e.dataset[side]!))
    if (code) editor.show(); else { sliders($("t-wants"), WANTS[side]); sliders($("t-deep"), DEEP); foes.show(); physics(); skies.querySelectorAll("input").forEach((i) => { i.checked = chosenWorlds().includes(i.value); i.disabled = locked }) }
    time.lock(locked); ons[0].closest("fieldset")!.disabled = locked
    shelve(); which.closest(".which")!.classList.toggle("off", locked); which.previousElementSibling?.previousElementSibling?.toggleAttribute("disabled", locked)
    gone.disabled = !m || locked; its.disabled = !code_ || locked
    strip()
    says(go, run ? "Stop here" : more ? "Keep training" : hand ? "Run your code" : "Start training"); says(anew, hand ? "Run it from nothing" : "Start a new one")
    go.classList.toggle("main", !run); go.disabled = starting || !able || (run ? !here : !!scoring); anew.disabled = !more || locked || !able
    says(quick, run ? "Stop" : "Run"); quick.classList.toggle("main", !run); quick.disabled = go.disabled
    after.forEach((b) => (b.disabled = !m || !!scoring))
    after[3].hidden = side !== "prey"
    $("t-send-easy").hidden = m?.by === "code"; $("t-send-code").hidden = m?.by !== "code"
    for (const id of ["t-save", "c-folder"]) $<HTMLButtonElement>(id).disabled = !folder || locked
    if (document.activeElement !== title || title.dataset.of !== (m?.id ?? side)) title.value = m?.name ?? usual(side)
    title.dataset.of = m?.id ?? side; title.disabled = !m || locked
    says("t-title", side === "prey" ? "Your birds" : "Your falcon")
    says("t-long", m?.rule ? "Tried for" : "Trained for"); says("t-fact", side === "prey" ? "A bird lasts" : "Dives that hit")
    says("t-note", !code ? (editor.changed(side).length ? `You changed ${editor.changed(side).join(" and ")} by hand. That runs when you turn to Code. Here, the buttons count.` : "The buttons write a train.py and run it. Turn to Code to see it, and to change anything.") : hand ? "Your code is below. It runs right here in your browser, on your own computer: nothing to install." : "This is what the buttons say, as code. Change anything below, and it is yours.")
    facts()
    lab.standing($("t-ladder"), side, m?.name ?? usual(side), m?.score, scoring === m && m ? "…" : run && here ? "–" : m ? "?" : "–", m?.error)
    const names = lab.panel(side), most = Math.max(1, ...(m?.each ?? []).map((x) => x.v))
    $("t-each").replaceChildren(...names.map(({ name }, k) => { const li = el("li"), i = el("i"), v = m?.each?.[k]?.v; i.style.setProperty("--v", String((v ?? 0) / most)); li.append(el("span", `${side === "prey" ? "Hunted by" : "Hunting"} ${name}`), i, el("em", v === undefined ? "–" : v.toFixed(1))); return li }))
    join.disabled = !!run
    if (!scoring) say(state())
    repaint()
  }
  function state(): string {
    const m = now(), many = side === "prey"
    if (!able) return "This browser is too old to train a model. A newer Firefox, Chrome, Edge or Safari can."
    if (run && !run.race && run.side !== side) return `Your ${word(run.side)} ${run.side === "prey" ? "are" : "is"} training now. Your ${word()} can start after that`
    if (run) return !run.trains ? (reel ? "This is your world" : "Python is starting") : m?.live ? m.place ?? (run.rule ? "Playing practice matches" : run.race ? "Both are practising against each other" : many ? "They are practising" : "It is practising") : trouble[side] ?? (run.race && run.side !== side && run.mine.model ? `Your ${word()} ${many ? "begin" : "begins"} in a moment` : "Python is starting")
    return trouble[side] ?? (m ? m.place ?? (m.live ? (many ? "They are practising" : "It is practising") : "Not scored yet") : `${many ? "They know" : "It knows"} nothing yet. Press ${byHand() ? "Run your code" : "Start training"}.`)
  }
  function facts() {
    const m = now(), all = m?.curve, rate = all?.length ? mean(all.slice(-6).map((p) => p[1])) : undefined
    says("t-rate", rate === undefined ? "–" : rate.toFixed(0))
    lab.stage.learns((!!run && run.trains) || SIDES.some(live))
    strip()
    says("t-left", run && (run.side === side || run.race) ? (m?.live && m.left !== undefined ? minutes(Math.max(0, m.left)) : run.long === Infinity ? "–" : minutes(run.long)) : m?.live && m.left !== undefined ? minutes(m.left) : "–")
    says("t-flown", m?.seconds ? minutes(m.seconds) : "–"); says("t-sky", m?.flown ? long(m.flown) : "–")
    says("t-hits", !m ? "–" : side === "prey" ? (rate ? `${Math.round((60 * 60) / rate)} s` : "–") : m.hits ? `${Math.round(m.hits * 100)}%` : "–")
  }
  // Several games of the same kind next to each other jump up and down: the lines show the last few rounds together
  const round_ = (s: number) => [60, 180, 600, 1800, 3600, 7200, 14400, 28800, 86400].find((v) => v >= s) ?? Math.ceil(s / 86400) * 86400
  const calm = (all: Points) => all.map(([t], k): [number, number] => { const from = Math.max(0, k - 5); let s = 0; for (let i = from; i <= k; i++) s += all[i][1]; return [t, s / (k - from + 1)] })
  lines("t-curve", () => {
    const m = now(), all = m?.curve ?? [], each = Object.entries(m?.lines ?? {}).filter(([, l]) => l.length), several = each.length > 1, l = run && [run.mine, run.rival].find((l) => l.side === side && (l.model || l === run!.mine)), from = l?.from?.seconds ?? 0
    const end = l ? (run!.long === Infinity ? round_(m?.seconds ?? 0) : from + run!.long) : m?.live ? Math.max(60, m.seconds + (m.left ?? 0)) : m?.seconds || (length === Infinity ? 600 : length)
    const parts = several ? each.map(([id, at]) => ({ name: called(id), colour: S[foes.slot(side, id)], at: calm(at) })) : [], sum = calm(all), mark = several || !all.length ? undefined : line
    const most = Math.max(60, mark?.v ?? 0, ...sum.map((p) => p[1]), ...parts.flatMap((p) => p.at.map((q) => q[1]))), high = Math.ceil((most * 1.12) / 40) * 40
    return { lines: several ? [...parts, { name: "Average", colour: C.ink, at: sum, bold: true }] : [{ name: "It", colour: side === "prey" ? C.blue : C.red, at: sum, fill: true }], x: [0, end], y: [0, high], xs: minutes, ys: (v) => String(Math.round(v)), mark, named: several, notes: m?.by === "buttons" ? undefined : m?.notes }
  })

  // ---- Watching it while it learns
  let turn = 0
  const preview = () => watch()
  // Another opponent: a new match. Or the practice itself
  async function watch() {
    const k = ++turn, on = reel && seen[side] === FILM ? reel : undefined
    where(on)
    if (on) { lab.stage.cast(on.who, side, on); return }
    const got = await enemy().catch(() => undefined)
    if (k === turn && got) lab.stage.cast({ [side]: mine(), [OTHER[side]]: got }, side)
  }
  const short = (v: number) => String(+v.toFixed(2)), where = (on?: Shown) => says("t-where", on ? `The practice: ${on.film.about.birds} birds in a sky of ${short(2 * on.film.about.rules.width)} by ${short(2 * on.film.about.rules.height)}` : "In the official world, as good as it is right now")
  // Who plays in a film: names that the leaderboard knows, or whoever is learning right now
  async function player(s: Side, id: string | undefined): Promise<Chosen> {
    if (!id || id.startsWith("rival")) return live(s) || id ? mine(s) : lab.nobody // no name: the one that learns
    const m = met_[OTHER[s]]?.find((x) => x.id === id && x.pilot)
    if (m) return { id: "", name: m.name, pilot: m.pilot!, flyer: { file: m.file } }
    return lab.list(s).some((k) => k.id === id) ? choose(s, id).catch(() => lab.nobody) : lab.nobody
  }
  let films_ = 0
  async function take_(about: About, bytes: ArrayBuffer) {
    const got = film(about, bytes), mine = films_
    if (!got) return
    const [prey, predator] = await Promise.all([player("prey", got.about.prey), player("predator", got.about.predator)]), first = !reel
    if (mine !== films_) return
    reel = { film: got, who: { prey, predator } }
    if (seen[side] === FILM && !first) { lab.stage.next(reel); where(reel); return }
    if (!first) return
    // Another world than the official one is worth a look
    if (run ? !run.trains || !!run.place || !!run.files["world.py"] : !live(side)) seen[side] = FILM
    if (run?.trains) strip(); else show()
    if (seen[side] === FILM) watch()
  }
  const unfilm = () => { films_++; reel = undefined; for (const s of SIDES) if (seen[s] === FILM) seen[s] = "" }

  // ---- Training
  const keep = () => { for (const l of run ? [run.mine, run.rival] : []) if (l.model && l.changed) shelf.save(l.model) }, stay = (e: BeforeUnloadEvent) => { e.preventDefault(); keep() }
  // goes: the one in use goes on learning. Otherwise a new one begins from nothing. open: run the file that is open in the editor
  async function start(goes: boolean, open = false) {
    if (run || starting || !able) return
    starting = true; delete trouble[side]; show()
    try {
      if (scoring) { lab.stop(); await job }
      await Promise.all([prepare(), card])
      const s = side, o = OTHER[s], hand = byHand(s), m = goes && goesOn() ? now(s) : undefined, asked = code ? await editor.ask(open) : undefined
      if (code && !asked) return
      const trains = asked?.trains ?? true, by = hand || !trains ? ("code" as const) : ("buttons" as const), stage = by === "buttons" ? stageOf(s, m) : undefined, race = !!stage?.together, rule = !!asked?.desk.endsWith("heuristic")
      // What the leaderboard asks for comes from the editor, in both ways
      const files = stage ? { ...editor.papers(s), ...Object.fromEntries((asked?.hand ?? []).map((f) => [f, asked!.files[f]])), ...written(s, [stage]) } : asked!.files, given: Record<string, string | ArrayBuffer> = { ...files }, train = files["train.py"]
      const other = now(o), rival = race && other && races(other) ? other : undefined, args = trains ? ["--minutes", length === Infinity ? "inf" : String(+(length / 60).toFixed(3))] : []
      if (m) given["last.pt"] = m.last!
      if (rival) given["rival.pt"] = rival.last!
      if (m || rival) args.push("--resume")
      if (other && train.includes(MINE)) given[MINE] = other.bytes
      if (other && train.includes(BEFORE)) (other.past.length ? other.past : [other]).forEach((p, k) => (given[BEFORE.replace("*", String(k + 1))] = p.bytes))
      const copies = on() === "cpu" && trains && /\blive\.average\(/.test(train) ? cores() : 1, name = m?.name ?? shelf.free(s, by === "code" ? asked!.name : usual(s)), folder = slug(name) || `my-${word(s)}`, gpu = on() === "gpu", script = asked?.script ?? "train.py"
      if (joined) connect(false)
      unfilm(); line = undefined; delete met_[s]; if (trains) shelf.use(s, m?.id ?? ""); if (race) { shelf.use(o, rival?.id ?? ""); delete met_[o] }
      const from = m && before(m), before_ = rival && before(rival)
      for (const x of [m, rival]) if (x) Object.assign(x, { score: undefined, error: undefined, place: undefined, each: undefined })
      editor.runs(s, `$ python models/${s}/${folder}/${script}${args.length ? ` ${args.join(" ")}` : ""}`)
      addEventListener("beforeunload", stay); awake("train", true)
      const mine = (run = { side: s, by, trains, race, gpu, name, long: length, files, rule, place: stage?.place ?? "", odd: "", begun: performance.now(), stored: -1e9, mine: { side: s, model: m, from, stage, changed: false }, rival: { side: o, model: rival, from: before_, stage: stage?.together && { ...stage, plan: stage.together.plan!, against: stage.together.against!, together: { name, plan: stage.plan, against: stage.against as { id: string; name: string; share: number }[] } }, changed: false }, going: undefined as unknown as Going })
      mine.going = begin({ side: s, name: folder, files: given, script, args, gpu, known: lab.known(), panel: panels(), from: FROM, copies }, (n) => { if (run === mine) hear(n) })
      if (by === "buttons" && !race && stage!.against.length === 1) enemyOf(s, stage!.against[0].id!).then((foe) => lab.simple(s, foe)).then((v) => { if (run === mine) { line = { ...v, under: s === "prey" }; repaint() } }, () => {})
    } catch (e) { const why = (e as Error).message; trouble[side] = why === "no" || /fetch|network/i.test(why) ? "The template could not be loaded. Is there a connection?" : why }
    finally { starting = false; show(); preview() }
  }
  const enemyOf = (s: Side, id: string): Promise<Chosen> => (id === OWN || id === OLD ? Promise.resolve(mine(OTHER[s])) : choose(OTHER[s], id))
  // Its names in Python, and here
  const back: Record<string, string> = { rival: OWN, "rival, earlier": OLD, [MINE]: OWN, [BEFORE]: OLD }, unnamed = (r: Run, id: string) => (r.by === "buttons" ? back[id] ?? id : id)
  const joinedTo = (was: Points | undefined, more: Points, at: number) => (was?.length ? thin([...was, ...more.map(([t, v]): [number, number] => [+(t + at).toFixed(1), v])]) : more)
  const LOST = /not a number/ // a learning rate that is too high ends like this, and nothing brings it back
  function hear(n: News) {
    const r = run!
    if (n.step) editor.tell(n.step === "Training" ? `Running on your ${r.gpu ? "graphics card" : "processor"}` : `${n.step}. The first time this takes a few seconds`)
    if (n.say !== undefined) editor.write(n.say, n.bad ? "c-bad" : "")
    if (n.met) meets(n.met.side === "prey" ? "predator" : "prey", n.met.id, n.met.file as Uint8Array<ArrayBuffer> | undefined)
    if (n.film) take_(JSON.parse(n.film), (n.file as Uint8Array<ArrayBuffer>).buffer)
    if (n.saved) { const l = n.saved === "last.pt" ? r.mine : r.rival; if (l.model && l.changed && !r.odd) l.model.last = (n.file as Uint8Array<ArrayBuffer>).buffer }
    if (n.info) { const how = JSON.parse(n.info) as Live; editor.numbers(how.numbers); if (n.show) try { learned(n.show, how, n) } catch (e) { const why = (e as Error).message; if (r.by === "buttons" || LOST.test(why)) { r.going.stop(); finish({ over: "", error: LOST.test(why) ? "Its numbers became too large. Try a lower learning speed" : why }); return } if (why !== r.odd) editor.write((r.odd = `The lab cannot show this model: ${why}`), "c-bad") } }
    if (n.over !== undefined) finish(n)
  }
  // It has learned something. This page shows it, and keeps it
  function learned(s: Side, how: Live, n: News) {
    const r = run!, l = s === r.side ? r.mine : r.rival, first = !l.model || !l.changed
    if (n.file) {
      const bytes = (n.file as Uint8Array<ArrayBuffer>).buffer, { weights } = lab.read(s, bytes) // it also asks it something: an answer that is no number is an error
      const { "train.py": _, "model.py": __, "world.py": ___, ...own } = l.model?.files ?? {}, w = r.files["world.py"] // the buttons can write the rival's code when somebody asks for it
      const made = { files: s === r.side ? r.files : { ...own, ...(w ? { "world.py": w } : {}) }, rule: s === r.side && r.rule }
      if (!l.model) l.model = shelf.add({ side: s, name: s === r.side ? r.name : shelf.free(s, r.by === "buttons" ? usual(s) : `${r.name}-rival`), by: r.by, bytes, weights, ...made })
      else Object.assign(l.model, { bytes, weights, by: r.by, ...made })
      if (l.stage) { l.model.plan = l.stage.plan; l.model.stages = [...(l.from?.stages ?? []), l.stage] }
      l.changed = true; l.model.live = true
    }
    const m = l.model
    if (!m) return
    const at = l.from?.seconds ?? 0
    m.seconds = at + how.seconds; m.left = how.left ?? undefined; m.curve = joinedTo(l.from?.curve, how.points, at)
    m.lines = { ...l.from?.lines, ...Object.fromEntries(Object.entries(how.each ?? {}).map(([id, p]) => { const k = unnamed(r, id); return [k, joinedTo(l.from?.lines[k], p, at)] })) }
    m.notes = [...(l.from?.notes ?? []), ...(how.notes ?? []).map(([t, w]): [number, string] => [t + at, w])]
    if (n.flown) m.flown = (l.from?.flown ?? 0) + n.flown
    if (n.hits !== undefined) m.hits = n.hits
    if (l.stage) {
      l.stage.seconds = Math.round(how.seconds)
      // When somebody moves the shares on the way, what it says in the end is how it really was
      const met = (l.met ??= { at: 0, part: {} })
      for (const [id, v] of Object.entries(how.shares ?? {})) { const k = unnamed(r, id); met.part[k] = (met.part[k] ?? 0) + v * (how.seconds - met.at) }
      met.at = how.seconds
      const all = Object.values(met.part).reduce((a, v) => a + v, 0)
      if (r.moved && all) {
        l.stage.against = l.stage.against.map((a) => ({ ...a, share: (met.part[a.id!] ?? 0) / all }))
        const other = (l === r.mine ? r.rival : r.mine).stage?.together
        if (other) other.against = l.stage.against as typeof other.against
      }
    }
    // As older versions they are opponents later on
    if (n.file && m.seconds - (m.past.at(-1)?.at ?? at) > Math.max(8, how.seconds / 8, r.long === Infinity ? 0 : r.long / 12)) shelf.remember(m)
    if (n.file && performance.now() - r.stored > Math.min(60, Math.max(10, how.seconds / 10)) * 1000) { r.stored = performance.now(); keep() }
    if (r.by === "buttons" && how.shares && foes.how() !== "set") foes.now(s, Object.fromEntries(Object.entries(how.shares).map(([id, v]) => [unnamed(r, id), v])))
    // Whoever is watched right now flies with what it has just learned
    if (n.file && (s === side || seen[side] === OWN || seen[side] === "rival")) lab.stage.renew(s, theirs(m))
    if (first && n.file) { show(); if (s !== side && (seen[side] === OWN || seen[side] === "rival")) watch() } else if (s === side) { facts(); repaint() }
  }
  function meets(s: Side, id: string, file?: Uint8Array<ArrayBuffer>) {
    const all = (met_[s] ??= [])
    if (all.some((m) => m.id === id)) return
    all.push({ id, name: called(id, s), pilot: file ? lab.read(OTHER[s], file.buffer).pilot : undefined, file: file?.buffer })
    if (s === side) strip()
  }
  function stop(now = false) {
    if (!run) return
    run.going.stop(now); editor.write("Stopped", "c-note"); finish()
  }
  // It is over: it reached its end, somebody stopped it, or something went wrong
  async function finish(n?: News) {
    const r = run!, s = r.side, ls = [r.mine, r.rival], took = words(Math.max(1, Math.round((performance.now() - r.begun) / 1000)))
    let why = n?.error
    if (why && /fetch|import|network/i.test(why) && editor.quiet()) why = "Python could not be loaded. Is there a connection?"
    if (r.trains && n?.file && !why) try {
      // What the program wrote in the end is what counts
      const bytes = (n.file as Uint8Array<ArrayBuffer>).buffer, { weights } = lab.read(s, bytes)
      if (r.mine.model) Object.assign(r.mine.model, { bytes, weights }); else r.mine.model = shelf.add({ side: s, name: r.name, by: r.by, bytes, weights, files: r.files, rule: r.rule, seconds: (performance.now() - r.begun) / 1000 })
      r.mine.changed = true
    } catch (e) { why = LOST.test((e as Error).message) ? "Its numbers became too large. Try a lower learning speed" : `This model.onnx cannot be used: ${(e as Error).message}` }
    run = undefined; removeEventListener("beforeunload", stay); awake("train", false); editor.runs(undefined); foes.now()
    for (const l of ls) if (l.model) { l.model.live = false; l.model.left = undefined; if (l.changed) { shelf.remember(l.model); shelf.save(l.model) } else if (l.from) Object.assign(l.model, l.from) } // it is still what it was
    if (why) { trouble[s] = r.by === "buttons" || /^Its numbers/.test(why) ? `That did not work: ${why.replace(/\.$/, "")}.` : "Your code stopped with an error. The editor shows where"; editor.wrong(why, s) }
    else if (!n) editor.tell(r.mine.changed ? "Stopped. What it learned until then is kept" : "Stopped", false, s)
    else editor.tell(`Done in ${took}${r.mine.model || !r.trains ? "" : ". It wrote no model.onnx"}`, false, s)
    if (trouble[s] && r.mine.changed) trouble[s] += " What it learned until then is kept."
    show(); if (r.trains) preview()
    setTimeout(warm, 2500)
    if (r.trains && !why) for (const l of ls) if (!run && !starting && l.model && l.changed && (l === r.mine || r.by === "buttons")) await score(l.model)
  }
  slept(() => { if (run) editor.write("Your browser paused this tab in the background. It goes on now", "c-note") })
  addEventListener("pagehide", () => stop(true)) // what it has learned is kept. Whoever comes back finds it there

  // The same matches as the check on GitHub
  const score = (m: Model) => (job = job.then(() => scored(m)))
  // Hands the one on this screen to the other pages of the lab
  const hand = (m = now()!) => lab.take(m.side, m.name, m.bytes, m.score, m.by === "buttons" || m.by === "code")
  async function scored(m: Model) {
    const when = m.live ? ` after ${minutes(m.seconds)}` : ""
    scoring = m; m.score = m.each = undefined; delete trouble[m.side]; show(); say("Playing the matches of the leaderboard…")
    try {
      const own = await hand(m), r = await lab.judge(own, m.side, (k, of) => { if (side === m.side && now() === m) lab.standing($("t-ladder"), side, m.name, undefined, `${Math.round((k / of) * 100)}%`) })
      m.score = r.score; m.error = r.error; m.each = r.each; m.place = `About ${Math.round(r.score)} ${Math.round(r.score) === 1 ? "bird" : "birds"} a minute${when}, around place ${r.place} of ${r.of}`
    } catch (e) { m.place = (e as Error).message }
    scoring = undefined; shelf.save(m); show()
  }
  go.addEventListener("click", () => (run ? stop() : start(goesOn())))
  anew.addEventListener("click", () => start(false))
  quick.addEventListener("click", () => (run ? stop() : start(false, true)))
  title.addEventListener("change", () => { const m = now(), name = title.value.trim(); if (m && name) { m.name = name; shelf.save(m); hand(m).then(show) } })
  after[0].addEventListener("click", () => hand().then(() => lab.watch(side)))
  after[3].addEventListener("click", () => hand().then(() => lab.fly()))
  after[1].addEventListener("click", () => hand().then(() => lab.compare(side)))
  after[2].addEventListener("click", () => { const m = now(); if (m && !scoring) score(m) })

  // ---- Everything the leaderboard asks for, in one folder
  function method(m: Model) {
    const p = m.plan!, r = p.reward, falcon = p.side === "predator", part = (v: number, text: string) => (v ? [`${v} ${text}`] : [])
    const wants = falcon ? [...part(r.catch, "for every bird it catches"), ...part(r.near, "× exp(−distance / 0.2) for being close to the easiest bird"), ...part(-r.miss, "for a dive that catches nothing")] : [...part(-r.catch, "for being caught"), ...part(-r.near, "× exp(−distance / 0.3) for being near the falcon"), ...part(r.friends, "for having all six neighbours very close, less when they are further away"), ...part(-r.edge, "for touching an edge")]
    const own = m.stages.some((s) => s.against.some((a) => (a.id === OWN || a.id === OLD) && !s.together)), total = m.stages.reduce((a, s) => a + s.seconds, 0), row = (s: Stage, k: number) => `${m.stages.length > 1 ? `${k + 1}. ` : ""}${minutes(s.seconds)} minutes against ${s.against.map((a) => `${a.name} (${Math.round(a.share * 100)}% of the games)`).join(", ")}, on the ${s.on === "gpu" ? "graphics card" : "processor"}. Learning rate ${s.plan.pace}, discount ${s.plan.ahead.toFixed(4)}, worlds: ${(s.plan.worlds ?? ["Official"]).join(", ")}${s.place ? `, with the physics in world.py` : ""}${s.together ? `. ${s.together.name} learned at the same time, and both met the newest version of each other` : ""}${s.hard ? ". Whoever it was worst against got more of the games" : ""}${s.joins ? ". It began with the easiest opponent, and the others joined one after the other" : ""}${m.stages.length > 1 ? `, reward ${JSON.stringify(s.plan.reward)}` : ""}.`
    return `# ${m.name}\n\n## Method\n\nProximal policy optimization (PPO), trained in the browser with Flock Lab. The network sees the ${falcon ? 328 : 34} numbers of a ${falcon ? "falcon" : "bird"}, has two layers of ${p.hidden.join(" and ")} neurons with tanh, and gives ${falcon ? 3 : 2} numbers. A second network of the same size guesses how good a moment is, and is only used for training.\n\nThe reward, each twentieth of a second:\n\n${wants.map((t) => `- ${t.replace("-", "−")}`).join("\n")}\n\n## Training\n\n${m.stages.map(row).join("\n")}\n\n${m.flown ? `Altogether ${long(m.flown).replace(" h", " hours")} of flying. ` : ""}The practice sky has 60 birds and is a quarter of the size of the official one, so there is as much room for each bird.\n\n## Code\n\n\`train.py\` in this folder is the whole method. To repeat it: \`python train.py --minutes ${+(total / 60).toFixed(1)}\`, or open it in [Flock Lab](https://jlamprou.github.io/play/lab/#yours).${own ? `\n\nSome of the games were against ${[...new Set(m.stages.flatMap((s) => (s.together ? [] : s.against.filter((a) => a.id === OWN || a.id === OLD).map((a) => a.name))))].join(" and ")}, models of my own that are not in this folder.` : ""}\n`
  }
  function folder(m: Model) {
    const id = slug(m.name) || `my-${word(m.side)}`, a = el("a") as HTMLAnchorElement, files: Record<string, string> = { ...m.files }
    if (m.by === "buttons") {
      Object.assign(files, program(m.side, { stages: m.stages, panel: panels(), base: base[m.side]!, world: world_(m) }))
      files["method.md"] ??= method(m) // unless they wrote it themselves
      files["card.json"] ??= JSON.stringify({ name: m.name, author: $<HTMLInputElement>("t-author").value.trim() || "Your name", github: $<HTMLInputElement>("t-github").value.trim().replace(/^.*\//, "").replace(/^@/, ""), kind: "learned", method: "PPO, two layers", about: "Trained in the browser" }, null, 2) + "\n"
    }
    a.href = URL.createObjectURL(zip([[`${id}/model.onnx`, new Uint8Array(m.bytes)], ...Object.entries(files).map(([f, t]) => [`${id}/${f}`, t] as [string, string])]))
    a.download = `${id}.zip`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  for (const id of ["t-save", "c-folder"]) $(id).addEventListener("click", async () => { const m = now(); if (!m || !hasCode(m)) return; try { await prepare(); folder(m) } catch { say("The template could not be loaded. Is there a connection?") } })

  // ---- A training somewhere else on this computer: python/live.py tells how it goes, and hands over its newest model
  type State = "off" | "looking" | "on" | "done" | "lost"
  const link = (state: State, what: string, text: string) => { if (join.dataset.state !== state) join.dataset.state = state; says("t-join-say", what); says("t-join-do", state === "off" ? "" : joined ? "Disconnect" : "Connect again"); says("t-link", text) }
  const LOOKS = "Looking for your training", ASKING = "If your browser asks, let this page reach your computer.", NEW = "You see its newest model here, a few seconds old."
  const FIRST = $("t-link").textContent!
  let turns = 0, silent = 0
  // Browsers do not agree yet on what this permission is called
  async function refused() {
    for (const name of ["loopback-network", "local-network-access"]) try { return (await navigator.permissions.query({ name: name as PermissionName })).state === "denied" } catch { /* this browser does not know it */ }
    return false
  }
  const linked = (id: string, s: Side) => shelf.list(s).find((m) => m.run === id)
  async function listen(mine: number) {
    let ended = false, news = false // news: more than numbers has changed
    try {
      // The first time, the browser may ask the visitor whether this page may reach their computer: leave them time to answer
      const got = await fetch(PORT, { cache: "no-store", signal: AbortSignal.timeout(met ? 4000 : 60000) })
      if (!got.ok) throw new Error("no")
      const told = (await got.json()) as Told, fresh = met !== told.id
      if (mine !== turns) return
      const on = SIDES.filter((s) => told.models?.[s]?.version)
      for (const s of on) {
        const t = told.models[s]!
        let m = linked(told.id, s)
        if (!m || m.version !== t.version) {
          const bytes = await (await fetch(`${PORT}${s}.onnx`, { cache: "no-store", signal: AbortSignal.timeout(20000) })).arrayBuffer(), { weights } = lab.read(s, bytes)
          if (mine !== turns) return
          if (m) Object.assign(m, { bytes, weights, version: t.version }); else m = shelf.add({ side: s, name: shelf.free(s, String(t.name).slice(0, 30)), by: "link", bytes, weights, run: told.id, version: t.version }), news = true
          m.live = true
          if (now(s) === m && s === side) lab.stage.renew(s, theirs(m))
        }
        Object.assign(m, { curve: t.points.filter((p) => p.every(Number.isFinite)), lines: t.each ?? {}, notes: t.notes ?? [], seconds: +t.seconds, left: t.left === null ? undefined : Math.max(0, +t.left), live: !t.done })
        if (t.done) { shelf.save(m); news = true }
      }
      const all = told.numbers ?? on.map((s) => told.models[s]!.numbers).find(Boolean)
      if (all) editor.numbers(all)
      if (told.sky && told.sky.version !== reel?.film.about.version) { const film = await (await fetch(`${PORT}sky`, { cache: "no-store", signal: AbortSignal.timeout(20000) })).arrayBuffer(); if (mine !== turns) return; await take_(told.sky, film) }
      silent = 0
      if (on.length) {
        ended = on.every((s) => !linked(told.id, s)?.live)
        const names = on.map((s) => String(told.models[s]!.name).slice(0, 30)).join(" and ")
        if (ended) joined = false
        link(ended ? "done" : "on", ended ? `${names} has finished` : `Connected to ${names}`, ended ? "This is its last model." : NEW)
        if (fresh) { news = true; met = told.id; if (!on.includes(side)) turnTo(on[0]); else preview() }
      } else link("on", "Connected", told.sky ? "You see its world here." : "Waiting for its first model.")
    } catch (e) {
      if (mine !== turns) return
      const o = SIDES.map((s) => now(s)).filter((o) => o?.live && o.by === "link"), m = (e as Error).message
      if (/numbers|support|ONNX|weights|MB/i.test(m)) link("lost", "Its model does not work", `${m}.`)
      else if (o.length) { if (++silent > 3) { o.forEach((x) => { x!.live = false; shelf.save(x!) }); joined = false; link("lost", "It stopped answering", "Did your training stop? This is its last model."); ended = true } }
      else if (await refused()) link("lost", "Not allowed", "Your browser does not let this page reach your computer. You can allow it in the settings of this site, next to the address.")
      else link("looking", LOOKS, ++silent < 5 ? ASKING : "Nothing found yet. Is it running? Safari never allows this: open the file instead.")
    }
    if (ended) { joined = false; turns++; remembers(false) }
    if (scoring || !(news || ended)) { facts(); repaint() } else show()
    // The last model counts, also when an earlier one was scored on the way
    if (ended) { const m = now(); if (m?.by === "link" && (m.score === undefined || / after /.test(m.place ?? ""))) score(m) }
    if (!ended) setTimeout(() => { if (mine === turns) listen(mine) }, 2000)
  }
  // After a reload it goes on listening
  const remembers = (on: boolean) => { try { if (on) sessionStorage.setItem("flock-join", "1"); else sessionStorage.removeItem("flock-join") } catch { /* not allowed to remember */ } }
  const connect = (on: boolean) => {
    joined = on; silent = 0; turns++; remembers(on)
    if (on) { unfilm(); met = ""; link("looking", LOOKS, ASKING); listen(turns) } else { for (const s of SIDES) for (const m of shelf.list(s)) if (m.by === "link" && m.live) { m.live = false; shelf.save(m) } link("off", "Connect to my training", FIRST) }
    show()
  }
  join.addEventListener("click", () => connect(!joined))

  // ---- What the rest of the lab asks of this page
  // One Python for those who only look, and the other copies as soon as somebody uses the settings
  let touched = false
  for (const e of ["pointerover", "pointerdown", "focusin"]) for (const box of [document.querySelector(".gym > .plan")!, $("t-ide")]) box.addEventListener(e, () => { if (!touched) { touched = true; warm() } })
  const warm = () => card.then(() => { if (!run && !starting && !$("view-train").hidden) ready(touched && on() === "cpu" ? cores() : 1) })
  // Whoever goes somewhere else for some minutes does not need them, and they take a lot of memory
  let away = 0
  const gone_ = () => document.hidden || $("view-train").hidden
  setInterval(() => { if (!gone_()) away = 0; else if (++away === 3 && !run && !starting) rest() }, 60000)
  document.addEventListener("visibilitychange", () => { if (!gone_() && away > 2) { away = 0; warm() } })
  const free = async () => { if (run) throw new Error("Please stop the training first"); if (scoring) { lab.stop(); await job } }
  const gym: Gym = {
    turn: turn_, look() { preview(); setTimeout(warm, 600) },
    async world(numbers) {
      await free(); turn_(true); await editor.numbered(numbers); places[side] = "own"
      setTimeout(() => $("t-ide").scrollIntoView({ block: "start" }), 60)
    },
    async open(s, name, bytes) {
      const got = lab.read(s, bytes)
      await free()
      if (joined) connect(false)
      const m = shelf.add({ side: s, name: shelf.free(s, name.slice(0, 30)), by: "file", bytes, weights: got.weights })
      shelf.save(m); unfilm()
      link("off", "Connect to my training", `You opened ${name}.onnx.`)
      turn_(true); turnTo(s); score(m)
    },
  }
  for (const s of SIDES) { const m = now(s); if (!m) continue; if (m.plan) { plans[s] = copy(m.plan); places[s] = m.stages.at(-1)?.place ?? "" } await lab.take(s, m.name, m.bytes, m.score, m.by === "buttons" || m.by === "code").catch(() => {}) }
  if (!now("predator") && now("prey")) side = "prey"
  prepare().then(() => { if (!run) show() }, () => {})
  show(); preview()
  try { if (sessionStorage.getItem("flock-join")) connect(true) } catch { /* not allowed to remember */ }
  return gym
}
