import type { Side } from "../bench/play"
import { $, S, el, says } from "./lab-draw"
import { MANY, flat } from "./lab-pick"

// Whom a model practises against: one, or several that share the games. Without a choice it is the leaderboard's own
// opponents, so it follows the leaders. The other side can also be yours, and learn at the same time
export type Known = { id: string; name: string; by?: string; score?: string; group: string }
export type Foe = { id: string; share: number } // the shares of all of them are 1 together
export type Host = {
  side(): Side
  busy(): "" | "training" | "scoring"
  fixed(): boolean // the mix cannot change any more while it trains
  list(side: Side): Known[] // everybody on that side, without yours
  panel(side: Side): string[] // whom the leaderboard uses against this side
  mine(side: Side): { name: string; older: number; code?: boolean } | undefined // your own model on that side. code: one that cannot go on learning in an arms race
  drawn(side: Side): string[] // whoever has a line in the chart keeps its colour
  changed(): void // somebody came or left
  mixed(): void // only the shares are different
}
export type Foes = ReturnType<typeof startFoes>
export const OWN = "_own", OLD = "_old", OTHER = { prey: "predator", predator: "prey" } as const
const MOST = 8, LEAST = 0.05, KEY = "flock-foes"
type Kept = { lists: Partial<Record<`${"one" | "both"}-${Side}`, Foe[]>>; both: boolean; how: How }
// As set, more against the hardest, or one after the other
export type How = "set" | "adaptive" | "easy"
const SAYS: Record<How, string> = { set: "Everybody gets the share you set above.", adaptive: "More games against whoever is hardest for it.", easy: "It begins with the easiest. The others join one by one." }

