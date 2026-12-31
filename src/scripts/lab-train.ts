import { DT, SUBSTEPS, WORLDS } from "../bench/engine"
import { awake } from "./awake"
import type { Pilot, Side } from "../bench/play"
import { onnx, zip } from "../bench/save"
import { fast } from "../bench/simd"
import { BIRDS, GAMES, SAYS, SEES, STEPS, acting, average, flies, fresh, shareOut, sizes, type Plan, type Round } from "../bench/trainer"
import { $, C, S, clamp, dial, el, lines, mean, repaint, says } from "./lab-draw"
import { startCode, type Editor, type Live } from "./lab-code"
import { OLD, OTHER, OWN, startFoes, type Foe, type Known } from "./lab-foes"
import { film, type About, type Film } from "./lab-film"
import { MARK, program } from "./lab-program"
import { put, take } from "./lab-store"
import { read as inSeconds, timer } from "./lab-time"
import type { Flyer } from "./lab-worker"
import type { Rival, Turn } from "./train-worker"

// Train your own, in the browser or with any code on the same computer. Both share one screen, and nothing leaves the device
export type Chosen = { id: string; name: string; pilot: Pilot; flyer: Flyer; mark?: number }
// A piece of a film from somebody's code, and whoever plays in it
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
  known(): string[]
  get(path: string): Promise<ArrayBuffer>
  choose(side: Side, id: string): Promise<Chosen>
  list(side: Side): Known[] // everybody on the leaderboard and the built-in rules
  take(side: Side, name: string, bytes: ArrayBuffer, score: number | undefined, here: boolean): Promise<Chosen>
  read(side: Side, bytes: ArrayBuffer): { pilot: Pilot; weights: number }
  judge(me: Chosen, side: Side, tick: (n: number, of: number) => void): Promise<{ score: number; error: number; each: Each; place: number; of: number }>
  panel(side: Side): { id: string; name: string }[] // whom this side meets there
  standing(box: HTMLElement, side: Side, name: string, score?: number, doing?: string, error?: number): void
  watch(side: Side): void
  compare(side: Side): void
  stop(): void
}
type Each = { name: string; v: number }[]
export type Gym = { open(side: Side, name: string, bytes: ArrayBuffer): Promise<void>; turn(code: boolean): void; look(): void; world(numbers: Record<string, number>): Promise<void> }
type Stage = { seconds: number; against: { id?: string; name: string; share: number }[]; plan: Plan; workers: number; hard?: boolean; together?: string }
type Past = { at: number; w: Float32Array } // how it was then: only the part that flies
type Curves = Record<string, [number, number][]> // against each opponent
type Mind = { lines: Curves; past: Past[];  name: string; plan: Plan; w: Float32Array; curve: [number, number][]; flown: number; seconds: number; hits: number; stages: Stage[]; score?: number; error?: number; place?: string; each?: Each }
// Made by the visitor's own code: a file they opened, or the newest one of a training that runs right now
type Own = { name: string; bytes: ArrayBuffer; pilot: Pilot; weights: number; curve: [number, number][]; seconds?: number; left?: number; lines?: Curves; notes?: [number, string][]; run?: string; version?: number; live: boolean; here?: boolean; score?: number; error?: number; place?: string; each?: Each } // here: the editor on this page made it
type Met = { id: string; name: string; pilot?: Pilot; file?: ArrayBuffer }
type Told = { id: string; sky?: About; numbers?: Curves; models: Partial<Record<Side, Live & { done: boolean }>> }
const PORT = "http://127.0.0.1:8377/" // python/live.py of the benchmark answers here
// The code of exactly this version of the page: a link that never changes
const CODE = `https://github.com/jlamprou/jlamprou.github.io/tree/${import.meta.env.PUBLIC_COMMIT}/src/bench`
const KEY = "flock-trained", FILM = "_film", OLDER = 8, SIDES: Side[] = ["predator", "prey"], STEP = DT * SUBSTEPS
const START: Record<Side, Plan> = {
  predator: { side: "predator", hidden: [128, 64], reward: { catch: 1, near: 0.1, miss: 0, edge: 0, friends: 0 }, ahead: 0.97, pace: 1e-3, wild: 0.002, loose: -1 },
  prey: { side: "prey", hidden: [64, 64], reward: { catch: 1, near: 0.1, miss: 0, edge: 0.02, friends: 0 }, ahead: 0.98, pace: 1e-3, wild: 0, loose: -1 },
}
const copy = (p: Plan): Plan => ({ ...p, hidden: [...p.hidden], reward: { ...p.reward } })
const minutes = (s: number): string => s === Infinity ? "Until you stop it" : s >= 3600 ? `${Math.floor(s / 3600)}:${minutes(s % 3600).padStart(5, "0")}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
const long = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : s < 172800 ? `${(s / 3600).toFixed(s < 36000 ? 1 : 0)} hours` : `${(s / 86400).toFixed(1)} days`)
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").slice(0, 30).replace(/^-|-$/g, "")

export async function startTrain(lab: Lab): Promise<Gym> {
  const plans: Record<Side, Plan> = { prey: copy(START.prey), predator: copy(START.predator) }, minds: Partial<Record<Side, Mind>> = {}
  let side: Side = "predator", length = 180, busy: "" | "training" | "scoring" = "", halt = false, line: { v: number; name: string; under: boolean } | undefined, left = "–"
  let editor: Editor | undefined, code = false, joined = false, met = "", job: Promise<void> = Promise.resolve() // is it their own code? Do we listen to it, and to which run?
  const yours: Partial<Record<Side, Own>> = {}, seen: Record<Side, string> = { prey: "", predator: "" }, met_: Partial<Record<Side, Met[]>> = {}, able = fast(), here = () => (code ? yours[side] : minds[side])
  const word = (s = side) => (s === "prey" ? "birds" : "falcon"), say = (text: string) => says("t-say", text), named = (s: Side) => minds[s]?.name ?? (s === "prey" ? "My birds" : "My falcon")

  // ---- Whom it practises against. Several share the games, and the other side can be yours, or learn at the same time
  type Learner = { side: Side; mind: Mind; had?: Mind; from: number; foes: Foe[]; shares: number[]; stage: Stage; rate: number[]; flown: number[]; who: number[]; told: boolean; older?: number }
  let run: Learner[] = [] // two of them in an arms race
  const foes = startFoes({
    side: () => side, busy: () => busy, list: (s) => lab.list(s), panel: (s) => lab.panel(s).map((p) => p.id),
    mine: (s) => { const m = minds[s], o = yours[s]; return m ? { name: m.name, older: m.past.length } : o ? { name: o.name, older: 0, code: true } : undefined },
    drawn: (s) => Object.keys((code ? yours[s] : minds[s])?.lines ?? {}),
    // The match that is on goes on, unless whoever it was against has left
    changed() { const was = seen[side]; run.forEach((l) => (l.told = false)); if (!busy) show(); strip(); if (seen[side] !== was) watch() },
    mixed() { run.forEach((l) => (l.told = false)) },
  })
  // Whom it can be watched against: its opponents, or in their own code whoever that loads
  function crowd(): Met[] {
    if (!code) return foes.of(side).map((f) => ({ id: f.id, name: foes.name(side, f.id) }))
    const got = Object.keys(yours[side]?.lines ?? {}).map((id): Met => met_[side]?.find((m) => m.id === id) ?? { id, name: called(id) })
    for (const m of met_[side] ?? []) if (!got.includes(m)) got.push(m)
    return [...(reel ? [{ id: FILM, name: "The practice" }] : []), ...(got.length ? got : lab.panel(side))]
  }
  const called = (id: string, s = side) => lab.list(OTHER[s]).find((k) => k.id === id)?.name ?? (id.startsWith("rival") ? `R${id.slice(1)}` : id.split(/[\\/]/).pop()!.replace(/\.onnx$/, ""))
  const flown = (m: Met) => m.id === FILM || !!m.pilot || (m.id.startsWith("rival") ? !!yours[OTHER[side]] : lab.list(OTHER[side]).some((k) => k.id === m.id)) // can this page fly it too?
  // Their colours are those of the lines in the chart
  const box = $("t-strip"), last = (id: string) => { const all = here()?.lines?.[id]; return all?.length ? mean(all.slice(-6).map((p) => p[1])) : undefined }
  let now_ = "", reel: Shown | undefined, rates: [string, HTMLElement][] = []
  function strip() {
    const all = crowd()
    if (!all.some((m) => m.id === seen[side])) seen[side] = all.find(flown)?.id ?? ""
    const is = JSON.stringify([side, code, seen[side], all.map((m) => [m.id, m.name, !code || flown(m)])])
    if (is !== now_) {
      now_ = is; rates = []
      box.replaceChildren(...all.map((m) => { const b = el("button") as HTMLButtonElement, n = el("em"); b.type = "button"; b.style.setProperty("--c", m.id === FILM ? "var(--ink)" : `var(--s${foes.slot(side, m.id) + 1})`); b.setAttribute("aria-pressed", String(m.id === seen[side])); b.title = m.id === FILM ? "What your code plays right now, in its own world" : `Watch it against ${m.name}`; if (code && !flown(m)) { b.disabled = true; b.title = "Only your code knows how this one flies. Watch the practice instead" } b.append(el("i", "", "wing"), el("b", m.name), n); b.addEventListener("click", () => { seen[side] = m.id; strip(); watch() }); if (m.id === FILM) n.remove(); else rates.push([m.id, n]); return b }))
    }
    for (const [id, n] of rates) { const v = last(id); says(n, v === undefined ? "–" : v.toFixed(0)) }
  }
  // Who that is, ready to fly here. An opponent that is learning gets its newest numbers in every round
  let rival: { side: Side; set(w: Float32Array): void; who: Chosen } | undefined
  const known_ = new Map<string, Promise<Chosen>>(), choose = (s: Side, id: string) => { const key = `${s}/${id}`; if (!known_.has(key)) known_.set(key, lab.choose(s, id).catch((e) => { known_.delete(key); throw e })); return known_.get(key)! }
  // One that is learning here: the file for the workers is only made when they ask
  const alive = (name: string, plan: Plan, pilot: Pilot, w: () => Float32Array): Chosen => ({ id: "", name, pilot, get flyer() { return { file: onnx(plan, w()).buffer as ArrayBuffer } } }), theirs = (o: Own): Chosen => ({ id: "", name: o.name, pilot: o.pilot, flyer: { file: o.bytes } })
  async function enemy(): Promise<Chosen | undefined> {
    const o = OTHER[side], id = seen[side], m = minds[o], known = code ? met_[side]?.find((x) => x.id === id) : undefined
    rival = undefined
    if (known?.pilot) return { id: "", name: known.name, pilot: known.pilot, flyer: { file: known.file } }
    if ((id === OWN || id === OLD) && m) { const p = flies(m.plan), all = older(m); let w = id === OWN ? acting(m.plan, m.w) : all[(Math.random() * all.length) | 0]; p.set(w); const who = alive(m.name, m.plan, p, () => w); if (id === OWN) rival = { side: o, set(now) { w = now; p.set(now) }, who }; return who }
    if ((id === OWN || (code && id.startsWith("rival"))) && yours[o]) return theirs(yours[o]!)
    return choose(o, lab.list(o).some((k) => k.id === id) ? id : lab.panel(side)[0].id)
  }
  const older = (m: Mind) => (m.past.length ? m.past.map((p) => p.w) : [acting(m.plan, m.w)])
  async function rivals(s: Side, id: string): Promise<Rival[]> {
    const o = OTHER[s], m = minds[o]
    if (id === OWN) return m ? [{ plan: m.plan, w: acting(m.plan, m.w) }] : [{ file: yours[o]!.bytes }]
    if (id === OLD) return older(m!).map((w) => ({ plan: m!.plan, w }))
    return [(await choose(o, id)).flyer]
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
      const d = dial(name, [min, max, step], { get: () => neat(get(plans[side])), set: (v) => set(plans[side], v), usual: () => neat(get(START[side])), text })
      d.input.disabled = !!busy || (all === DEEP && step === 32 && !!minds[side]) // what it is made of cannot change any more
      return d.row
    }))
  }
  // Which skies it practises in. At least one
  const skies = $("t-worlds"), chosenWorlds = () => plans[side].worlds ?? ["Official"]
  skies.replaceChildren(...Object.entries(WORLDS).map(([id, w]) => { const row = el("label"), tick = document.createElement("input"); Object.assign(tick, { type: "checkbox", value: id }); row.title = w.about; row.append(tick, id); tick.addEventListener("change", () => { const all = Object.keys(WORLDS).filter((k) => skies.querySelector<HTMLInputElement>(`[value="${k}"]`)!.checked); if (all.length) plans[side].worlds = all; else tick.checked = true }); return row }))
  $("t-more").addEventListener("click", () => { const on = $("t-more-box").hidden; $("t-more-box").hidden = !on; $("t-more").setAttribute("aria-expanded", String(on)); says("t-more", on ? "Fewer settings" : "More settings") })
  const time = timer($("t-time"), "For how long?", 180, (s) => { length = s; try { localStorage.setItem("flock-long", String(s)) } catch { /* not allowed to remember */ } if (!minds[side]) repaint() }), kinds = [...document.querySelectorAll<HTMLInputElement>("[name=t-side]")]
  try { const s = inSeconds(localStorage.getItem("flock-long") ?? ""), v = Number(localStorage.getItem("flock-long")); if (s && v >= 10) { length = v; time.set(v) } } catch { /* not allowed to remember */ }
  document.querySelectorAll("[name=c-kind]").forEach((r) => r.addEventListener("change", () => show()))
  const turnTo = (s: Side) => { if (s !== side) line = undefined; side = s; show(); preview(); editor?.show() }
  kinds.forEach((r) => r.addEventListener("change", () => turnTo(r.value as Side)))
  // The address says which way it is, so that it can be shared
  const ways = [...document.querySelectorAll<HTMLInputElement>("[name=t-way]")], turn_ = (to: boolean) => {
    if (!busy && to !== code) { code = to; line = undefined; turnTo(side) }
    ways.forEach((r) => (r.checked = (r.value === "code") === code))
    if (!$("view-train").hidden) try { window.history.replaceState(null, "", code ? "#yours" : "#train") } catch { /* it stays as it was */ }
  }
  ways.forEach((r) => r.addEventListener("change", () => turn_(r.value === "code")))

  // ---- Everything on the page that depends on where we are
  const go = $<HTMLButtonElement>("t-go"), again = $<HTMLButtonElement>("t-again"), join = $<HTMLButtonElement>("t-join"), after = ["t-watch", "t-compare", "t-save", "t-score"].map((id) => $<HTMLButtonElement>(id)), title = $<HTMLInputElement>("t-name")
  function show() {
    const m = minds[side], o = yours[side], it = here(), duel = run.length > 1
    kinds.forEach((r) => { r.checked = r.value === side; r.disabled = !!busy && !duel }); ways.forEach((r) => (r.disabled = !!busy))
    for (const id of ["t-easy", "t-send-easy"]) $(id).hidden = code
    $("t-ide").hidden = !code
    for (const id of ["t-code", "t-send-code"]) $(id).hidden = !code
    document.querySelectorAll<HTMLElement>("[data-code]").forEach((e) => e.classList.toggle("off", e.dataset.code !== side))
    document.querySelectorAll<HTMLElement>("[data-prey]").forEach((e) => says(e, e.dataset[side]!))
    if (!code) { sliders($("t-wants"), WANTS[side]); sliders($("t-deep"), DEEP); foes.show(); skies.querySelectorAll("input").forEach((i) => { i.checked = chosenWorlds().includes(i.value); i.disabled = !!busy }) }
    time.lock(!!busy)
    strip()
    says(go, busy === "training" ? "Stop here" : m ? "Keep training" : "Start training")
    go.classList.toggle("main", busy !== "training"); go.disabled = busy === "scoring" || !able
    again.disabled = !m || !!busy; $<HTMLButtonElement>("t-as-code").disabled = !!busy; $("t-as-code").title = busy ? "When the training has stopped" : ""
    after.forEach((b) => (b.disabled = !it || !!busy))
    title.value = named(side)
    says("t-title", side === "prey" ? "Your birds" : "Your falcon")
    says("t-long", !code ? "Practised for" : editor?.rule() ? "Tried for" : "Trained for"); says("t-fact", code ? "Weights" : side === "prey" ? "A bird lasts" : "Dives that hit")
    facts()
    lab.standing($("t-ladder"), side, code ? o?.name ?? "Your model" : named(side), it?.score, busy === "training" ? "–" : it ? "?" : "–", it?.error)
    const names = lab.panel(side), most = Math.max(1, ...(it?.each ?? []).map((x) => x.v))
    $("t-each").replaceChildren(...names.map(({ name }, k) => { const li = el("li"), i = el("i"), v = it?.each?.[k]?.v; i.style.setProperty("--v", String((v ?? 0) / most)); li.append(el("span", `${side === "prey" ? "Hunted by" : "Hunting"} ${name}`), i, el("em", v === undefined ? "–" : v.toFixed(1))); return li }))
    if (busy) return repaint()
    if (code) { say(editor?.running() === side && !editor.trains() ? (reel ? "This is your world" : "Python is starting") : o ? o.place ?? (o.live ? (o.here && editor?.rule() ? "Playing practice matches" : "It is learning") : "Not scored yet") : editor?.running() === side ? "Python is starting" : "This one knows nothing yet. Press Run.")
    $<HTMLButtonElement>("c-folder").disabled = !o?.here || o.live
    join.disabled = !!editor?.running() }
    else if (!able) say("This browser is too old to train a model. A newer Firefox, Chrome, Edge or Safari can.")
    else say(m ? m.place ?? "Not scored yet" : `${side === "prey" ? "They know" : "It knows"} nothing yet. Press Start training.`)
    repaint()
  }
  function facts() {
    const m = minds[side], o = yours[side], all = here()?.curve, now = all?.length ? mean(all.slice(-6).map((p) => p[1])) : undefined
    says("t-rate", now === undefined ? "–" : now.toFixed(0))
    lab.stage.learns(busy === "training" || (!!editor?.running() && editor.trains()) || (joined && SIDES.some((s) => yours[s]?.live)))
    strip()
    if (code) { says("t-left", o?.live && o.left !== undefined ? minutes(o.left) : "–"); says("t-flown", o?.seconds === undefined ? "–" : minutes(o.seconds)); says("t-hits", o ? o.weights.toLocaleString("en") : "–"); return }
    says("t-flown", m ? long(m.flown) : "–")
    says("t-hits", !m || (side === "predator" && !m.hits) ? "–" : side === "prey" ? `${Math.round((BIRDS * 60) / Math.max(1, now!))} s` : `${Math.round(m.hits * 100)}%`)
    says("t-left", busy === "training" ? left : "–")
  }
  // Several games of the same kind next to each other jump up and down: the lines show the last few rounds together
  const round_ = (s: number) => [60, 180, 600, 1800, 3600, 7200, 14400, 28800, 86400].find((v) => v >= s) ?? Math.ceil(s / 86400) * 86400
  const calm = (all: [number, number][]) => all.map(([t], k): [number, number] => { const from = Math.max(0, k - 5); let s = 0; for (let i = from; i <= k; i++) s += all[i][1]; return [t, s / (k - from + 1)] })
  lines("t-curve", () => {
    const o = yours[side], it = here(), all = it?.curve ?? [], notes = code ? o?.notes : undefined, mark = code ? undefined : line, l = run.find((r) => r.side === side), each = Object.entries(it?.lines ?? {}), several = each.length > 1
    const end = code ? Math.max(60, all.at(-1)?.[0] ?? 0, o?.live ? (o.seconds ?? 0) + (o.left ?? 0) : 0) : busy === "training" && l ? (length === Infinity ? round_(l.mind.seconds) : l.from + length) : minds[side]?.seconds || (length === Infinity ? 600 : length)
    const parts = several ? each.map(([id, at]) => ({ name: code ? called(id) : foes.name(side, id), colour: S[foes.slot(side, id)], at: calm(at) })) : [], sum = several ? calm(all) : all
    const most = Math.max(60, mark?.v ?? 0, ...sum.map((p) => p[1]), ...parts.flatMap((p) => p.at.map((q) => q[1]))), high = Math.ceil((most * 1.12) / 40) * 40
    return { lines: several ? [...parts, { name: "Average", colour: C.ink, at: sum, bold: true }] : [{ name: "It", colour: side === "prey" ? C.blue : C.red, at: sum, fill: true }], x: [0, end], y: [0, high], xs: minutes, ys: (v) => String(Math.round(v)), mark: several ? undefined : mark, named: several, notes }
  })

  // ---- Watching it while it learns
  let me = flies(plans[side]), self: Chosen, turn = 0
  async function preview() {
    if (code && reel) seen[side] ||= FILM
    const s = side, mind = code ? undefined : minds[s], plan = mind?.plan ?? plans[s], first = mind ? undefined : fresh(plan)
    me = flies(plan); me.set(mind?.w ?? first!)
    self = alive(named(s), plan, me, () => (first ? undefined : minds[s]?.w) ?? first ?? fresh(plan))
    await watch()
  }
  const mine = () => (code && yours[side] ? theirs(yours[side]!) : self)
  // Another opponent: a new match. Or the practice itself, as their own code plays it
  async function watch() {
    const k = ++turn, on = code && reel && seen[side] === FILM ? reel : undefined
    where(on)
    if (on) { lab.stage.cast(on.who, side, on); return }
    const got = await enemy().catch(() => undefined)
    if (k === turn && got) lab.stage.cast({ [side]: mine(), [OTHER[side]]: got }, side)
  }
  const short = (v: number) => String(+v.toFixed(2)), where = (on?: Shown) => says("t-where", on ? `Your practice: ${on.film.about.birds} birds in a sky of ${short(2 * on.film.about.rules.width)} by ${short(2 * on.film.about.rules.height)}` : "In the official world, as good as it is right now")
  // Who plays in a film: names that the leaderboard knows, or whoever their code is teaching right now
  async function player(s: Side, id: string | undefined): Promise<Chosen> {
    if (!id) return yours[s]?.live ? theirs(yours[s]!) : lab.nobody // no name: the one that learns
    if (id === "rival") return yours[s] ? theirs(yours[s]!) : lab.nobody
    const m = met_[OTHER[s]]?.find((x) => x.id === id && x.pilot)
    if (m) return { id: "", name: m.name, pilot: m.pilot!, flyer: { file: m.file } }
    return lab.list(s).some((k) => k.id === id) ? choose(s, id).catch(() => lab.nobody) : lab.nobody
  }
  let films_ = 0
  async function take_(about: About, bytes: ArrayBuffer) {
    const got = film(about, bytes), mine = films_
    if (!got) return
    const [prey, predator] = await Promise.all([player("prey", got.about.prey), player("predator", got.about.predator)]), on = code && seen[side] === FILM && !!reel, first = !reel
    if (mine !== films_) return
    reel = { film: got, who: { prey, predator } }
    if (on) { lab.stage.next(reel); where(reel); return }
    if (first && code) { if (!yours[side] || !editor!.trains()) seen[side] = FILM; if (busy) strip(); else show(); if (seen[side] === FILM) watch() }
  }
  const unfilm = () => { films_++; reel = undefined; for (const s of SIDES) if (seen[s] === FILM) seen[s] = "" }

  // ---- Training
  async function train() {
    const sides: Side[] = foes.both() ? [side, OTHER[side]] : [side]
    lab.stop(); busy = "training"; awake("train", true); halt = false; line = undefined; left = minutes(length)
    const crew: Worker[] = [], n = clamp((navigator.hardwareConcurrency || 4) - 2, 1, 6), make = () => { const w = new Worker(new URL("./train-worker.ts", import.meta.url), { type: "module" }); crew.push(w); return w }
    run = sides.map((s) => {
      const had = minds[s], plan = copy(plans[s])
      if (had) plan.hidden = [...had.plan.hidden] // what it is made of cannot change any more
      const mind: Mind = had ? { ...had, plan, curve: [...had.curve], lines: Object.fromEntries(Object.entries(had.lines).map(([id, l]) => [id, [...l]])), past: [...had.past], stages: [...had.stages], score: undefined, place: undefined, each: undefined } : { name: (s === side && title.value.trim()) || named(s), plan, w: fresh(plan), curve: [], lines: {}, past: [], flown: 0, seconds: 0, hits: 0, stages: [] }
      minds[s] = mind
      const stage: Stage = { seconds: 0, against: [], plan, workers: n, ...(foes.hard() ? { hard: true } : {}) }
      mind.stages.push(stage)
      return { side: s, mind, had, stage, from: mind.seconds, foes: [], shares: [], rate: [], flown: [], who: [], told: false }
    })
    if (run.length > 1) for (const l of run) l.stage.together = minds[OTHER[l.side]]!.name
    const duel = run.length > 1, back = () => run.forEach((l) => { if (l.had) minds[l.side] = l.had; else delete minds[l.side] })
    show(); preview(); say(duel ? "Both are practising against each other" : side === "prey" ? "They are practising" : "It is practising")
    addEventListener("beforeunload", stay)
    try {
      const team = Array.from({ length: n }, make), ask = (w: Worker, m: unknown) => new Promise<Round>((yes, no) => { w.onmessage = ({ data }) => (data.error ? no(new Error(data.error)) : yes(data)); w.onerror = () => no(new Error("The training stopped unexpectedly. What it learned so far is kept.")); w.postMessage(m) })
      for (const l of run) {
        l.foes = foes.of(l.side); l.rate = l.foes.map(() => 0); l.flown = l.foes.map(() => 0); l.shares = l.foes.map((f) => f.share)
        const all = await Promise.all(l.foes.map((f) => rivals(l.side, f.id))), many = GAMES[l.side]
        l.who = shareOut(l.shares, many * n); l.told = true
        team.forEach((w, k) => w.postMessage({ plan: l.mind.plan, foes: all, who: l.who.slice(k * many, (k + 1) * many) }))
        if (duel) continue
        const judge = make(), simple = l.side === "prey" ? "Boids" : "Ambusher"
        judge.onmessage = ({ data }) => { judge.terminate(); if (data.mark) { line = { v: data.mark, name: `${simple}: ${Math.round(data.mark)}`, under: l.side === "prey" }; repaint() } }
        judge.postMessage({ mark: { side: l.side, id: simple, foes: all.map((a) => a[0]), shares: l.shares } })
      }
      const begun = performance.now(), passed = () => (performance.now() - begun) / 1000, often = () => Math.max(8, length === Infinity ? passed() / 8 : length / 12), done = () => (length === Infinity ? 0.75 * Math.min(1, passed() / 900) : passed() / length)
      let kept = 0, stored = 0
      for (let round = 1; !halt && passed() < length; round++) {
        for (const l of run) {
          const { mind, side: s } = l, many = GAMES[s], news: Turn["news"] = [], o = minds[OTHER[s]], fresh_ = !l.told || (foes.hard() && round % 8 === 0)
          if (fresh_) deal(l, many * n)
          if (duel && o) l.foes.forEach((f, k) => { if (f.id === OWN) news.push([k, [acting(o.plan, o.w)]]); else if (f.id === OLD && l.older !== o.past.at(-1)?.at) { l.older = o.past.at(-1)?.at; news.push([k, older(o)]) } })
          const got = await Promise.all(team.map((w, k) => ask(w, { go: s, w: mind.w, done: done(), who: fresh_ ? l.who.slice(k * many, (k + 1) * many) : undefined, news } satisfies Turn)))
          const sum = (f: (r: Round) => number) => got.reduce((a, r) => a + f(r), 0), dives = sum((r) => r.dives)
          mind.w = average(got.map((r) => r.w))
          if (!mind.w.every(Number.isFinite)) throw new Error("Its numbers became too large. Try a lower learning speed.")
          mind.seconds = l.from + Math.min(passed(), length)
          // The average counts every opponent as much as you chose, whatever share of the games it got this time
          const base = foes.of(s), part = (id: string) => base.find((f) => f.id === id)?.share ?? 0
          let all = 0, whole = 0
          l.foes.forEach((f, k) => {
            const caught = sum((r) => r.each[k][0]), secs = sum((r) => r.each[k][1])
            if (!secs) return
            const v = (caught / secs) * 60
            l.rate[k] += (v - l.rate[k]) * (l.flown[k] ? 0.15 : 1); l.flown[k] += secs; mind.flown += secs
            all += v * part(f.id); whole += part(f.id);
            thin((mind.lines[f.id] ??= [])).push([mind.seconds, v])
          })
          if (whole) thin(mind.curve).push([mind.seconds, all / whole])
          const flown = l.flown.reduce((a, v) => a + v, 0) || 1
          l.stage.seconds = Math.round(mind.seconds - l.from); l.stage.against = l.foes.map((f, k) => ({ id: f.id, name: foes.name(s, f.id), share: +(l.flown[k] / flown).toFixed(2) }))
          if (dives) mind.hits += (sum((r) => r.hits) / dives - mind.hits) * (mind.hits ? 0.2 : 1)
          left = minutes(Math.max(0, length - passed()))
          if (side === s && !code) { me.set(mind.w); lab.stage.renew(s, self) }
          if (rival?.side === s) { rival.set(acting(mind.plan, mind.w)); lab.stage.renew(s, rival.who) }
        }
        // Now and then it is remembered how they are, as opponents for later
        if (passed() - kept > often()) { kept = passed(); run.forEach((l) => remembered(l.mind)) }
        // A long training is kept on the way, so that a closed page does not cost all of it
        if (passed() - stored > 45) { stored = passed(); keep() }
        facts(); repaint()
      }
      for (const l of run) remembered(l.mind)
    } catch (e) {
      crew.forEach((w) => w.terminate()); removeEventListener("beforeunload", stay)
      if (run.some((l) => !l.mind.curve.length || !l.mind.w.every(Number.isFinite))) back()
      busy = ""; awake("train", false); run = []; foes.now(); show(); say((e as Error).message)
      return
    }
    crew.forEach((w) => w.terminate())
    removeEventListener("beforeunload", stay)
    if (run.some((l) => l.mind.curve.length <= (l.had?.curve.length ?? 0))) { back(); busy = ""; awake("train", false); run = []; foes.now(); show(); return }
    const done = run.map((l) => l.side)
    for (const s of done) await score(s)
    run = []; foes.now(); show()
  }
  // Who gets how many games. With the switch on, whoever it is worst against gets up to two and a half times as many
  function deal(l: Learner, games: number) {
    const base = foes.of(l.side), share = l.foes.map((f) => base.find((b) => b.id === f.id)?.share ?? 0)
    l.shares = share
    if (foes.hard() && l.flown.every((v, k) => v || !share[k])) {
      const bad = l.rate.map((v) => (l.side === "prey" ? Math.max(v, 3) : 1 / Math.max(v, 3))), usual = mean(bad), want = share.map((v, k) => v * clamp(bad[k] / usual, 0.4, 2.5)), sum = want.reduce((a, v) => a + v, 0)
      l.shares = want.map((v) => v / sum)
      foes.now(l.side, Object.fromEntries(l.foes.map((f, k) => [f.id, l.shares[k]])))
    }
    l.who = shareOut(l.shares, games); l.told = true
  }
  // Long curves keep half of their points
  const thin = (all: [number, number][]) => { if (all.length >= 800) for (let k = 0, i = 0; i < all.length; k++, i += 2) { all[k] = [all[i + 1][0], (all[i][1] + all[i + 1][1]) / 2]; if (i + 3 >= all.length) { all.length = k + 1; break } } return all }
  function remembered(m: Mind) {
    if (m.past.at(-1)?.at === m.seconds) return
    m.past.push({ at: m.seconds, w: acting(m.plan, m.w) })
    if (m.past.length > OLDER) m.past = m.past.filter((_, k) => k % 2 === 1 || k === m.past.length - 1)
  }
  const stay = (e: BeforeUnloadEvent) => e.preventDefault()
  // The same matches as the check on GitHub
  const score = (s: Side) => (job = scored(s))
  // Hands the one on this screen to the other pages of the lab
  const hand = (s = side) => { const o = yours[s]!, m = minds[s]!; return code ? lab.take(s, o.name, o.bytes, o.score, false) : lab.take(s, m.name, onnx(m.plan, m.w).buffer, m.score, true) }
  async function scored(s: Side) {
    const m = (code ? yours : minds)[s]!, when = code && yours[s]!.live ? ` after ${minutes(m.seconds!)}` : ""
    busy = "scoring"; awake("train", false); m.score = m.each = undefined; show(); say("Playing the matches of the leaderboard…"); if (!code) keep()
    try {
      const own = await hand(s), r = await lab.judge(own, s, (k, of) => { if (side === s) lab.standing($("t-ladder"), s, m.name, undefined, `${Math.round((k / of) * 100)}%`) })
      m.score = r.score; m.error = r.error; m.each = r.each; m.place = `About ${Math.round(r.score)} birds a minute${when}, around place ${r.place} of ${r.of}`
    } catch (e) { m.place = (e as Error).message }
    busy = ""; if (!code) keep(); else if (yours[s]) saves(s, true)
    show()
  }
  go.addEventListener("click", () => { if (busy === "training") { halt = true; go.disabled = true } else if (!busy) train() })
  again.addEventListener("click", () => { delete minds[side]; line = undefined; keep(); show(); preview() })
  title.addEventListener("change", () => { const m = minds[side], name = title.value.trim(); if (m && name) { m.name = name; keep(); lab.take(side, name, onnx(m.plan, m.w).buffer, m.score, true).then(show) } })
  after[0].addEventListener("click", () => hand().then(() => lab.watch(side)))
  after[1].addEventListener("click", () => hand().then(() => lab.compare(side)))
  after[3].addEventListener("click", () => { if (!busy) score(side) })

  // ---- Everything the leaderboard asks for, in one folder
  function method(m: Mind) {
    const p = m.plan, r = p.reward, falcon = p.side === "predator", part = (v: number, text: string) => (v ? [`${v} ${text}`] : [])
    const wants = falcon ? [...part(r.catch, "for every bird it catches"), ...part(r.near, "× exp(−distance / 0.2) for being close to the easiest bird"), ...part(-r.miss, "for a dive that catches nothing")] : [...part(-r.catch, "for being caught"), ...part(-r.near, "× exp(−distance / 0.3) for being near the falcon"), ...part(r.friends, "for having all six neighbours very close, less when they are further away"), ...part(-r.edge, "for touching an edge")]
    return `# ${m.name}\n\n## Method\n\nProximal policy optimization (PPO), trained in the browser with Flock Lab. The network sees the ${SEES[p.side]} numbers of a ${falcon ? "falcon" : "bird"}, has two layers of ${p.hidden.join(" and ")} neurons with tanh, and gives ${SAYS[p.side]} numbers. A second network of the same size guesses how good a moment is, and is only used for training.\n\nThe reward, each twentieth of a second:\n\n${wants.map((t) => `- ${t.replace("-", "−")}`).join("\n")}\n\n## Training\n\n${m.stages.map((s, k) => `${m.stages.length > 1 ? `${k + 1}. ` : ""}${minutes(s.seconds)} minutes against ${s.against.map((a) => `${a.name} (${Math.round(a.share * 100)}% of the games)`).join(", ")}, with ${s.workers} browser workers that each play ${GAMES[p.side]} games at once and average their networks after every ${STEPS} decisions. Learning rate ${s.plan.pace}, discount ${s.plan.ahead.toFixed(4)}, worlds: ${(s.plan.worlds ?? ["Official"]).join(", ")}${s.together ? `. ${s.together} learned at the same time, and both met the newest version of each other` : ""}${s.hard ? ". Whoever it was worst against got more of the games" : ""}${m.stages.length > 1 ? `, reward ${JSON.stringify(s.plan.reward)}` : ""}.`).join("\n")}\n\nAltogether ${long(m.flown)} of flying. The practice sky has ${BIRDS} birds and is a quarter of the size of the official one, so there is as much room for each bird.\n\n## Code\n\nThe Train tab of [Flock Lab](https://jlamprou.github.io/play/lab/#train). Its code is [trainer.ts](${CODE}/trainer.ts). To repeat it, choose the settings that are in \`train.json\`.\n`
  }
  after[2].addEventListener("click", () => {
    const m = minds[side]!, id = slug(m.name) || `my-${word()}`, a = el("a") as HTMLAnchorElement
    const card = { name: m.name, author: $<HTMLInputElement>("t-author").value.trim() || "Your name", github: $<HTMLInputElement>("t-github").value.trim().replace(/^.*\//, "").replace(/^@/, ""), kind: "learned", method: "PPO, two layers", about: "Trained in the browser", code: CODE }
    a.href = URL.createObjectURL(zip([[`${id}/model.onnx`, onnx(m.plan, m.w)], [`${id}/method.md`, method(m)], [`${id}/card.json`, JSON.stringify(card, null, 2) + "\n"], [`${id}/train.json`, JSON.stringify({ trained: "in Flock Lab, https://jlamprou.github.io/play/lab/#train", code: CODE, stages: m.stages }, null, 2) + "\n"]]))
    a.download = `${id}.zip`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  })

  // ---- It is still here after a reload
  function keep() {
    const out: Record<string, unknown> = {}
    for (const s of SIDES) { const m = minds[s]; if (!m) continue; const b = new Uint8Array(m.w.buffer, m.w.byteOffset, m.w.byteLength); let t = ""; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); const short = (l: [number, number][]) => l.map((p) => p.map((v) => +v.toFixed(1))); out[s] = { ...m, w: btoa(t), past: undefined, curve: short(m.curve), lines: Object.fromEntries(Object.entries(m.lines).map(([id, l]) => [id, short(l)])) } }
    for (const s of SIDES) put(s, minds[s]?.past)
    try { if (Object.keys(out).length) localStorage.setItem(KEY, JSON.stringify(out)); else localStorage.removeItem(KEY) } catch { /* no room, or not allowed: then it lasts until the page is closed */ }
  }
  // The last model of their code is kept too: it may have taken hours
  let saved = 0
  function saves(s: Side, now = false) { if (!now && performance.now() - saved < 30000) return; saved = performance.now(); const { pilot: _, live: __, ...o } = yours[s]!; put(`code-${s}`, o) }
  async function remember() {
    for (const s of SIDES) try { const o = await take<Omit<Own, "pilot" | "live">>(`code-${s}`); if (o?.bytes && !yours[s]) yours[s] = { ...o, ...lab.read(s, o.bytes), live: false } } catch { /* from an older version of this page */ }
    try {
      const all = JSON.parse(localStorage.getItem(KEY) ?? "{}")
      for (const s of SIDES) {
        const m = all[s]
        if (!m) continue
        const w = new Float32Array(Uint8Array.from(atob(m.w), (c) => c.charCodeAt(0)).buffer)
        if (w.length !== sizes(m.plan).all || !w.every(Number.isFinite)) continue
        const past = ((await take<Past[]>(s)) ?? []).filter((p) => p.w?.length === sizes(m.plan).acts)
        // Earlier versions of this page kept less: only the names of the opponents, who all got as many games
        const plan: Plan = { ...START[s], ...m.plan, reward: { ...START[s].reward, ...m.plan.reward } }, stages: Stage[] = (m.stages ?? []).map((g: Stage) => ({ ...g, against: g.against.map((a: string | Stage["against"][0]) => (typeof a === "string" ? { name: a, share: 1 / g.against.length } : a)) }))
        minds[s] = { ...m, w, plan, stages, lines: m.lines ?? {}, past }; plans[s] = copy(plan)
        await lab.take(s, m.name, onnx(m.plan, w).buffer, m.score, true)
      }
    } catch { /* from an older version of this page */ }
  }

  // ---- Their own code: python/live.py tells how the training goes, and hands over its newest model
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
  async function listen(mine: number) {
    let ended = false
    try {
      // The first time, the browser may ask the visitor whether this page may reach their computer: leave them time to answer
      const got = await fetch(PORT, { cache: "no-store", signal: AbortSignal.timeout(met ? 4000 : 60000) })
      if (!got.ok) throw new Error("no")
      const told = (await got.json()) as Told, fresh = met !== told.id
      if (mine !== turns) return
      const on = SIDES.filter((s) => told.models?.[s]?.version)
      for (const s of on) {
        const t = told.models[s]!, had = yours[s]?.run === told.id ? yours[s] : undefined
        if (had?.version !== t.version) {
          const bytes = await (await fetch(`${PORT}${s}.onnx`, { cache: "no-store", signal: AbortSignal.timeout(20000) })).arrayBuffer(), { pilot, weights } = lab.read(s, bytes)
          if (mine !== turns) return
          if (had) { Object.assign(had, { bytes, pilot, weights, version: t.version }); if (code && s === side) lab.stage.renew(s, theirs(had)) }
          else yours[s] = { name: String(t.name).slice(0, 30), bytes, pilot, weights, curve: [], run: told.id, version: t.version, live: true }
        }
        const o = yours[s]!
        o.curve = t.points.filter((p) => p.every(Number.isFinite)); o.lines = t.each; o.notes = t.notes; o.seconds = +t.seconds; o.left = t.left === null ? undefined : Math.max(0, +t.left); o.live = !t.done
      }
      const all = told.numbers ?? on.map((s) => told.models[s]!.numbers).find(Boolean)
      if (all) editor!.numbers(all)
      if (told.sky && told.sky.version !== reel?.film.about.version) { const film = await (await fetch(`${PORT}sky`, { cache: "no-store", signal: AbortSignal.timeout(20000) })).arrayBuffer(); if (mine !== turns) return; await take_(told.sky, film) }
      silent = 0
      if (on.length) {
        ended = on.every((s) => !yours[s]!.live)
        const names = on.map((s) => yours[s]!.name).join(" and ")
        if (ended) joined = false
        link(ended ? "done" : "on", ended ? `${names} has finished` : `Connected to ${names}`, ended ? "This is its last model." : NEW)
        if (fresh && !busy) { met = told.id; if (code && !on.includes(side)) turnTo(on[0]) }
      } else link("on", "Connected", told.sky ? "You see its world here." : "Waiting for its first model.")
    } catch (e) {
      if (mine !== turns) return
      const o = SIDES.map((s) => yours[s]).filter((o) => o?.live), m = (e as Error).message
      if (/numbers|support|ONNX|weights|MB/i.test(m)) link("lost", "Its model does not work", `${m}.`)
      else if (o.length) { if (++silent > 3) { o.forEach((x) => (x!.live = false)); joined = false; link("lost", "It stopped answering", "Did your training stop? This is its last model."); ended = true } }
      else if (await refused()) link("lost", "Not allowed", "Your browser does not let this page reach your computer. You can allow it in the settings of this site, next to the address.")
      else link("looking", LOOKS, ++silent < 5 ? ASKING : "Nothing found yet. Is it running? Safari never allows this: open the file instead.")
    }
    if (ended) { joined = false; turns++; remembers(false) }
    if (code) { if (busy) { facts(); repaint() } else show() }
    // The last model counts, also when an earlier one was scored on the way
    if (ended) job.then(() => { const o = yours[side]; if (code && !busy && o && (o.score === undefined || / after /.test(o.place ?? ""))) score(side) })
    if (!ended) setTimeout(() => { if (mine === turns) listen(mine) }, 2000)
  }
  // After a reload it goes on listening
  const remembers = (on: boolean) => { try { if (on) sessionStorage.setItem("flock-join", "1"); else sessionStorage.removeItem("flock-join") } catch { /* not allowed to remember */ } }
  const connect = (on: boolean) => {
    joined = on; silent = 0; turns++; remembers(on)
    if (on) { unfilm(); met = ""; link("looking", LOOKS, ASKING); listen(turns) } else { SIDES.forEach((s) => { const o = yours[s]; if (o && !(editor?.running() === s && editor.trains())) o.live = false }); link("off", "Connect to my training", FIRST) }
    show()
  }
  // The editor. What it runs hands over its newest model in the same way, only without leaving this page
  editor = startCode({
    side: () => side, known: lab.known,
    panel: (s) => lab.panel(s).map((p) => p.id),
    looks() { if (joined) connect(false); unfilm(); if (code) show() },
    films(about, file) { take_(JSON.parse(about), file.buffer) },
    began(s) { if (joined) connect(false); unfilm(); if (yours[OTHER[s]]?.name === "Rival") delete yours[OTHER[s]]; delete yours[s]; delete met_[s]; if (code) { show(); preview() } },
    shows(s, how, file) {
      const had = yours[s]
      if (file) { const { pilot, weights } = lab.read(s, file.buffer); if (had?.here) Object.assign(had, { bytes: file.buffer, pilot, weights }); else yours[s] = { name: how.name, bytes: file.buffer, pilot, weights, curve: [], live: true, here: true } }
      const o = yours[s]
      if (!o) return
      // It has learned something, or whoever we watch it against has
      if (code && file && (s === side || (seen[side].startsWith("rival")))) lab.stage.renew(s, theirs(o))
      o.curve = how.points; o.lines = how.each; o.notes = how.notes; if (file) saves(s)
      o.seconds = how.seconds; o.left = how.left ?? undefined
      if (!code || s !== side) return
      if (file && !had && !busy) show(); else { facts(); repaint() }
    },
    meets(s, id, file) {
      const all = (met_[s] ??= [])
      if (all.some((m) => m.id === id)) return
      all.push({ id, name: called(id, s), pilot: file ? lab.read(OTHER[s], file.buffer).pilot : undefined, file: file?.buffer })
      if (code && s === side) strip()
    },
    over(s, file) {
      if (!editor!.trains()) { if (code && !busy) show(); return true }
      const o = yours[s], r = yours[OTHER[s]]
      if (r?.name === "Rival") r.live = false
      if (file) { const { pilot, weights } = lab.read(s, file.buffer); yours[s] = { curve: [], name: o?.name ?? "Your model", ...o, bytes: file.buffer, pilot, weights, live: false, here: true } } else if (o) o.live = false
      if (yours[s]) saves(s, true)
      if (code && !busy) show()
      job.then(() => { if (code && !busy && side === s && yours[s]) score(s) })
      return !!yours[s]
    },
  })
  $("c-folder").addEventListener("click", () => { const o = yours[side]; if (o) editor!.folder(side, o.bytes) })
  join.addEventListener("click", () => connect(!joined))
  const gym: Gym = {
    turn: turn_, look: preview,
    async world(numbers) {
      if (busy === "training" || editor?.running()) throw new Error("Please stop the training first")
      if (busy) { lab.stop(); await job }
      turn_(true); await editor!.world(numbers)
      setTimeout(() => $("t-ide").scrollIntoView({ block: "start" }), 60)
    },
    async open(s, name, bytes) {
      if (busy === "training" || editor?.running()) throw new Error("Please stop the training first")
      const got = lab.read(s, bytes)
      if (busy) { lab.stop(); await job }
      if (joined) connect(false)
      yours[s] = { name: name.slice(0, 30), bytes, ...got, curve: [], live: false }
      link("off", "Connect to my training", `You opened ${name}.onnx.`)
      code = true; turn_(true); turnTo(s)
      score(s)
    },
  }
  // Written as code, it can become anything
  const asCode = $<HTMLButtonElement>("t-as-code"), about = $("t-as-code-say"), ABOUT = about.textContent!
  const tells = (text: string, bad = false) => { says(about, text); about.classList.toggle("bad", bad) }
  let asked = 0
  asCode.addEventListener("click", async () => {
    if (busy) return
    if (editor!.written(side) && performance.now() - asked > 4000) { asked = performance.now(); says(asCode, "Replace my code?"); setTimeout(() => says(asCode, "Open as code"), 4000); return }
    asked = 0; says(asCode, "Open as code"); tells(ABOUT)
    try {
      const files = program(side, { seconds: length === Infinity ? 600 : length, against: foes.of(side), plan: plans[side], hard: foes.hard() }, lab.panel(side).map((p) => p.id), await editor!.template(side))
      turn_(true); await editor!.open(side, files, length, MARK); $("t-ide").scrollIntoView({ block: "start" })
    } catch (e) { const why = (e as Error).message; tells(/fetch|load|network/i.test(why) ? "The template could not be loaded. Is there a connection?" : `That did not work: ${why}`, true) }
  })
  await remember()
  if (!minds.predator && minds.prey) side = "prey"; show(); preview()
  try { if (sessionStorage.getItem("flock-join")) connect(true) } catch { /* not allowed to remember */ }
  return gym
}
