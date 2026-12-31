import type { Side } from "../bench/play"
import { $, C, el, lines, says } from "./lab-draw"
import { RECIPE } from "./lab-program"
import { words } from "./lab-time"

// The editor: model.py, train.py and the rest of the folder. What the buttons say is where every file begins, and what is
// changed by hand is kept in this browser. lab-train.ts runs it
export type Host = {
  side(): Side
  buttons(side: Side): Record<string, string> // train.py, model.py and maybe world.py, as the buttons have them now
  go(): void
  edited(): void // the first change by hand, or the last one is gone
}
const FILES = ["model.py", "train.py", "method.md", "card.json"] as const, DRAFT = "flock-code"
type Desk = Side | `${Side}-heuristic` // the same names as the folders with the templates
type File = string // one of these four, or a file of their own
// Something to begin with. What each one is stands in the first line of its file
const RECIPES = ["leaderboard", "harder", "hardest", "arms-race", "worlds", "fading"], PLACES = ["physics", "wind", "trees", "night", "round", "ring", "tired"]
export const NAMES: Record<string, string> = { leaderboard: "The leaderboard's opponents", harder: "Easy first, then harder", hardest: "More against the hardest", "arms-race": "Arms race", worlds: "Changing worlds", fading: "Help that fades", physics: "The official physics", wind: "Wind", trees: "Trees", night: "Day and night", round: "A sky without edges", ring: "A sky that shrinks", tired: "Birds that get tired" }
type Draft = { name: string; files: Partial<Record<File, string>> } // only what is different from the buttons, or from the template
type Pane = { box: HTMLElement; area: HTMLTextAreaElement; fresh: (text: string) => void; type: (text: string, from?: number, to?: number) => void; mark: (line: number) => void; top: (what: string) => void }
type Snap = [text: string, from: number, to: number] // and what was selected

// ---- The template, and what there is to add to it
const texts = new Map<string, Promise<string>>()
export function template(at: string) {
  const had = texts.get(at)
  if (had) return had
  const got = fetch(`/bench/template/${at}`).then(async (r) => { if (!r.ok) throw new Error("no"); return (await r.text()).replace(/\r\n/g, "\n") })
  texts.set(at, got); got.catch(() => texts.delete(at))
  return got
}
export const about = (t: string) => (/"""([^]*?)"""/.exec(t)?.[1] ?? "").trim().split("\n\n")[0].replace(/\s+/g, " ")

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

