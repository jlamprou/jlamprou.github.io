import { FIXED, places, type Side } from "../bench/play"
import { $, C, S, chart, clamp, el, says, write } from "./lab-draw"
import { dropdown, flat } from "./lab-pick"

// The leaderboard, for seven models or for thousands: one chart, one table, and one row of filters for both. What somebody
// looks for is in the address, so that it can be shared
export type Entry = { id: string; name: string; author: string; method: string; github?: string; link?: string; code?: string; about?: string; date?: string; hash?: string; rule?: boolean; kind: "learned" | "heuristic"; organiser?: boolean; place?: number; fixed: number; fixedError: number; weights: number; score: number; error: number; worst: string; against: Record<string, number>; worlds: Record<string, number>; habits: Record<string, number>; everyone: Record<string, number> }
export type Board = { version: string; seeds: number; seconds: number; leaders: Record<Side, { learned?: string; heuristic?: string }>; panel: Record<Side, string[]>; prey: Entry[]; predator: Entry[] }
type Host = { board: Board; live: boolean; repo: string; files: string; about(side: Side, id: string): string; watch(side: Side, id: string, foe?: string): void; compare(side: Side, a: string, b: string): void }
type Column = { id: string; name: string; title: string; of(e: Entry): number | undefined; off?(e: Entry): number; foe?: string } // off: how far it could be off
type State = { side: Side; by: string; sort: string; turned: boolean; q: string; kind: string; size: number; rules: boolean; one: boolean; foes: boolean; x: string; open: string }

const PAGE = 50, OTHER = { prey: "predator", predator: "prey" } as const, WORD = { prey: "birds", predator: "falcons" } as const
const START: State = { side: "prey", by: "score", sort: "score", turned: false, q: "", kind: "", size: 0, rules: true, one: false, foes: false, x: "weights", open: "" }
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }), one = (v: number) => v.toFixed(1)
const day = (d: string) => Date.parse(d) / 864e5
// Round numbers for an axis
const round = (from: number, to: number, many: number) => { const raw = (to - from) / many, ten = 10 ** Math.floor(Math.log10(raw)), by = ([1, 2, 5, 10].find((k) => k * ten >= raw * 0.999) ?? 10) * ten, out: number[] = []; for (let k = Math.ceil(from / by - 1e-9); k * by <= to + by * 1e-9; k++) out.push(+(k * by).toFixed(6)); return out }

