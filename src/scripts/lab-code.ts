import type { Side } from "../bench/play"
import { awake, slept } from "./awake"
import { zip } from "../bench/save"
import { $, C, el, lines, says } from "./lab-draw"
import { put, take } from "./lab-store"
import { timer, words } from "./lab-time"
import type { Job, News } from "./py-worker"

// The editor: model.py, train.py and the rest of the folder. They run right here, in py-worker.ts, so there is nothing
// to install. What is written is kept in this browser
export type Live = { name: string; version: number; points: [number, number][]; each?: Record<string, [number, number][]>; numbers?: Record<string, [number, number][]>; notes?: [number, string][]; seconds: number; left: number | null }
export type Host = {
  side(): Side
  known(): string[] // everybody on the leaderboard, as "prey/solitary"
  panel(side: Side): string[] // whom the leaderboard uses against this side
  began(side: Side): void
  meets(side: Side, id: string, file?: Uint8Array<ArrayBuffer>): void // their code loaded an opponent
  shows(side: Side, how: Live, file?: Uint8Array<ArrayBuffer>): void // from live.show() in their code
  looks(side: Side): void // a script that trains nobody, such as world.py
  films(about: string, file: Uint8Array<ArrayBuffer>): void
  over(side: Side, file?: Uint8Array<ArrayBuffer>): boolean // is there a model now?
}
export type Editor = { show(): void; rule(): boolean; running(): Side | undefined; trains(): boolean; numbers(all: Record<string, [number, number][]>): void; open(side: Side, files: Record<string, string>, seconds: number, at: string): Promise<void>; written(side: Side): boolean; template(side: Side): Promise<Record<string, string>>; world(numbers: Record<string, number>): Promise<void>; folder(side: Side, model: ArrayBuffer): void }
const FILES = ["model.py", "train.py", "method.md", "card.json"] as const, DRAFT = "flock-code", HOW = "flock-code-how", FROM = "https://raw.githubusercontent.com/jlamprou/flock-benchmark/main/"
type Desk = Side | `${Side}-heuristic` // the same names as the folders with the templates
type File = string // one of these four, or a file of their own
// Something to begin with. What each one is stands in the first line of its file
const RECIPES = ["leaderboard", "harder", "hardest", "arms-race", "worlds", "fading"], PLACES = ["physics", "wind", "trees", "night", "round", "ring", "tired"]
const NAMES: Record<string, string> = { leaderboard: "The leaderboard's opponents", harder: "Easy first, then harder", hardest: "More against the hardest", "arms-race": "Arms race", worlds: "Changing worlds", fading: "Help that fades", physics: "The official physics", wind: "Wind", trees: "Trees", night: "Day and night", round: "A sky without edges", ring: "A sky that shrinks", tired: "Birds that get tired" }
const RECIPE = /^def recipe\([^]*?(?=^[^\s])/m
type Draft = { name: string; files: Partial<Record<File, string>> } // only what is different from the template
type Pane = { box: HTMLElement; area: HTMLTextAreaElement; fresh: (text: string) => void; type: (text: string, from?: number, to?: number) => void; mark: (line: number) => void; top: (what: string) => void }
type Snap = [text: string, from: number, to: number] // and what was selected

// ---- Colours. Enough for these four kinds of files, in one pass
const WORDS = "and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield"
const PYTHON = new RegExp([`(?<text>[rbfuRBFU]{0,2}(?:"""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|"(?:\\\\.|[^"\\\\\\n])*"?|'(?:\\\\.|[^'\\\\\\n])*'?))`, "(?<note>#.*)", "(?<=\\b(?:def|class)\\s+)(?<name>\\w+)", `(?<word>\\b(?:${WORDS})\\b)`, "(?<fixed>\\b(?:True|False|None|self)\\b|(?<![\\w.])\\d[\\w.]*)", "(?<call>\\b[A-Za-z_]\\w*)(?=\\()"].join("|"), "g")
const JSON_ = /(?<name>"(?:\\.|[^"\\\n])*"(?=\s*:))|(?<text>"(?:\\.|[^"\\\n])*"?)|(?<fixed>\b(?:true|false|null)\b|-?\b\d[\d.e+-]*)/g, MARK = /(?<name>^#.*)|(?<note><!--[^]*?(?:-->|$))|(?<text>`[^`\n]*`?)/gm
function colour(file: File, text: string) {
  const out: (string | Node)[] = []
  let at = 0
  for (const m of text.matchAll(file.endsWith(".py") ? PYTHON : file.endsWith(".json") ? JSON_ : MARK)) {
    const kind = Object.entries(m.groups!).find(([, v]) => v !== undefined)!
    if (m.index! > at) out.push(text.slice(at, m.index))
    out.push(el("span", kind[1]!, `c-${kind[0]}`))
    at = m.index! + kind[1]!.length
  }
  out.push(text.slice(at) + "\n") // the last line needs its room too
  return out
}

export function startCode(host: Host): Editor {
  const drafts: Record<Desk, Draft> = { predator: { name: "my-falcon", files: {} }, prey: { name: "my-birds", files: {} }, "predator-heuristic": { name: "my-falcon-rule", files: {} }, "prey-heuristic": { name: "my-birds-rule", files: {} } }
  const DESKS = Object.keys(drafts) as Desk[], base = Object.fromEntries(DESKS.map((d) => [d, {}])) as Record<Desk, Partial<Record<File, string>>>, sent: Partial<Record<Side, { desk: Desk; files: Record<File, string> }>> = {}
  const strip = $("c-files"), desk = $("c-desk"), name = $<HTMLInputElement>("c-name"), runs = [...document.querySelectorAll<HTMLButtonElement>(".c-run")], out = $("c-out"), panes = new Map<string, Pane>()
  const time = timer($("c-time"), "For how long?", 180, () => how()), ons = [...document.querySelectorAll<HTMLInputElement>("[name=c-on]")], kinds = [...document.querySelectorAll<HTMLInputElement>("[name=c-kind]")]
  const rule = () => kinds.some((r) => r.checked && r.value === "heuristic"), at = (): Desk => (rule() ? `${host.side()}-heuristic` : host.side())
  const kept = (s: Desk) => [...FILES, ...Object.keys(drafts[s].files).filter((f) => !(FILES as readonly string[]).includes(f)).sort()], own = (f: File) => !(FILES as readonly string[]).includes(f)
  let script = "train.py", file: File = "train.py", worker: Worker | undefined, who: Side | undefined
  const told: Record<Side, [string, boolean]> = { prey: ["Ready", false], predator: ["Ready", false] }, their = { prey: "birds", predator: "falcon" }
  const text = (s: Desk, f: File) => drafts[s].files[f] ?? base[s][f] ?? "", tell = (t: string, bad = false, s = who ?? host.side()) => { told[s] = [t, bad]; status() }
  const status = () => { const s = host.side(), [t, bad] = who && who !== s ? [`Your ${their[who]} ${who === "prey" ? "are" : "is"} training now. Your ${their[s]} can start after that`, false] : told[s]; says("c-say", t); $("c-say").classList.toggle("bad", bad) }

  for (const s of ["prey", "predator"] as Side[]) take<(typeof sent)[Side]>(`sent-${s}`).then((was) => { if (was?.files) sent[s] ??= was })

  // ---- Kept in this browser
  try { const old = JSON.parse(localStorage.getItem(DRAFT) ?? "{}"); for (const s of DESKS) if (old[s]?.files) drafts[s] = { ...drafts[s], ...old[s] } } catch { /* from an older version of this page */ }
  let later = 0
  const store = () => { clearTimeout(later); later = window.setTimeout(() => { try { localStorage.setItem(DRAFT, JSON.stringify(drafts)) } catch { /* no room, or not allowed */ } }, 400) }

  // ---- Where it runs. The graphics card needs a browser that lets Python wait for it
  const pick = (all: HTMLInputElement[], v: string) => all.forEach((r) => (r.checked = r.value === v)), picked = (all: HTMLInputElement[]) => all.find((r) => r.checked)!.value
  const how = () => { try { localStorage.setItem(HOW, JSON.stringify([String(time.get()), picked(ons), picked(kinds)])) } catch { /* not allowed to remember */ } }
  const card = ("gpu" in navigator && "Suspending" in WebAssembly ? navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).then((a) => !!a && !a.info.isFallbackAdapter, () => false) : Promise.resolve(false)).then((able) => {
    let was: string[] = []
    try { was = JSON.parse(localStorage.getItem(HOW) ?? "[]") } catch { /* from an older version of this page */ }
    const long = Number(was[0]); if (long >= 10) time.set(long)
    if (was[2] === "heuristic") { pick(kinds, was[2]); show() }
    const gpu = ons.find((r) => r.value === "gpu")!
    gpu.disabled = !able
    gpu.closest("label")!.title = able ? "Your graphics card. torch.cuda.is_available() says yes" : "Python found no graphics card it can use in this browser. Chrome and Edge usually have one"
    pick(ons, able && was[1] !== "cpu" ? "gpu" : "cpu")
  })
  ;[...ons, ...kinds].forEach((r) => r.addEventListener("change", how))
  kinds.forEach((r) => r.addEventListener("change", () => { file = r.value === "heuristic" ? "model.py" : "train.py"; show() }))

  // ---- One editor for every file, so that each keeps its own history of changes
  function pane(s: Desk, f: File) {
    const id = `${s}/${f}`, had = panes.get(id)
    if (had) return had
    const box = el("div", "", "pane"), rows = el("div", "", "rows"), pre = el("pre"), area = document.createElement("textarea"), glow = el("i", "", "glow")
    Object.assign(area, { spellcheck: false, autocomplete: "off", wrap: "off", value: text(s, f) }); area.setAttribute("autocapitalize", "off"); area.setAttribute("aria-label", `${f}. Press Escape, then Tab, to leave the editor`)
    pre.setAttribute("aria-hidden", "true"); rows.setAttribute("aria-hidden", "true"); glow.hidden = true
    let n = 0, free = false
    const paint = () => { pre.replaceChildren(...colour(f, area.value)); const now = area.value.split("\n").length; if (now !== n) { n = now; rows.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n") } }
    // Its own history. The one of the browser loses a line when several are replaced at once
    let past: Snap[] = [], ahead: Snap[] = [], now: Snap = [area.value, 0, 0], last = "", at = 0
    const high = () => parseFloat(getComputedStyle(pre).lineHeight), selected = () => [area.selectionStart, area.selectionEnd] as const
    const after = () => { now = [area.value, ...selected()]; glow.hidden = true; if (area.value === base[s][f]) delete drafts[s].files[f]; else drafts[s].files[f] = area.value; paint(); dots(); store() }
    const changed = (how = "") => { if (!how || how !== last || performance.now() - at > 700) past = [...past.slice(-199), now]; ahead = []; last = how; at = performance.now(); after() } // letters typed in one go are one step
    const follow = () => { const h = high(), y = (area.value.slice(0, area.selectionEnd).split("\n").length - 1) * h; if (y < box.scrollTop) box.scrollTop = y; else if (y + 3 * h > box.scrollTop + box.clientHeight) box.scrollTop = y + 3 * h - box.clientHeight }
    const step = (from: Snap[], to: Snap[]) => { const s = from.pop(); if (!s) return; to.push([now[0], ...selected()]); area.value = s[0]; area.setSelectionRange(s[1], s[2]); last = ""; after(); follow() }
    const type = (t: string, from = area.selectionStart, to = area.selectionEnd) => { area.setRangeText(t, from, to, "end"); changed(); follow() }
    area.addEventListener("beforeinput", (e) => { if (/^history/.test(e.inputType)) { e.preventDefault(); if (e.inputType === "historyUndo") step(past, ahead); else step(ahead, past) } else now = [now[0], ...selected()] })
    area.addEventListener("input", (e) => changed((e as InputEvent).inputType))
    area.addEventListener("focus", () => (free = false))
    area.addEventListener("keydown", (e) => {
      const { selectionStart: a, selectionEnd: b, value: v } = area, from = v.lastIndexOf("\n", a - 1) + 1, before = v.slice(from, a), cmd = e.ctrlKey || e.metaKey
      if (e.key === "Escape") { free = true; return }
      if (cmd && e.key === "Enter") { e.preventDefault(); go(); return }
      if (cmd && e.key.toLowerCase() === "s") { e.preventDefault(); tell("Kept in this browser, as you type"); return }
      if (cmd && !e.altKey && /^[zy]$/i.test(e.key)) { e.preventDefault(); if (e.key.toLowerCase() === "y" || e.shiftKey) step(ahead, past); else step(past, ahead); return }
      now = [now[0], a, b]
      const lines = (change: (l: string) => string) => { e.preventDefault(); const to = v.indexOf("\n", b > a && v[b - 1] === "\n" ? b - 1 : b), end = to < 0 ? v.length : to, was = v.slice(from, end), now = was.split("\n").map(change).join("\n"); if (now === was) return; type(now, from, end); if (was.includes("\n")) area.setSelectionRange(from, from + now.length); else area.setSelectionRange(Math.max(from, a + now.length - was.length), Math.max(from, b + now.length - was.length)) }
      if (cmd && e.key === "/" && f.endsWith(".py")) { const all = v.slice(from, b).split("\n").every((l) => /^\s*(#|$)/.test(l)); lines((l) => (all ? l.replace(/^(\s*)# ?/, "$1") : l.trim() ? l.replace(/^(\s*)/, "$1# ") : l)) }
      else if (e.key === "Tab" && !free && !cmd) { if (e.shiftKey) lines((l) => l.replace(/^ {1,4}/, "")); else if (v.slice(a, b).includes("\n")) lines((l) => (l ? `    ${l}` : l)); else { e.preventDefault(); type(" ".repeat(4 - (before.length % 4))) } }
      else if (e.key === "Enter" && !cmd && !e.shiftKey && !e.isComposing) { e.preventDefault(); type(`\n${/^\s*/.exec(before)![0]}${f.endsWith(".py") && /:\s*(#.*)?$/.test(before) ? "    " : ""}`); box.scrollLeft = 0 }
      else if (e.key === "Backspace" && a === b && before.length && !before.trim()) { e.preventDefault(); type("", a - ((before.length - 1) % 4) - 1, a) }
    })
    const mark = (line: number) => { glow.hidden = false; glow.style.setProperty("--row", String(line - 1)); glow.scrollIntoView({ block: "nearest" }); box.scrollTop = Math.max(0, line * high() - box.clientHeight / 2) }
    const fresh = (t: string) => { area.value = t; past = []; ahead = []; now = [t, 0, 0]; paint() }
    box.append(rows, pre, glow, area); box.hidden = true; desk.append(box); paint()
    // Begins with the first line that has this text
    const top = (what: string) => { const k = Math.max(0, area.value.indexOf(what)); area.setSelectionRange(k, k); box.scrollTop = (area.value.slice(0, k).split("\n").length - 1) * high() }
    const made = { box, area, fresh, type, mark, top }
    panes.set(id, made)
    return made
  }
  const dots = () => { const s = at(); strip.querySelectorAll<HTMLElement>("[data-file]").forEach((t) => t.classList.toggle("changed", drafts[s].files[t.dataset.file!] !== undefined)) }
  let drawn = ""
  function tabs() {
    const s = at(), all = kept(s), is = JSON.stringify([s, all])
    if (is !== drawn) { drawn = is; strip.replaceChildren(...all.map((f) => { const t = el("button", f) as HTMLButtonElement; t.type = "button"; t.dataset.file = f; t.setAttribute("role", "tab"); return t })) }
    strip.querySelectorAll<HTMLElement>("[data-file]").forEach((t) => { const on = t.dataset.file === file; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1 })
  }
  // Writes a whole file, in a way that Ctrl+Z takes back
  async function fill(s: Desk, f: File, t: string) {
    const had = drafts[s].files[f] !== undefined || !own(f)
    drafts[s].files[f] ??= base[s][f] ?? t
    const p = pane(s, f)
    if (had && p.area.value !== t) p.type(t, 0, p.area.value.length)
    p.area.setSelectionRange(0, 0); p.box.scrollTop = 0; store()
  }
  async function show() {
    const s = at()
    if (base[s]["model.py"] === undefined) {
      const got = await Promise.all(FILES.map(async (f) => { const r = await fetch(`/bench/template/${s}/${f}`); if (!r.ok) throw new Error("no"); return (await r.text()).replace(/\r\n/g, "\n") })).catch(() => undefined)
      if (!got) { tell("The template could not be loaded. Is there a connection?", true); return }
      FILES.forEach((f, k) => (base[s][f] = got[k]))
      for (const f of FILES) { const p = panes.get(`${s}/${f}`); if (p && drafts[s].files[f] === undefined) p.fresh(got[FILES.indexOf(f)]) }
    }
    if (s !== at()) return
    if (!kept(s).includes(file)) file = rule() ? "model.py" : "train.py"
    const now = pane(s, file)
    panes.forEach((p) => (p.box.hidden = p !== now))
    tabs()
    says("c-reset", own(file) ? "Delete this file" : "Back to the template"); sure = false
    if (document.activeElement !== name) name.value = drafts[s].name
    dots(); buttons(); status()
  }
  strip.addEventListener("click", (e) => { const f = (e.target as HTMLElement).closest<HTMLElement>("[data-file]")?.dataset.file; if (f) { file = f; show() } })
  strip.addEventListener("keydown", (e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key], all = [...strip.querySelectorAll<HTMLElement>("[data-file]")]; if (by) { const n = all[(all.findIndex((t) => t.dataset.file === file) + by + all.length) % all.length]; n.focus(); n.click() } })
  // ---- More to put into the folder: something to begin with, or a file of their own
  const more = $<HTMLButtonElement>("c-more"), menu = $("c-menu"), texts = new Map<string, string>(), about = (t: string) => (/"""([^]*?)"""/.exec(t)?.[1] ?? "").trim().split("\n\n")[0].replace(/\s+/g, " ")
  const get = async (kind: "recipes" | "worlds", id: string) => { const at = `${kind}/${id}`; if (!texts.has(at)) { const r = await fetch(`/bench/template/${at}.py`); if (!r.ok) throw new Error("no"); texts.set(at, (await r.text()).replace(/\r\n/g, "\n")) } return texts.get(at)! }
  const open = (on: boolean) => { if (on === !menu.hidden) return; menu.hidden = !on; more.setAttribute("aria-expanded", String(on)); if (on) offer() }
  async function offer() {
    const group = (name: string, note: string, kind: "recipes" | "worlds", ids: string[]) => {
      const g = el("div"), p = el("p", name); g.setAttribute("role", "group"); g.setAttribute("aria-label", name); p.append(el("span", note)); g.append(p)
      for (const id of ids) { const b = el("button", "", "offer") as HTMLButtonElement, what = el("small", "\u00a0"); b.type = "button"; b.append(el("b", NAMES[id]), what); b.addEventListener("click", () => begin(kind, id)); g.append(b); get(kind, id).then((t) => says(what, about(t)), () => says(what, "It could not be loaded")) }
      return g
    }
    const mine = el("form", "", "mine") as HTMLFormElement, label = el("label", "", "field"), input = document.createElement("input"), make = el("button", "Add it", "b") as HTMLButtonElement
    input.placeholder = "helpers.py"; input.maxLength = 40; input.spellcheck = false; input.autocomplete = "off"; label.append(el("span", "A file of your own"), input); mine.append(label, make)
    mine.addEventListener("submit", (e) => {
      e.preventDefault()
      const raw = input.value.trim().replace(/[^\w.-]+/g, "_"), f = /\.(py|md|json|txt|toml|ya?ml)$/i.test(raw) ? raw : raw ? `${raw}.py` : "", s = at()
      if (!/^\w[\w.-]*$/.test(f)) { input.focus(); return }
      if (!kept(s).includes(f)) { if (kept(s).length >= 19) { tell("A folder can have 20 files at most", true); return } drafts[s].files[f] = f.endsWith(".py") ? `"""What is in here."""\n` : ""; store() }
      file = f; open(false); show().then(() => pane(s, f).area.focus())
    })
    menu.replaceChildren(...(rule() ? [] : [group("Recipes", "what train.py practises, and when", "recipes", RECIPES)]), group("Worlds", "world.py: its physics, and what is in it", "worlds", PLACES), mine)
  }
  async function begin(kind: "recipes" | "worlds", id: string) {
    const s = at()
    let t: string
    try { t = await get(kind, id) } catch { tell("It could not be loaded. Is there a connection?", true); return }
    open(false)
    if (kind === "worlds") { await fill(s, "world.py", t); file = "world.py"; await show(); tell(`${NAMES[id]}. Press Run to see it. train.py practises in it from now on`); return }
    const was = text(s, "train.py")
    if (!RECIPE.test(was)) { tell("There is no recipe() in your train.py. Go back to the template to get it", true); return }
    file = "train.py"; await show()
    const p = pane(s, file), at_ = RECIPE.exec(was)!
    p.type(`${t.trimEnd()}\n\n\n`, at_.index, at_.index + at_[0].length)
    p.mark(was.slice(0, at_.index).split("\n").length + 6); p.box.querySelector<HTMLElement>(".glow")!.hidden = true
    tell(`${NAMES[id]}: recipe() in train.py is new. Ctrl+Z brings yours back`)
  }
  more.addEventListener("click", () => open(menu.hidden))
  addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target as Node) && !more.contains(e.target as Node)) open(false) })
  for (const e of [more, menu]) e.addEventListener("keydown", (k) => { if (k.key === "Escape" && !menu.hidden) { k.preventDefault(); open(false); more.focus() } })
  name.addEventListener("change", () => { const d = drafts[at()], v = name.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30); if (v) { d.name = v; store() } name.value = d.name })
  let sure = false
  $("c-reset").addEventListener("click", () => {
    const s = at(), p = pane(s, file)
    if (own(file)) {
      if (!sure) { sure = true; says("c-reset", "Really delete it?"); setTimeout(() => { if (sure) { sure = false; if (own(file)) says("c-reset", "Delete this file") } }, 4000); return }
      const gone = file; delete drafts[s].files[gone]; p.box.remove(); panes.delete(`${s}/${gone}`); store(); file = rule() ? "model.py" : "train.py"; show(); tell(`${gone} is deleted${gone === "world.py" ? ". The practice is in the official world again" : ""}`)
      return
    }
    if (p.area.value === base[s][file]) { tell(`${file} is the template's already`); return } p.type(base[s][file]!, 0, p.area.value.length); p.area.focus(); p.area.setSelectionRange(0, 0); p.box.scrollTop = 0; tell(`${file} is the template's again. Ctrl+Z brings yours back`)
  })

  // ---- What the code writes, and the numbers it logs, each with a small chart of its own
  const views = [...document.querySelectorAll<HTMLButtonElement>(".side-tabs button")], nums = $("c-nums"), charts = new Map<string, { box: HTMLElement; now: HTMLElement; at: [number, number][] }>()
  const view = (v: string) => { views.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.side === v))); out.hidden = v !== "out"; nums.hidden = v !== "nums"; if (!nums.hidden) for (const c of charts.values()) plot(c) }
  views.forEach((b, k) => { b.addEventListener("click", () => view(b.dataset.side!)); b.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { const n = views[1 - k]; n.focus(); n.click() } }) })
  const short = (v: number) => (v === 0 ? "0" : Math.abs(v) >= 1e4 || Math.abs(v) < 0.001 ? v.toExponential(1) : String(+v.toPrecision(3)))
  function plot(c: { box: HTMLElement; now: HTMLElement; at: [number, number][] }) {
    says(c.now, short(c.at.at(-1)![1]))
    if (nums.hidden) return
    lines(c.box.querySelector("canvas")!, () => { const v = c.at.map((p) => p[1]), low = Math.min(...v), high = Math.max(...v), room = (high - low) * 0.08 || Math.abs(high) * 0.1 || 1; return { left: 50, lines: [{ name: "It", colour: C.blue, at: c.at }], x: [c.at[0][0], Math.max(c.at[0][0] + 1, c.at.at(-1)![0])], y: [low - room, high + room], xs: words, ys: short } })
  }
  function numbers(all: Record<string, [number, number][]> = {}) {
    for (const [n, at] of Object.entries(all).slice(0, 24)) {
      if (!at.length) continue
      let c = charts.get(n)
      if (!c) { const box = el("figure"), top = el("figcaption"), now = el("b"); top.append(el("span", n.replaceAll("_", " ")), now); box.append(top, el("canvas")); if (!charts.size) nums.replaceChildren(); nums.append(box); charts.set(n, (c = { box, now, at })) }
      c.at = at; plot(c)
    }
    says(views[1], charts.size ? `Numbers ${charts.size}` : "Numbers")
  }
  const empty = nums.firstElementChild!, clean = () => { charts.clear(); nums.replaceChildren(empty); numbers() }

  // ---- Running it
  const buttons = () => { runs.forEach((b, k) => { says(b, worker ? "Stop" : k ? "Run" : "Run your code"); b.classList.toggle("main", !worker) }); [...ons, ...kinds].forEach((r) => (r.closest("fieldset")!.disabled = !!worker)); time.lock(!!worker) }
  const stay = (e: BeforeUnloadEvent) => e.preventDefault()
  let recent: string[] = []
  function write(line: string, kind = "") {
    recent = recent.concat(line).slice(-80)
    const low = out.scrollHeight - out.scrollTop - out.clientHeight < 40
    out.append(el("span", `${line}\n`, kind))
    while (out.childNodes.length > 1500) out.firstChild!.remove()
    if (low) out.scrollTop = out.scrollHeight
  }
  async function wrong(why: string) {
    // The last line of theirs that is mentioned is where it went wrong
    const hit = [...recent.join("\n").matchAll(/File "[^"\n]*?([^\\/"\n]+\.py)", line (\d+)/g)].reverse().find((m) => kept(at()).includes(m[1]))
    if (hit && who === host.side()) { file = hit[1] as File; await show(); pane(at(), file).mark(+hit[2]) }
    tell(`${hit ? `${hit[1]}, line ${hit[2]}: ` : ""}${why}`.slice(0, 260), true)
  }
  function end(file?: Uint8Array<ArrayBuffer>) {
    const s = who!
    worker?.terminate(); worker = undefined; who = undefined
    removeEventListener("beforeunload", stay); awake("code", false)
    buttons()
    return host.over(s, file)
  }
  async function go() {
    if (worker) { const s = who!; write("Stopped", "c-note"); tell(end() ? "Stopped. What it learned until then is kept" : "Stopped", false, s); return }
    await Promise.all([show(), card])
    const s = host.side(), desk = at(), d = drafts[desk], long = time.get(), minutes = long === Infinity ? "inf" : String(+(long / 60).toFixed(2)), gpu = picked(ons) === "gpu", files = Object.fromEntries(kept(desk).map((f) => [f, text(desk, f)])) as Record<File, string>, begun = performance.now()
    if (!files["train.py"] || worker) return
    // Another script can be run too, when it says so itself: world.py shows the world
    script = file.endsWith(".py") && file !== "model.py" && /__name__\s*==\s*["']__main__/.test(files[file] ?? "") ? file : "train.py"
    const trains = script === "train.py"
    panes.forEach((p) => (p.box.querySelector<HTMLElement>(".glow")!.hidden = true))
    out.replaceChildren(); recent = []; clean()
    write(`$ python models/${s}/${d.name}/${script}${trains ? ` --minutes ${minutes}` : ""}`, "c-note")
    who = s
    if (trains) { sent[s] = { desk, files }; put(`sent-${s}`, sent[s]) }
    let odd = ""
    const mine = (worker = new Worker(new URL("./py-worker.ts", import.meta.url), { type: "module" }))
    addEventListener("beforeunload", stay); awake("code", true)
    buttons(); if (trains) host.began(s); else host.looks(s)
    mine.onerror = (e) => { if (mine !== worker) return; const why = e.message || "Python could not be started"; write(why, "c-bad"); wrong(why); end() }
    mine.onmessage = async ({ data: n }: MessageEvent<News>) => {
      if (mine !== worker) return
      if (n.step) tell(n.step === "Training" ? `Running on your ${gpu ? "graphics card" : "processor"}` : `${n.step}. The first time this takes a few seconds`)
      if (n.say !== undefined) write(n.say, n.bad ? "c-bad" : "")
      if (n.met && n.met.side !== s) host.meets(s, n.met.id, n.met.file as Uint8Array<ArrayBuffer> | undefined)
      // It learns on, whatever this page thinks of its model
      if (n.film) host.films(n.film, n.file as Uint8Array<ArrayBuffer>)
      if (n.info) numbers((JSON.parse(n.info) as Live).numbers)
      if (n.show) try { host.shows(n.show, JSON.parse(n.info!), n.file as Uint8Array<ArrayBuffer> | undefined) } catch (e) { const why = `The lab cannot show this model: ${(e as Error).message}`; if (why !== odd) write((odd = why), "c-bad") }
      if (n.over === undefined) return
      if (n.error) await wrong(/fetch|import|network/i.test(n.error) && !recent[1] ? "Python could not be loaded. Is there a connection?" : n.error)
      else tell(`Done in ${words(Math.max(1, (performance.now() - begun) / 1000))}${n.file || !trains ? "" : ". It wrote no model.onnx"}`)
      try { end(trains ? (n.file as Uint8Array<ArrayBuffer> | undefined) : undefined) } catch (e) { host.over(s); tell(`This model.onnx cannot be used: ${(e as Error).message}`, true, s) }
    }
    const job: Job = { side: s, name: d.name, files, script, args: trains ? ["--minutes", minutes] : [], gpu, known: host.known(), panel: { prey: host.panel("prey"), predator: host.panel("predator") }, from: FROM }
    mine.postMessage(job)
  }
  runs.forEach((b) => b.addEventListener("click", go))
  slept(() => { if (worker) write("Your browser paused this tab in the background. It goes on now", "c-note") })
  show(); buttons()
  return {
    show, rule, running: () => who, trains: () => script === "train.py", numbers,
    written: (s) => ["train.py", "model.py"].some((f) => drafts[s].files[f] !== undefined),
    async template(s) { return Object.fromEntries(await Promise.all(["train.py", "model.py"].map(async (f) => { const r = await fetch(`/bench/template/${s}/${f}`); if (!r.ok) throw new Error("The template could not be loaded. Is there a connection?"); return [f, (await r.text()).replace(/\r\n/g, "\n")] }))) },
    // The numbers of a world. Whatever they wrote themselves stays
    async world(numbers) {
      const s = at(), t = drafts[s].files["world.py"], line = `    numbers = dict(${Object.entries(numbers).map(([k, v]) => `${k}=${v}`).join(", ")})`, old = /^    numbers = dict\([^)]*\)/m
      const from = t && old.test(t) ? t : await get("worlds", "physics")
      await fill(s, "world.py", from.replace(old, () => line)); file = "world.py"; await show(); tell("Your world, as code. Press Run to see it. train.py practises in it from now on")
    },
    // What was put together with the buttons, as files
    async open(s, files, seconds, at) { pick(kinds, "learned"); time.set(seconds); how(); file = "train.py"; await show(); for (const [f, t] of Object.entries(files)) await fill(s, f, t); await show(); pane(s, file).top(at); tell("This is what you put together, as code. Change anything, then press Run") },
    // Everything the leaderboard asks for: the model, and the code that made it
    folder(s, model) {
      const { desk, files } = sent[s] ?? { desk: s as Desk, files: Object.fromEntries(kept(s).map((f) => [f, text(s, f)])) }, id = drafts[desk].name, a = el("a") as HTMLAnchorElement, code = { ...files, "method.md": text(desk, "method.md"), "card.json": text(desk, "card.json") }
      a.href = URL.createObjectURL(zip([[`${id}/model.onnx`, new Uint8Array(model)], ...Object.entries(code).map(([f, t]) => [`${id}/${f}`, t!] as [string, string])]))
      a.download = `${id}.zip`; a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    },
  }
}