export function startCode(host: Host) {
  const drafts: Record<Desk, Draft> = { predator: { name: "my-falcon", files: {} }, prey: { name: "my-birds", files: {} }, "predator-heuristic": { name: "my-falcon-rule", files: {} }, "prey-heuristic": { name: "my-birds-rule", files: {} } }
  const DESKS = Object.keys(drafts) as Desk[], base = Object.fromEntries(DESKS.map((d) => [d, {}])) as Record<Desk, Partial<Record<File, string>>>
  const strip = $("c-files"), desk = $("c-desk"), name = $<HTMLInputElement>("c-name"), out = $("c-out"), panes = new Map<string, Pane>()
  const kinds = [...document.querySelectorAll<HTMLInputElement>("[name=c-kind]")]
  const rule = () => kinds.some((r) => r.checked && r.value === "heuristic"), at = (): Desk => (rule() ? `${host.side()}-heuristic` : host.side())
  const kept = (s: Desk) => [...FILES, ...[...new Set([...Object.keys(drafts[s].files), ...Object.keys(base[s])])].filter((f) => !(FILES as readonly string[]).includes(f)).sort()], own = (s: Desk, f: File) => base[s][f] === undefined
  let file: File = "train.py", running: Side | undefined
  const told: Record<Side, [string, boolean]> = { prey: ["Ready", false], predator: ["Ready", false] }, their = { prey: "birds", predator: "falcon" }
  const text = (s: Desk, f: File) => drafts[s].files[f] ?? base[s][f] ?? "", tell = (t: string, bad = false, s = running ?? host.side()) => { told[s] = [t, bad]; status() }
  const status = () => { const s = host.side(), [t, bad] = running && running !== s ? [`Your ${their[running]} ${running === "prey" ? "are" : "is"} training now. Your ${their[s]} can start after that`, false] : told[s]; says("c-say", t); $("c-say").classList.toggle("bad", bad) }

  // ---- Kept in this browser
  try { const old = JSON.parse(localStorage.getItem(DRAFT) ?? "{}"); for (const s of DESKS) if (old[s]?.files) drafts[s] = { ...drafts[s], ...old[s] } } catch { /* from an older version of this page */ }
  let later = 0
  const store = () => { clearTimeout(later); later = window.setTimeout(() => { try { localStorage.setItem(DRAFT, JSON.stringify(drafts)) } catch { /* no room, or not allowed */ } }, 400) }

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
    const after = () => { const had = drafts[s].files[f] !== undefined; now = [area.value, ...selected()]; glow.hidden = true; if (area.value === base[s][f]) delete drafts[s].files[f]; else drafts[s].files[f] = area.value; paint(); dots(); store(); if (had !== (drafts[s].files[f] !== undefined)) host.edited() }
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
      if (cmd && e.key === "Enter") { e.preventDefault(); host.go(); return }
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
  const dots = () => { const s = at(); back(); strip.querySelectorAll<HTMLElement>("[data-file]").forEach((t) => t.classList.toggle("changed", drafts[s].files[t.dataset.file!] !== undefined)) }
  let drawn = ""
  function tabs() {
    const s = at(), all = kept(s), is = JSON.stringify([s, all])
    if (is !== drawn) { drawn = is; strip.replaceChildren(...all.map((f) => { const t = el("button", f) as HTMLButtonElement; t.type = "button"; t.dataset.file = f; t.setAttribute("role", "tab"); return t })) }
    strip.querySelectorAll<HTMLElement>("[data-file]").forEach((t) => { const on = t.dataset.file === file; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1 })
  }
  // Writes a whole file, in a way that Ctrl+Z takes back
  async function fill(s: Desk, f: File, t: string) {
    const had = drafts[s].files[f] !== undefined || !own(s, f)
    drafts[s].files[f] ??= base[s][f] ?? t
    const p = pane(s, f)
    if (had && p.area.value !== t) p.type(t, 0, p.area.value.length)
    p.area.setSelectionRange(0, 0); p.box.scrollTop = 0; store()
  }
  // Where the files begin. The buttons may have changed: whatever nobody touched by hand follows them
  async function begins(s: Desk) {
    const got: Partial<Record<File, string>> = Object.fromEntries(await Promise.all(FILES.map(async (f) => [f, await template(`${s}/${f}`)])))
    if (s === "prey" || s === "predator") Object.assign(got, host.buttons(s))
    const was = base[s]
    base[s] = got
    for (const f of new Set([...Object.keys(was), ...Object.keys(got)])) {
      if (drafts[s].files[f] !== undefined) { if (drafts[s].files[f] === got[f]) delete drafts[s].files[f]; continue }
      const p = panes.get(`${s}/${f}`)
      if (p && got[f] === undefined) { p.box.remove(); panes.delete(`${s}/${f}`) } else if (p && p.area.value !== got[f]) p.fresh(got[f]!)
    }
  }
  async function show() {
    const s = at()
    try { await begins(s) } catch { if (base[s]["model.py"] === undefined) { tell("The template could not be loaded. Is there a connection?", true); return } }
    if (s !== at()) return
    if (!kept(s).includes(file)) file = rule() ? "model.py" : "train.py"
    const now = pane(s, file)
    panes.forEach((p) => (p.box.hidden = p !== now))
    tabs()
    back(); sure = false
    if (document.activeElement !== name) name.value = drafts[s].name
    dots(); status()
  }
  const back = () => { const s = at(); says("c-reset", own(s, file) ? "Delete this file" : base[s][file] !== undefined && host.buttons(host.side())[file] !== undefined && !rule() ? "Back to the buttons" : "Back to the template"); $<HTMLButtonElement>("c-reset").disabled = !own(s, file) && drafts[s].files[file] === undefined }
  strip.addEventListener("click", (e) => { const f = (e.target as HTMLElement).closest<HTMLElement>("[data-file]")?.dataset.file; if (f) { file = f; show() } })
  strip.addEventListener("keydown", (e) => { const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key], all = [...strip.querySelectorAll<HTMLElement>("[data-file]")]; if (by) { const n = all[(all.findIndex((t) => t.dataset.file === file) + by + all.length) % all.length]; n.focus(); n.click() } })
  // ---- More to put into the folder: something to begin with, or a file of their own
  const more = $<HTMLButtonElement>("c-more"), menu = $("c-menu"), get = (kind: "recipes" | "worlds", id: string) => template(`${kind}/${id}.py`)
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
    if (own(s, file)) {
      if (!sure) { sure = true; says("c-reset", "Really delete it?"); setTimeout(() => { if (sure) { sure = false; back() } }, 4000); return }
      const gone = file; delete drafts[s].files[gone]; p.box.remove(); panes.delete(`${s}/${gone}`); store(); file = rule() ? "model.py" : "train.py"; show(); tell(`${gone} is deleted${gone === "world.py" ? ". The practice is in the official world again" : ""}`)
      return
    }
    const whose = $("c-reset").textContent!.includes("buttons") ? "what the buttons say" : "the template's"
    p.type(base[s][file]!, 0, p.area.value.length); p.area.focus(); p.area.setSelectionRange(0, 0); p.box.scrollTop = 0; tell(`${file} is ${whose} again. Ctrl+Z brings yours back`)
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

  // ---- While it runs
  let recent: string[] = []
  function write(line: string, kind = "") {
    recent = recent.concat(line).slice(-80)
    const low = out.scrollHeight - out.scrollTop - out.clientHeight < 40
    out.append(el("span", `${line}\n`, kind))
    while (out.childNodes.length > 1500) out.firstChild!.remove()
    if (low) out.scrollTop = out.scrollHeight
  }
  // The last line of theirs that is mentioned is where it went wrong
  async function wrong(why: string, s: Side) {
    const hit = [...recent.join("\n").matchAll(/File "[^"\n]*?([^\\/"\n]+\.py)", line (\d+)/g)].reverse().find((m) => kept(at()).includes(m[1]))
    if (hit && s === host.side()) { file = hit[1]; await show(); pane(at(), file).mark(+hit[2]) }
    tell(`${hit ? `${hit[1]}, line ${hit[2]}: ` : ""}${why}`.slice(0, 260), true, s)
  }
  try { if (localStorage.getItem("flock-code-kind") === "heuristic") kinds.forEach((r) => (r.checked = r.value === "heuristic")) } catch { /* not allowed to remember */ }
  kinds.forEach((r) => r.addEventListener("change", () => { try { localStorage.setItem("flock-code-kind", r.value) } catch { /* not allowed to remember */ } }))
  return {
    show, rule, numbers, tell, write, wrong,
    quiet: () => !recent[1], // nothing was written yet
    // It begins or ends
    runs(s: Side | undefined, line = "") {
      running = s; kinds.forEach((r) => (r.closest("fieldset")!.disabled = !!s)); status()
      if (!s) return
      panes.forEach((p) => (p.box.querySelector<HTMLElement>(".glow")!.hidden = true))
      out.replaceChildren(); recent = []; clean(); write(line, "c-note")
    },
    // What would run now. open: the script that is open, when it says itself that it can be run: world.py shows the world
    async ask(open: boolean) {
      await show()
      const desk = at(), files = Object.fromEntries(kept(desk).map((f) => [f, text(desk, f)])) as Record<File, string>
      if (!files["train.py"]) return undefined
      const script = open && file.endsWith(".py") && file !== "model.py" && /__name__\s*==\s*["']__main__/.test(files[file] ?? "") ? file : "train.py"
      return { desk, name: drafts[desk].name, files, hand: Object.keys(drafts[desk].files), script, trains: script === "train.py" }
    },
    resumes: (s: Side) => /--resume/.test(text(s, "train.py")), // can it go on from a last.pt?
    // What was changed by hand, for the note next to the buttons
    changed: (s: Side) => ["train.py", "model.py"].filter((f) => { const d = drafts[s].files[f]; return d !== undefined && d !== base[s][f] }),
    world: (s: Side) => drafts[s].files["world.py"],
    // What the leaderboard asks for, if they wrote it themselves
    papers: (s: Side) => Object.fromEntries(["method.md", "card.json"].flatMap((f) => (drafts[s].files[f] === undefined ? [] : [[f, drafts[s].files[f]!]]))),
    // The numbers of a world. Whatever they wrote themselves stays
    async numbered(numbers: Record<string, number>) {
      await show()
      const s = at(), t = drafts[s].files["world.py"], line = `    numbers = dict(${Object.entries(numbers).map(([k, v]) => `${k}=${v}`).join(", ")})`, old = /^    numbers = dict\([^)]*\)/m
      const from = t && old.test(t) ? t : await get("worlds", "physics")
      await fill(s, "world.py", from.replace(old, () => line)); file = "world.py"; await show(); tell("Your world, as code. Press Run to see it. train.py practises in it from now on")
    },
    // The code of a model from the shelf
    async open(s: Side, rule: boolean, files: Record<string, string>, name: string) {
      const desk: Desk = rule ? `${s}-heuristic` : s
      kinds.forEach((r) => (r.checked = r.value === (rule ? "heuristic" : "learned"))); file = rule ? "model.py" : "train.py"; await show()
      // It did not learn in the world that they are writing. That one is kept, by another name
      const world = drafts[desk].files["world.py"]
      let moved = ""
      if (world !== undefined && world !== files["world.py"]) {
        let n = 1
        do moved = `my-world${n > 1 ? `-${n}` : ""}.py`; while (drafts[desk].files[moved] !== undefined && drafts[desk].files[moved] !== world && ++n)
        drafts[desk].files[moved] = world; delete drafts[desk].files["world.py"]
        panes.get(`${desk}/world.py`)?.box.remove(); panes.delete(`${desk}/world.py`); store()
      }
      for (const [f, t] of Object.entries(files)) if (text(desk, f) !== t) await fill(desk, f, t)
      await show(); tell(`This is the code of ${name}. Ctrl+Z brings yours back${moved ? `. Your world.py is now called ${moved}` : ""}`)
    },
  }
}