export function startFoes(host: Host) {
  let kept: Kept = { lists: {}, both: false, how: "set" }, live: Partial<Record<Side, Record<string, number>>> = {}
  try { const k = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (k?.lists) kept = { lists: k.lists, both: !!k.both, how: k.how in SAYS ? k.how : k.hard ? "adaptive" : "set" } } catch { /* from an older version of this page */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* then it lasts until the page is closed */ } }
  const box = $("t-foes"), same = $<HTMLButtonElement>("t-foes-same"), more = $<HTMLButtonElement>("t-foes-add"), all = $("t-foes-all"), mix = $("t-mix"), races = [...document.querySelectorAll<HTMLInputElement>("[name=t-both]")], shares_ = [...document.querySelectorAll<HTMLInputElement>("[name=t-hard]")]
  const key = (s: Side) => `${kept.both ? "both" : "one"}-${s}` as const

  const usual = (s: Side): Foe[] => { const p = host.panel(s), part = (kept.both ? 0.5 : 1) / p.length; return [...p.map((id) => ({ id, share: part })), ...(kept.both ? [{ id: OWN, share: 0.35 }, { id: OLD, share: 0.15 }] : [])] }
  function of(s: Side): Foe[] {
    const known = host.list(OTHER[s]), mine = host.mine(OTHER[s]), there = (f: Foe) => f.share > 0 && (f.id === OWN ? kept.both || !!mine : f.id === OLD ? kept.both || !!mine?.older : known.some((k) => k.id === f.id))
    let got = (kept.lists[key(s)] ?? usual(s)).filter(there)
    if (!got.length) got = usual(s)
    const sum = got.reduce((a, f) => a + f.share, 0)
    return got.map((f) => ({ id: f.id, share: f.share / sum }))
  }
  const own = (o: Side) => { const m = host.mine(o); return m && !(m.code && kept.both) ? m.name : o === "prey" ? "My birds" : "My falcon" } // an arms race begins with new ones
  const name = (s: Side, id: string) => (id === OWN ? own(OTHER[s]) : id === OLD ? `${own(OTHER[s])}, earlier` : host.list(OTHER[s]).find((k) => k.id === id)?.name ?? id)
  const about = (s: Side, id: string) => (id === OWN ? (kept.both ? "Yours, while it learns" : "Yours, as good as it is now") : id === OLD ? "How yours flew before" : host.list(OTHER[s]).find((k) => k.id === id)?.by ?? "")

  // A colour belongs to an opponent for as long as it is chosen or has a line in the chart
  const slots: Record<Side, (string | undefined)[]> = { prey: [], predator: [] }
  function slot(s: Side, id: string) {
    const mine = slots[s]
    let k = mine.indexOf(id)
    if (k >= 0) return k
    const used = new Set([...of(s).map((f) => f.id), ...host.drawn(s)]), chosen = new Set(of(s).map((f) => f.id)), free = (keep: Set<string>) => { for (let i = 0; i < S.length; i++) if (mine[i] === undefined || !keep.has(mine[i]!)) return i; return -1 }
    k = free(used); if (k < 0) k = free(chosen); if (k < 0) k = 0
    mine[k] = id
    return k
  }

  // ---- One bar in as many pieces as there are opponents. The cuts between them can be dragged
  type Row = { piece: HTMLElement; out: HTMLElement; cut?: HTMLElement }
  let rows: Row[] = []
  const percent = (shares: number[]) => { const p = shares.map((v) => Math.floor(v * 100 + 1e-6)), left = 100 - p.reduce((a, v) => a + v, 0); shares.map((v, k) => [v * 100 - p[k], k]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, k]) => p[k]++); return p }
  function numbers() {
    const s = host.side(), now = of(s), is = live[s], got = now.map((f) => (is ? is[f.id] ?? 0 : f.share)), shown = percent(got)
    let at = 0
    rows.forEach((r, k) => {
      if (!now[k]) return
      r.piece.style.flexGrow = String(got[k]); says(r.out, `${shown[k]}%`); at += got[k]
      if (r.cut) { r.cut.style.left = `${at * 100}%`; r.cut.setAttribute("aria-valuenow", String(Math.round(at * 100))); r.cut.setAttribute("aria-valuetext", `${name(s, now[k].id)} ${shown[k]}%, ${name(s, now[k + 1].id)} ${shown[k + 1]}%`) }
    })
  }
  const put = (list: Foe[]) => { kept.lists[key(host.side())] = list.map((f) => ({ id: f.id, share: +f.share.toFixed(5) })); live = {} }
  const until = (all: Foe[], k: number) => all.slice(0, k).reduce((a, f) => a + f.share, 0)
  // A cut trades between its two neighbours. When one of them is as small as it can be, the next one gives way.
  // It counts from how they were when the cut was taken: whoever gave way comes back when the cut does
  function move(from: Foe[], k: number, x: number) {
    const n = from.length, cuts = from.map((_, i) => until(from, i)), to = Math.min(1 - (n - k) * LEAST, Math.max(k * LEAST, x))
    for (let i = 1; i < n; i++) cuts[i] = i === k ? to : i < k ? Math.min(cuts[i], to - (k - i) * LEAST) : Math.max(cuts[i], to + (i - k) * LEAST)
    cuts[n] = 1
    put(from.map((f, i) => ({ id: f.id, share: cuts[i + 1] - cuts[i] })))
    numbers(); head(); host.mixed()
  }
  // The bar itself can be pulled anywhere, and moves the cut that is next to the pointer by as much as the pointer moves.
  // Nothing on the page is built anew until it is let go
  let pull: { side: Side; k: number; from: Foe[]; at: number; x: number; wide: number; cut: HTMLElement; id: number; last?: number } | undefined, later = false
  mix.addEventListener("pointerdown", (e) => {
    const r = mix.getBoundingClientRect(), side = host.side(), from = of(side), x = (e.clientX - r.left) / r.width
    if (e.button || pull || !rows.some((o) => o.cut)) return
    let k = 1
    for (let i = 2; i < from.length; i++) if (Math.abs(until(from, i) - x) < Math.abs(until(from, k) - x)) k = i
    e.preventDefault()
    pull = { side, k, from, at: until(from, k), x: e.clientX, wide: r.width, cut: rows[k - 1].cut!, id: e.pointerId }
    pull.cut.classList.add("held", "by-hand"); pull.cut.focus({ preventScroll: true }); mix.classList.add("pulled"); mix.setPointerCapture(e.pointerId)
  })
  mix.addEventListener("pointermove", (e) => { if (pull?.id === e.pointerId && e.clientX !== pull.x + (pull.last ?? 0)) { pull.last = e.clientX - pull.x; move(pull.from, pull.k, pull.at + pull.last / pull.wide) } })
  function drop() {
    if (!pull) return
    pull.cut.classList.remove("held"); mix.classList.remove("pulled"); pull = undefined; save()
    if (later) show()
  }
  mix.addEventListener("lostpointercapture", drop)
  function cutter(k: number) {
    const b = el("div", "", "cut")
    b.tabIndex = 0; b.setAttribute("role", "slider"); b.setAttribute("aria-valuemin", "0"); b.setAttribute("aria-valuemax", "100"); b.setAttribute("aria-label", "Where one share ends and the next begins")
    b.addEventListener("blur", () => b.classList.remove("by-hand"))
    b.addEventListener("keydown", (e) => { b.classList.remove("by-hand"); const by = { ArrowLeft: -0.01, ArrowDown: -0.01, ArrowRight: 0.01, ArrowUp: 0.01, PageDown: -0.1, PageUp: 0.1 }[e.key]; if (by && !pull) { e.preventDefault(); const now = of(host.side()); move(now, k, until(now, k) + by); save() } })
    return b
  }
  function choose(id: string, on: boolean) {
    const now = of(host.side())
    if (on && now.length < MOST) { const share = 1 / (now.length + 1); put([...now.map((f) => ({ id: f.id, share: f.share * (1 - share) })), { id, share }]) }
    else if (!on && now.length > 1) { const left = now.filter((f) => f.id !== id), sum = left.reduce((a, f) => a + f.share, 0); put(left.map((f) => ({ id: f.id, share: f.share / sum }))) }
    save(); show(); host.changed()
  }
  function head() {
    const custom = !!kept.lists[key(host.side())], busy = host.busy()
    says(same, custom ? (kept.both ? "Back to the usual mix" : "Back to the leaderboard's") : kept.both ? "The usual mix" : "Same as the leaderboard")
    same.disabled = !custom || !!busy
  }
  function show() {
    if (pull) { if (pull.side === host.side()) { later = true; return } drop() }
    later = false
    const s = host.side(), now = of(s), busy = host.busy(), pieces: HTMLElement[] = [], items: HTMLElement[] = [], held = document.activeElement?.classList.contains("cut") ? rows.findIndex((r) => r.cut === document.activeElement) : -1
    rows = now.map((f, k) => {
      const n = name(s, f.id), colour = `var(--s${slot(s, f.id) + 1})`, piece = el("i"), li = el("li"), title = el("b", n), out = el("output"), off = el("button") as HTMLButtonElement, cut = k < now.length - 1 && busy !== "scoring" && !(busy && (kept.how !== "set" || host.fixed())) ? cutter(k + 1) : undefined
      for (const e of [piece, li]) e.style.setProperty("--c", colour)
      piece.title = title.title = [n, about(s, f.id)].filter(Boolean).join(": ")
      off.type = "button"; off.className = "off-one"; off.setAttribute("aria-label", `Leave out ${n}`); off.title = `Leave out ${n}`
      off.disabled = now.length < 2 || !!busy || (f.id === OWN && kept.both)
      off.addEventListener("click", () => { choose(f.id, false); more.focus() })
      li.append(el("i", "", "wing"), title, out, off)
      pieces.push(piece); items.push(li)
      return { piece, out, cut }
    })
    mix.replaceChildren(...pieces, ...rows.flatMap((r) => r.cut ?? [])); box.replaceChildren(...items)
    if (held >= 0) rows[held]?.cut?.focus({ preventScroll: true })
    races.forEach((r) => { r.checked = (r.value === "on") === kept.both; r.disabled = !!busy }); shares_.forEach((r) => { r.checked = r.value === kept.how; r.disabled = !!busy }); says("t-hard-say", SAYS[kept.how]); more.disabled = !!busy
    numbers(); head()
    if (busy) open(false); else if (!all.hidden) fill()
  }

  // ---- Everybody there is, to choose from
  const find = document.createElement("input"), rest = el("div")
  Object.assign(find, { type: "text", className: "choice-find", placeholder: "Search", autocomplete: "off", spellcheck: false }); find.setAttribute("aria-label", "Search the opponents")
  find.addEventListener("input", () => fill())
  function fill() {
    const s = host.side(), now = of(s), mine = host.mine(OTHER[s]), full = now.length >= MOST, yours: Known[] = []
    if (mine || kept.both) yours.push({ id: OWN, name: own(OTHER[s]), by: about(s, OWN), group: "Yours" })
    if (mine?.older || kept.both) yours.push({ id: OLD, name: name(s, OLD), by: about(s, OLD), group: "Yours" })
    const at = document.activeElement instanceof HTMLInputElement && document.activeElement !== find && all.contains(document.activeElement) ? document.activeElement.value : undefined, groups = new Map<string, HTMLElement>()
    const every = [...yours, ...host.list(OTHER[s])], want = flat(find.value).split(/\s+/).filter(Boolean)
    for (const k of every.filter((k) => want.every((w) => flat(`${k.name} ${k.by ?? ""}`).includes(w)))) {
      let g = groups.get(k.group)
      if (!g) { groups.set(k.group, (g = el("div"))); g.setAttribute("role", "group"); g.setAttribute("aria-label", k.group); const p = el("p", k.group); if (k.score) p.append(el("span", "Caught a minute")); g.append(p) }
      const row = el("label", "", "foe-item"), tick = document.createElement("input"), text = el("span"), on = now.some((f) => f.id === k.id)
      Object.assign(tick, { type: "checkbox", value: k.id, checked: on, disabled: on ? now.length < 2 || (k.id === OWN && kept.both) : full })
      tick.addEventListener("change", () => choose(k.id, tick.checked))
      if (on) row.style.setProperty("--c", `var(--s${slot(s, k.id) + 1})`)
      text.append(el("b", k.name), el("small", k.by ?? "")); row.append(tick, el("i", "", "wing"), text, el("em", k.score ?? ""))
      g.append(row)
    }
    if (!rest.isConnected) all.replaceChildren(rest)
    if (every.length > MANY) { if (!find.isConnected) all.prepend(find) } else find.remove()
    rest.replaceChildren(...groups.values(), ...(groups.size ? [] : [el("p", "Nobody has this name")]), ...(full ? [el("p", `${MOST} at most. Leave one out to add another`)] : []))
    if (at) all.querySelector<HTMLInputElement>(`input[value="${CSS.escape(at)}"]`)?.focus()
  }
  function open(on: boolean) {
    if (on === !all.hidden) return
    if (on) { find.value = ""; fill() }
    all.hidden = !on; more.setAttribute("aria-expanded", String(on))
    if (on) { const r = more.getBoundingClientRect(); all.classList.toggle("up", innerHeight - r.bottom < 300 && r.top > innerHeight - r.bottom) }
  }
  more.addEventListener("click", () => open(all.hidden))
  addEventListener("pointerdown", (e) => { if (!all.hidden && !all.contains(e.target as Node) && !more.contains(e.target as Node)) open(false) })
  for (const e of [more, all]) e.addEventListener("keydown", (k) => { if (k.key === "Escape" && !all.hidden) { k.preventDefault(); open(false); more.focus() } })
  all.addEventListener("focusout", (e) => { const to = e.relatedTarget as Node | null; if (to && !all.contains(to) && to !== more) open(false) })

  same.addEventListener("click", () => { delete kept.lists[key(host.side())]; live = {}; save(); show(); host.changed() })
  races.forEach((r) => r.addEventListener("change", () => { kept.both = r.value === "on"; live = {}; save(); show(); host.changed() }))
  shares_.forEach((r) => r.addEventListener("change", () => { kept.how = r.value as How; live = {}; save(); show() }))
  return {
    show, of, name, slot,
    both: () => kept.both, how: () => kept.how,
    // What each one really gets right now, when the shares follow how it is doing
    now(s?: Side, shares?: Record<string, number>) { if (s) live[s] = shares; else live = {}; if (!s || s === host.side()) numbers() },
  }
}