export function startBoard(host: Host) {
  const { board } = host
  let now: State = { ...START }, many = PAGE, near: Entry | undefined
  const nameOf = (side: Side, id: string) => board[side].find((e) => e.id === id)?.name ?? id
  const list = (all: string[]) => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`)
  const person = (e: Entry) => flat(e.github || e.author)
  const words = new Map(["prey", "predator"].flatMap((s) => board[s as Side].map((e) => [e, flat([e.name, e.id, e.author, e.github, e.method, e.about, e.kind, e.rule ? "built in" : ""].join(" "))] as [Entry, string])))

  // ---- What can be compared. For birds a low number is good, for falcons a high one
  const main = (): Column[] => {
    const s = now.side, fixed = list(FIXED[s].map((id) => nameOf(OTHER[s], id)))
    return [
      { id: "score", name: "Score", title: `On average against ${list(board.panel[s].map((id) => nameOf(OTHER[s], id)))}. When a leader changes, this score moves too.`, of: (e) => e.score, off: (e) => e.error },
      { id: "fixed", name: "Fixed score", title: `Only against ${fixed}, who never change. So this number never does either: use it in a paper.`, of: (e) => e.fixed, off: (e) => e.fixedError },
      { id: "fog", name: "Fog", title: `Against ${fixed}, in a world where birds see half as far.`, of: (e) => e.worlds.Fog },
      { id: "bare", name: "No shelter", title: `Against ${fixed}, in a world where a group gives no protection.`, of: (e) => e.worlds["No shelter"] },
    ]
  }
  // Everybody on the other side that this side was measured against: the opponents first, then the best, then the built-in rules
  const front: Partial<Record<Side, Column[]>> = {}
  const foes = (s = now.side) => (front[s] ??= (() => {
    const met = new Set(board[s].flatMap((e) => Object.keys(e.everyone))), order = [...board.panel[s], ...board[OTHER[s]].filter((e) => !e.rule).map((e) => e.id), ...board[OTHER[s]].map((e) => e.id)]
    return [...new Set(order)].filter((id) => met.has(id)).slice(0, 16).map((id): Column => ({ id: `vs-${id}`, foe: id, name: nameOf(OTHER[s], id), title: `Only against ${nameOf(OTHER[s], id)}${board.panel[s].includes(id) ? ", who counts for the score" : ". This one does not count for the score"}.`, of: (e) => e.everyone[id] }))
  })())
  const column = (id: string) => [...main(), ...foes()].find((c) => c.id === id) ?? main()[0]
  const better = (a: number, b: number) => (now.side === "prey" ? a - b : b - a)
  // Gold, silver and bronze in every column. The score has its own places, which can be shared
  const won = new Map<string, Map<Entry, number>>()
  function medals(c: Column) {
    const key = `${now.side}/${c.id}`
    if (!won.has(key)) {
      const all = board[now.side].filter((e) => !e.rule && c.of(e) !== undefined).sort((a, b) => better(c.of(a)!, c.of(b)!)), place = c.id === "score" ? all.map((e) => e.place ?? 99) : c.off ? places(all.map((e) => ({ score: c.of(e)!, error: c.off!(e) }))) : all.map((e) => 1 + all.findIndex((o) => c.of(o) === c.of(e)))
      won.set(key, new Map(all.map((e, k) => [e, place[k]] as [Entry, number]).filter(([, p]) => p <= 3)))
    }
    return won.get(key)!
  }

  // ---- Who fits, in which order
  function fits(): Entry[] {
    const want = flat(now.q).split(/\s+/).filter(Boolean), c = column(now.by)
    let all = board[now.side].filter((e) => (e.rule ? now.rules && now.kind !== "learned" : (!now.kind || e.kind === now.kind) && (!now.size || e.weights <= now.size)) && want.every((w) => words.get(e)!.includes(w)))
    if (now.one) { const best = new Map<string, Entry>(); for (const e of all) if (!e.rule) { const had = best.get(person(e)); if (!had || better(c.of(e) ?? Infinity, c.of(had) ?? Infinity) < 0) best.set(person(e), e) } all = all.filter((e) => e.rule || best.get(person(e)) === e) }
    return all
  }
  function sorted(all: Entry[]) {
    const c = column(now.sort), by: Record<string, (a: Entry, b: Entry) => number> = {
      name: (a, b) => a.name.localeCompare(b.name), date: (a, b) => (b.date ?? "").localeCompare(a.date ?? ""), weights: (a, b) => a.weights - b.weights,
    }, order = by[now.sort] ?? ((a, b) => better(c.of(a)!, c.of(b)!)), none = (e: Entry) => +(now.sort === "date" ? !e.date : now.sort === "weights" ? !!e.rule : now.sort === "name" ? false : c.of(e) === undefined) // whoever has no value comes last, both ways
    return [...all].sort((a, b) => none(a) - none(b) || (now.turned ? -1 : 1) * order(a, b) || (a.place ?? 1e9) - (b.place ?? 1e9) || a.name.localeCompare(b.name))
  }

  // ---- The chart: how good, for how large or since when. Up is better, for both sides
  const canvas = $<HTMLCanvasElement>("b-chart"), hue = (e: Entry) => (e.kind === "learned" ? S[0] : S[1])
  const shape = (g: CanvasRenderingContext2D, e: Entry, x: number, y: number, r: number) => { g.beginPath(); if (e.kind === "learned") g.arc(x, y, r, 0, 7); else { const d = r * 1.3; g.moveTo(x, y - d); g.lineTo(x + d, y); g.lineTo(x, y + d); g.lineTo(x - d, y); g.closePath() } }
  function draw(seen: Set<Entry>) {
    chart(canvas, (g, w, h, at) => {
      const c = column(now.by), low = now.side === "prey", dated = now.x === "date", sent = board[now.side].filter((e) => !e.rule && c.of(e) !== undefined && (!dated || e.date)), all = now.rules ? board[now.side].filter((e) => e.rule && c.of(e) !== undefined) : []
      const v = (sent.length ? sent : all).map((e) => c.of(e)!), least = Math.min(...v), most = Math.max(...v), wide = Math.max(most - least, 10), worse = (n: number) => (low ? n - most : least - n), lines = all.filter((e) => worse(c.of(e)!) < wide * 0.25), every = [...v, ...lines.map((e) => c.of(e)!)]
      const y0 = Math.max(0, Math.min(...every) - wide * 0.12), y1 = Math.max(...every) + wide * 0.12
      g.font = `600 11px ${getComputedStyle(canvas).fontFamily}`
      const L = 38, R = w - (lines.length ? Math.max(...lines.map((e) => g.measureText(e.name).width)) + 12 : 14), T = 26, B = h - 34, Y = (n: number) => { const p = (n - y0) / (y1 - y0); return low ? T + p * (B - T) : B - p * (B - T) }
      const days = sent.map((e) => (e.date ? day(e.date) : 0)), from = dated ? Math.min(...days) : 0, till = dated ? Math.max(...days) : 0, room = Math.max(3, (till - from) * 0.05)
      const x0 = dated ? from - room : Math.max(0, Math.floor(Math.log10(Math.max(1, Math.min(...sent.map((e) => e.weights)))) + 1e-9)), x1 = dated ? till + room : Math.max(x0 + 1, Math.ceil(Math.log10(Math.max(1, ...sent.map((e) => e.weights))) - 1e-9)), X = (n: number) => L + ((n - x0) / (x1 - x0)) * (R - L), place = (e: Entry): [number, number] => [X(dated ? day(e.date!) : Math.log10(Math.max(1, e.weights))), Y(c.of(e)!)]
      // The ground
      g.lineWidth = 1
      for (const n of round(y0, y1, 5)) { const y = Math.round(Y(n)) + 0.5; g.strokeStyle = C.rule; g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); write(g, String(n), L - 7, y + 4, "right") }
      const ticks: [number, string][] = dated ? dayTicks(from, till, Math.max(2, Math.floor((R - L) / 110))) : Array.from({ length: x1 - x0 + 1 }, (_, k) => [x0 + k, compact.format(10 ** (x0 + k))])
      for (const [n, text] of ticks) { const x = Math.round(X(n)) + 0.5; g.strokeStyle = C.rule; g.beginPath(); g.moveTo(x, T); g.lineTo(x, B); g.stroke(); write(g, text, clamp(x, L + 6, R - 6), B + 15, "center") }
      g.strokeStyle = C.line; g.strokeRect(L + 0.5, T + 0.5, Math.round(R - L), Math.round(B - T))
      write(g, `Birds caught a minute${c.id === "score" ? "" : `, ${c.foe ? `against ${c.name}` : c.name.toLowerCase()}`}. Up is better`, L, 13, "left", C.soft, 12)
      write(g, dated ? "Day it came in" : "Weights in its network", (L + R) / 2, h - 4, "center", C.soft, 12)
      // The built-in rules have no network: a line at their height
      const names: number[] = []
      for (const e of [...lines].sort((a, b) => Y(c.of(a)!) - Y(c.of(b)!))) { const y = Y(c.of(e)!); g.strokeStyle = C.mute; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(L, y); g.lineTo(R, y); g.stroke(); g.setLineDash([]); const t = Math.max(y, (names.at(-1) ?? -99) + 13); names.push(t); write(g, e.name, R + 6, t + 4, "left", C.soft, 11, 600) }
      // The best so far, along the way
      let top: number | undefined
      const way = [...sent].filter((e) => seen.has(e)).sort((a, b) => place(a)[0] - place(b)[0] || better(c.of(a)!, c.of(b)!))
      g.strokeStyle = C.mute; g.lineWidth = 1.5; g.beginPath()
      for (const e of way) { const [x] = place(e), n = c.of(e)!; if (top !== undefined && better(n, top) >= 0) continue; if (top === undefined) g.moveTo(x, Y(n)); else { g.lineTo(x, Y(top)); g.lineTo(x, Y(n)) } top = n }
      if (top !== undefined) g.lineTo(R, Y(top)); g.stroke()
      // Everybody. Those that do not fit stay as a shadow, so that the chart keeps its shape
      const r = sent.length > 200 ? 3.5 : 5
      for (const e of [...sent].sort((a, b) => +seen.has(a) - +seen.has(b))) {
        const [x, y] = place(e), on = seen.has(e)
        if (on && c.off && way.length <= 30) { const half = c.off(e); g.strokeStyle = C.mute; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, Y(c.of(e)! - half)); g.lineTo(x, Y(c.of(e)! + half)); g.stroke() }
        g.globalAlpha = on ? 1 : 0.14; shape(g, e, x, y, r); g.fillStyle = hue(e); g.fill(); if (on) { g.strokeStyle = C.sheet; g.lineWidth = 1.5; g.stroke() } g.globalAlpha = 1
      }
      // Whoever is close to the pointer. The table opens it with a click
      near = undefined
      if (at) { let far = 24; for (const e of way) { const [x, y] = place(e), d = Math.hypot(x - at.x, y - at.y); if (d < far) { far = d; near = e } } }
      canvas.style.cursor = near ? "pointer" : ""
      // Names, where there is room: the best three, whoever is open, and all of them when they are few
      const best = medals(c), called = [...new Set([...way.filter((e) => e.id === now.open), ...[...best].sort((a, b) => a[1] - b[1]).map(([e]) => e).filter((e) => seen.has(e)).slice(0, 5), ...[...way].sort((a, b) => better(c.of(a)!, c.of(b)!)).slice(0, way.length <= 12 ? 12 : 3)])], taken: [number, number, number, number][] = way.slice(0, 400).map((e) => { const [x, y] = place(e); return [x - r, y - r, x + r, y + r] })
      for (const e of called) {
        const [x, y] = place(e), medal = best.get(e), size = 12
        g.font = `650 ${size}px ${getComputedStyle(canvas).fontFamily}`
        const long = g.measureText(e.name).width + (medal ? 19 : 0), spots: [number, number][] = [[x + 11, y], [x - 11 - long, y], [x - long / 2, y - 17], [x - long / 2, y + 17], [x + 11, y - 15], [x + 11, y + 15], [x - 11 - long, y - 15], [x - 11 - long, y + 15]]
        const spot = spots.find(([a, b]) => a > L + 2 && a + long < R - 2 && b > T + 9 && b < B - 9 && !taken.some((t) => a < t[2] + 2 && a + long > t[0] - 2 && b - 8 < t[3] && b + 8 > t[1]))
        if (!spot) continue
        const [a, b] = spot
        taken.push([a, b - 8, a + long, b + 8])
        if (medal) { g.fillStyle = [C.gold1, C.gold2, C.gold3][medal - 1]; g.beginPath(); g.arc(a + 7, b, 7, 0, 7); g.fill(); write(g, String(medal), a + 7, b + 3.8, "center", "#17201d", 10.5, 750) }
        g.lineJoin = "round"; g.lineWidth = 4; g.strokeStyle = C.sheet; g.textAlign = "left"; g.font = `650 ${size}px ${getComputedStyle(canvas).fontFamily}`; g.strokeText(e.name, a + (medal ? 19 : 0), b + 4)
        write(g, e.name, a + (medal ? 19 : 0), b + 4, "left", C.ink, size, 650)
      }
      if (!sent.length) write(g, "Nobody has sent one in yet", (L + R) / 2, (T + B) / 2, "center", C.soft, 13)
      if (!near) return
      const [x, y] = place(near), half = c.off?.(near), rows = [`${one(c.of(near)!)}${half ? ` ± ${one(half)}` : ""} birds a minute`, `${near.weights.toLocaleString("en")} weights`, near.date ?? ""].filter(Boolean)
      shape(g, near, x, y, r + 2); g.fillStyle = hue(near); g.fill(); g.strokeStyle = C.ink; g.lineWidth = 2; g.stroke()
      g.font = `700 13px ${getComputedStyle(canvas).fontFamily}`
      let wideBox = Math.max(g.measureText(near.name).width, 0); g.font = `500 12px ${getComputedStyle(canvas).fontFamily}`; for (const t of [near.author, ...rows]) wideBox = Math.max(wideBox, g.measureText(t).width)
      const W = Math.min(wideBox, 260) + 20, H = 44 + rows.length * 16, left = x + 14 + W > w ? x - 14 - W : x + 14, up = clamp(y - H / 2, 2, h - H - 2)
      g.fillStyle = C.sheet; g.strokeStyle = C.line; g.lineWidth = 1; g.beginPath(); g.roundRect(left, up, W, H, 7); g.fill(); g.stroke()
      write(g, near.name, left + 10, up + 19, "left", C.ink, 13, 700); write(g, near.author, left + 10, up + 35, "left", C.soft, 12); rows.forEach((t, k) => write(g, t, left + 10, up + 52 + k * 16, "left", k ? C.soft : C.ink, 12, k ? 500 : 650))
    })
    const c = column(now.by), three = [...medals(c)].filter(([, p]) => p <= 3).slice(0, 3).map(([e]) => `${e.name} ${one(c.of(e)!)}`)
    canvas.setAttribute("aria-label", `${c.name} of the ${WORD[now.side]} against ${now.x === "date" ? "the day they came in" : "the size of their networks"}. The best: ${three.join(", ")}. All numbers are in the table below.`)
  }
  function dayTicks(from: number, till: number, most: number): [number, string][] {
    const span = till - from, name = (d: number, o: Intl.DateTimeFormatOptions) => new Date(d * 864e5).toLocaleDateString("en", { timeZone: "UTC", ...o })
    if (span < 45) { const by = [1, 2, 5, 7, 14].find((k) => span / k <= most) ?? 14, out: [number, string][] = []; for (let d = Math.ceil(from); d <= till; d += by) out.push([d, name(d, { day: "numeric", month: "short" })]); return out }
    const by = [1, 2, 3, 6, 12, 24, 60].find((k) => span / 30.4 / k <= most) ?? 120, first = new Date(from * 864e5), out: [number, string][] = []
    for (let k = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth()) / by) * by; ; k += by) { const d = Date.UTC(Math.floor(k / 12), k % 12) / 864e5; if (d > till) return out; if (d >= from) out.push([d, name(d, { month: "short", year: "numeric" })]) }
  }
  canvas.addEventListener("click", () => { if (near) unfold(near.id, true) })

  // ---- The table
  const head = $("b-head"), body = $("b-rows"), more = $<HTMLButtonElement>("b-more"), table = head.closest("table")!
  const button = (text: string, cls: string, act: () => void, title = "") => { const b = el("button", text, cls) as HTMLButtonElement; b.type = "button"; if (title) b.title = title; b.addEventListener("click", act); return b }
  const link = (text: string, href: string) => { const a = el("a", text) as HTMLAnchorElement; a.href = href; return a }
  const tag = (text: string, cls = "", title = "") => { const t = el("i", text, `tag ${cls}`); t.title = title; return t }
  const columns = () => (now.foes ? foes() : main())
  function heads() {
    const cell = (id: string, name: string, cls: string, title: string) => { const th = el("th", "", cls), on = now.sort === id; th.setAttribute("scope", "col"); if (on) th.setAttribute("aria-sort", (id === "weights" || id === "name" || (id !== "date" && now.side === "prey")) !== now.turned ? "ascending" : "descending"); th.append(button(name, on ? "on" : "", () => sortBy(id), title)); return th }
    head.replaceChildren(el("th", "#", "place"), cell("name", "Model", "who", "Sort by name"), ...columns().map((c) => { const th = cell(c.id, c.name, `m${c.id === now.by ? " by" : ""}`, c.title); if (c.foe && board.panel[now.side].includes(c.foe)) th.classList.add("counts"); return th }), ...(now.foes ? [] : [cell("weights", "Weights", "m weights", "Numbers in its network"), cell("date", "Date", "m date", "The day this version came in")]), el("th", "", "act"))
    head.querySelector(".place")!.setAttribute("title", "The place by score. Two models share one when their scores are closer than the error of both together")
    head.lastElementChild!.append(el("span", "Watch it", "sr"))
  }
  // How strong a cell of the big table is coloured: from the best to the worst in the same column
  const shade = (c: Column) => { const v = board[now.side].flatMap((e) => c.of(e) ?? []), a = Math.min(...v), b = Math.max(...v); return (n: number) => String(b > a ? (n - a) / (b - a) : 0) }
  function rows(all: Entry[]) {
    const cols = columns(), paint = now.foes ? cols.map(shade) : []
    body.replaceChildren(...all.slice(0, many).flatMap((e) => {
      const row = el("tr", "", e.rule ? "built" : ""), who = el("td", "", "who"), open = now.open === e.id, name = button(e.name, "name", () => unfold(e.id)), small = el("small", e.rule ? host.about(now.side, e.id) : `${e.author} · ${e.method}`)
      row.dataset.id = e.id; name.setAttribute("aria-expanded", String(open)); small.title = small.textContent!
      who.append(name, tag(e.rule ? "Built in" : e.kind === "learned" ? "Learned" : "Heuristic", e.rule ? "" : e.kind), ...(board.panel[OTHER[now.side]].includes(e.id) ? [tag("Opponent", "foe", "Everybody on the other side meets this one")] : []), ...(e.organiser ? [tag("Organiser", "", "Made by the person who runs this leaderboard")] : []), small)
      const cells = cols.map((c, k) => {
        const td = el("td", "", `m${c.id === now.by ? " by" : ""}`), v = c.of(e), medal = medals(c).get(e)
        if (medal) { const m = el("i", String(medal), `medal m${medal}`); m.title = ["First", "Second", "Third"][medal - 1]; td.append(m) }
        if (now.foes && v !== undefined) { const b = button(one(v), "pair", () => host.watch(now.side, e.id, c.foe), `Watch ${e.name} against ${c.name}`); b.style.setProperty("--v", paint[k](v)); td.append(b) }
        else td.append(el("b", v === undefined ? "–" : one(v)))
        if (!now.foes) td.append(el("span", c.off && v !== undefined ? `± ${one(c.off(e))}` : "", "off"))
        return td
      })
      const size = el("td", e.rule ? "–" : compact.format(e.weights), "m weights"), date = el("td", e.date ?? "–", "m date"), act = el("td", "", "act")
      if (!e.rule) size.title = `${e.weights.toLocaleString("en")} weights`
      act.append(button("Watch", "b", () => host.watch(now.side, e.id)))
      row.append(el("td", e.place ? String(e.place) : "–", "place"), who, ...cells, ...(now.foes ? [] : [size, date]), act)
      // The whole row opens it, except where it has something else to press, or when somebody is selecting text
      row.addEventListener("click", (k) => { if (!(k.target as HTMLElement).closest("button, a") && !getSelection()?.toString()) unfold(e.id) })
      return open ? [row, about(e, row.childElementCount)] : [row]
    }))
  }

  // ---- Everything about one of them
  function about(e: Entry, span: number) {
    const s = now.side, row = el("tr", "", "detail"), td = el("td") as HTMLTableCellElement, box = el("div"), id = encodeURIComponent(e.id), gh = `https://github.com/${host.repo}`
    td.colSpan = span
    const first = el("section"), facts = el("dl"), fact = (k: string, ...v: (Node | string)[]) => { const d = el("div"), dd = el("dd"); dd.append(...v); d.append(el("dt", k), dd); facts.append(d) }, links = el("p", "", "links")
    first.append(el("h3", e.rule ? "A built-in rule" : e.about || e.method), facts)
    if (e.rule) { fact("What it does", host.about(s, e.id)); links.append(link("Its code", `${gh}/blob/main/engine/play.ts`)) } else {
      fact("Method", e.method); fact("Made by", /^[\w-]+$/.test(e.github ?? "") ? link(e.author, `https://github.com/${e.github}`) : e.author); fact("Here since", e.date ?? "–"); fact("Weights", e.weights.toLocaleString("en"))
      links.append(link("How it works", `${gh}/blob/main/models/${s}/${id}/method.md`), link("Code", e.code && /^https:\/\/(github\.com|gitlab\.com|codeberg\.org|huggingface\.co)\//.test(e.code) ? e.code : `${gh}/tree/main/models/${s}/${id}`), ...(e.link?.startsWith("https://") ? [link("Paper", e.link)] : []), link("model.onnx", `${host.files}models/${s}/${id}/model.onnx`))
    }
    const bar = el("div", "", "bar"), best = board[s].find((o) => o !== e)!, copy = button("Copy link", "b", async () => { const to = `${location.origin}${location.pathname}#leaderboard?${new URLSearchParams({ side: WORD[s], open: e.id })}`; try { await navigator.clipboard.writeText(to); says(copy, "Copied") } catch { says(copy, "Not allowed") } setTimeout(() => says(copy, "Copy link"), 1800) })
    copy.dataset.fits = "Copy link\nNot allowed"
    bar.append(button("Watch it", "b main", () => host.watch(s, e.id)), button(`Compare with ${best.name}`, "b", () => host.compare(s, e.id, best.id)), ...(!e.rule && board[s].some((o) => o !== e && !o.rule && person(o) === person(e)) ? [button(`All by ${e.author}`, "b", () => set({ q: e.author, open: "" }))] : []), copy)
    first.append(links, bar)
    // Against whom it does what. Those that count for its score come first
    const second = el("section"), ladder = el("ul", "", "met"), all = foes().filter((c) => c.of(e) !== undefined), most = Math.max(1, ...all.map((c) => c.of(e)!))
    second.append(el("h3", s === "prey" ? "Caught a minute, by" : "Catches a minute, against"), ladder)
    for (const c of all) { const v = c.of(e)!, li = el("li"), b = button("", "", () => host.watch(s, e.id, c.foe), `Watch it against ${c.name}`), i = el("i"), counts = board.panel[s].includes(c.foe!); i.style.setProperty("--v", String(v / most)); if (!counts) li.className = "extra"; b.append(el("span", c.name), i, el("b", one(v))); li.append(b); if (c.foe === e.worst) li.append(el("em", "Hardest")); ladder.append(li) }
    second.append(el("p", "The grey ones do not count for the score. Pick one to watch the match.", "note"))
    const third = el("section"), how = el("dl"), h = e.habits, say = (k: string, v: string) => { const d = el("div"); d.append(el("dt", k), el("dd", v)); how.append(d) }, part = (v: number) => `${Math.round(v * 100)}%`
    say("A bird lasts", `${Math.round(h.life)} s`); say("Dives a minute", one(h.dives)); say("Dives that hit", h.dives ? part(h.hits / h.dives) : "–"); say("Birds in tight groups", part(h.tight)); say("Same direction", part(Math.max(0, h.alignment)))
    third.append(el("h3", s === "prey" ? "How they fly" : "How it hunts"), how, el("p", `In the official world, against ${list(FIXED[s].map((f) => nameOf(OTHER[s], f)))}.`, "note"))
    box.append(first, second, third); td.append(box); row.append(td)
    return row
  }
  function unfold(id: string, go = false) {
    const to = now.open === id && !go ? "" : id, k = sorted(fits()).findIndex((e) => e.id === to)
    if (k >= many) many = Math.ceil((k + 1) / PAGE) * PAGE
    now.open = to; render()
    const row = body.querySelector<HTMLElement>(`tr[data-id="${CSS.escape(id)}"]`)
    if (go) row?.scrollIntoView({ block: "center" }); row?.querySelector<HTMLElement>(".name")?.focus({ preventScroll: true })
  }

  // ---- The filters
  const find = $<HTMLInputElement>("b-find"), size = $<HTMLSelectElement>("b-size"), sort = $<HTMLSelectElement>("b-sort"), clear = $<HTMLButtonElement>("b-clear"), radios = (name: string) => [...document.querySelectorAll<HTMLInputElement>(`[name=${name}]`)], tick = { rules: $<HTMLInputElement>("b-rules"), one: $<HTMLInputElement>("b-one") }
  dropdown(size); dropdown(sort)
  const set = (to: Partial<State>) => { now = { ...now, ...to }; many = PAGE; render() }
  // The same column again turns it round. A number of the matches also goes into the chart
  function sortBy(id: string) { const again = now.sort === id; set({ sort: id, turned: again ? !now.turned : false, ...(id !== "name" && id !== "date" && id !== "weights" ? { by: id } : {}) }) }
  const turnTo = (side: Side) => { const foe = now.by.startsWith("vs-") || now.sort.startsWith("vs-"); set({ side, open: "", ...(foe ? { by: "score", sort: "score", turned: false } : {}) }) }
  radios("ranking").forEach((r) => r.addEventListener("change", () => turnTo(r.value as Side)))
  radios("b-by").forEach((r) => r.addEventListener("change", () => set({ by: r.value, sort: r.value, turned: false, foes: false })))
  radios("b-kind").forEach((r) => r.addEventListener("change", () => set({ kind: r.value })))
  radios("b-x").forEach((r) => r.addEventListener("change", () => set({ x: r.value })))
  radios("b-cols").forEach((r) => r.addEventListener("change", () => { const on = r.value === "foes"; set({ foes: on, ...(!on && now.by.startsWith("vs-") ? { by: "score", sort: "score", turned: false } : {}) }) }))
  size.addEventListener("change", () => set({ size: +size.value })); sort.addEventListener("change", () => { now.sort = ""; sortBy(sort.value) })
  for (const k of ["rules", "one"] as const) tick[k].addEventListener("change", () => set({ [k]: tick[k].checked }))
  find.addEventListener("input", () => set({ q: find.value }))
  find.addEventListener("keydown", (e) => { if (e.key === "Escape" && find.value) { e.preventDefault(); set({ q: "" }) } })
  addEventListener("keydown", (e) => { if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || $("view-leaderboard").hidden || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return; e.preventDefault(); find.focus(); find.select() })
  clear.addEventListener("click", () => { set({ q: "", kind: "", size: 0, rules: true, one: false }); find.focus() })
  more.addEventListener("click", () => { const from = many; many += PAGE; render(); body.querySelectorAll<HTMLElement>("tr[data-id] .name")[from]?.focus({ preventScroll: true }) })

  // ---- Everything together
  let seen = new Set<Entry>()
  function render() {
    const s = now.side, all = fits(), c = column(now.by), sent = board[s].filter((e) => !e.rule).length, here = all.filter((e) => !e.rule).length, filtered = !!(now.q || now.kind || now.size || now.one || !now.rules)
    seen = new Set(all)
    const pick = (name: string, v: string) => radios(name).forEach((r) => (r.checked = r.value === v))
    pick("ranking", s); pick("b-by", now.by); pick("b-kind", now.kind); pick("b-x", now.x); pick("b-cols", now.foes ? "foes" : "scores")
    if (find.value !== now.q) find.value = now.q
    if (size.value !== String(now.size)) size.value = String(now.size)
    const want = columns().map((k) => [k.id, k.name]).concat([["date", "Newest"], ["weights", "Smallest"], ["name", "Name"]]), is = want.join()
    if (sort.dataset.is !== is) { sort.dataset.is = is; sort.replaceChildren(...want.map(([v, t]) => new Option(t, v))) }
    if (sort.value !== now.sort) sort.value = now.sort
    tick.rules.checked = now.rules; tick.one.checked = now.one
    const held = [...head.querySelectorAll("button")].indexOf(document.activeElement as HTMLButtonElement)
    says("b-about", `${c.title} ${s === "prey" ? "Fewer is better." : "More is better."}`)
    says("b-count", filtered ? `${here.toLocaleString("en")} of ${sent.toLocaleString("en")} models` : `${sent.toLocaleString("en")} models`)
    clear.hidden = !filtered
    table.classList.toggle("wide", now.foes)
    heads(); rows(sorted(all)); draw(seen); leaders()
    if (held >= 0) head.querySelectorAll("button")[held]?.focus({ preventScroll: true })
    $("b-none").hidden = !!all.length
    more.hidden = all.length <= many; says(more, `Show ${Math.min(PAGE, all.length - many)} more of ${all.length.toLocaleString("en")}`)
    keep()
  }
  // Whom everybody on this side meets
  function leaders() {
    const s = now.side, foe = OTHER[s], { learned, heuristic } = board.leaders[foe], kind = foe === "prey" ? "flock" : "falcon"
    const line = (id: string | undefined, why: string) => { const li = el("li"), e = id ? board[foe].find((o) => o.id === id) : undefined; li.append(el("span", why)); if (e) li.append(button(e.name, "as-link", () => { turnTo(foe); unfold(e.id, true) }, `Show ${e.name}`)); else li.append(el("b", "Still free")); return li }
    $("b-foes").replaceChildren(...FIXED[s].map((id) => line(id, "Always")), line(learned, `Best learned ${kind}`), line(heuristic, `Best heuristic ${kind}`))
  }

  // ---- The address, and a file with what is shown
  const KEYS = ["by", "sort", "q", "kind", "size", "open", "x"] as const
  let later = 0
  function keep() {
    clearTimeout(later)
    later = window.setTimeout(() => {
      if ($("view-leaderboard").hidden) return
      const q = new URLSearchParams()
      if (now.side !== START.side) q.set("side", WORD[now.side])
      for (const k of KEYS) if (String(now[k]) !== String(k === "sort" ? now.by : START[k])) q.set(k, String(now[k]))
      if (now.turned) q.set("turned", "1"); if (!now.rules) q.set("rules", "0"); if (now.one) q.set("one", "1"); if (now.foes) q.set("foes", "1")
      const to = `#leaderboard${q.size ? `?${q}` : ""}`
      if (to !== location.hash) try { window.history.replaceState(null, "", `${location.pathname}${location.search}${to}`) } catch { /* it stays as it was */ }
    }, 250)
  }
  function read(hash: string) {
    const q = new URLSearchParams(hash.split("?")[1] ?? "")
    if (!q.size) return
    const side: Side = q.get("side") === WORD.predator ? "predator" : "prey"
    now = { ...START, side }
    const known = (id: string | null, ...also: string[]) => (id && [...main(), ...foes()].some((c) => c.id === id) || also.includes(id ?? "") ? id! : "")
    now.by = known(q.get("by")) || START.by; now.sort = known(q.get("sort"), "name", "date", "weights") || now.by
    now.q = (q.get("q") ?? "").slice(0, 80); now.kind = ["learned", "heuristic"].find((k) => k === q.get("kind")) ?? ""; now.size = [...size.options].some((o) => o.value === q.get("size")) ? +q.get("size")! : 0; now.x = q.get("x") === "date" ? "date" : "weights"
    now.turned = q.has("turned"); now.rules = q.get("rules") !== "0"; now.one = q.has("one"); now.foes = q.has("foes") || now.by.startsWith("vs-") || now.sort.startsWith("vs-")
    now.open = board[side].some((e) => e.id === q.get("open")) ? q.get("open")! : ""
    many = PAGE
  }
  $("b-save").addEventListener("click", () => {
    const all = sorted(fits()), vs = foes(), safe = (v: unknown) => { const t = v === undefined ? "" : String(v), s = typeof v === "string" && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s } // names are written by strangers: a table must never run one as a formula
    const head = ["place", "id", "name", "kind", "author", "github", "method", "date", "weights", "score", "score_error", "fixed_score", "fixed_score_error", "fog", "no_shelter", ...vs.map((c) => `against_${c.foe}`)]
    const text = [head, ...all.map((e) => [e.place, e.id, e.name, e.rule ? "built in" : e.kind, e.author, e.github, e.method, e.date, e.weights, e.score, e.error, e.fixed, e.fixedError, e.worlds.Fog, e.worlds["No shelter"], ...vs.map((c) => c.of(e))])].map((r) => r.map(safe).join(",")).join("\n")
    const a = el("a") as HTMLAnchorElement; a.href = URL.createObjectURL(new Blob([`${text}\n`], { type: "text/csv" })); a.download = `flock-${WORD[now.side]}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  })
  $("fresh").textContent = host.live ? "Live scores from GitHub" : "Scores saved with this page"
  return {
    // The page is opened, perhaps with an address that somebody shared
    show(hash: string) { read(hash); render(); if (now.open && hash.includes("open=")) unfold(now.open, true) },
  }
}
