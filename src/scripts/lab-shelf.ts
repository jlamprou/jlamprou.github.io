import type { Pilot, Side } from "../bench/play"
import { checkpoint, onnx, sizes, type Plan } from "../bench/save"
import { drop, every, put, take } from "./lab-store"

// Every model that was trained or opened here, however it was made. They stay in this browser, and one of each side is in use
export type Points = [number, number][]
export type Each = { name: string; v: number }[]
export type Stage = { seconds: number; against: { id?: string; name: string; share: number }[]; plan: Plan; on?: "cpu" | "gpu"; hard?: boolean; joins?: boolean; place?: string; together?: { name: string; plan?: Plan; against?: { id: string; name: string; share: number }[] } }
export type Kept = {
  id: string; side: Side; name: string; at: number // when it began
  by: "buttons" | "code" | "file" | "link" // link: from a training somewhere else on this computer
  bytes: ArrayBuffer; weights: number // the model as an ONNX file
  last?: ArrayBuffer // last.pt, from which it can go on learning
  files?: Record<string, string> // the code that made it
  rule?: boolean // a heuristic
  plan?: Plan; stages: Stage[] // what the buttons said, every time it went on
  past: { at: number; bytes: ArrayBuffer }[] // how it was before
  curve: Points; lines: Record<string, Points>; notes: [number, string][] // caught a minute: altogether, and against each opponent
  seconds: number; flown?: number; hits?: number
  score?: number; error?: number; place?: string; each?: Each
  run?: string // which program somewhere else
}
export type Model = Kept & { live: boolean; left?: number; version?: number } // live: it is learning right now
const KEY = "flock-models", OLD = "flock-trained", SIDES: Side[] = ["predator", "prey"], MOST = 24, PAST = 8

export async function openShelf(read: (side: Side, bytes: ArrayBuffer) => { pilot: Pilot; weights: number }, usual: Record<Side, Plan>) {
  const all = new Map<string, Model>(), used: Record<Side, string> = { prey: "", predator: "" }, pilots = new WeakMap<ArrayBuffer, Pilot>()
  const note = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...used, any: all.size })) } catch { /* not allowed to remember */ } }
  const list = (side: Side) => [...all.values()].filter((m) => m.side === side).sort((a, b) => b.at - a.at)
  const now = (side: Side) => all.get(used[side])
  const use = (side: Side, id: string) => { used[side] = all.get(id)?.side === side ? id : ""; note() }
  // The same one all the time, so that it answers without being built again
  const pilot = (m: { side: Side; bytes: ArrayBuffer }) => { let p = pilots.get(m.bytes); if (!p) pilots.set(m.bytes, (p = read(m.side, m.bytes).pilot)); return p }
  const save = (m: Model) => { if (!all.has(m.id)) return Promise.resolve(undefined); const { live: _, left: __, version: ___, ...kept } = m; note(); return put(`model/${m.id}`, kept satisfies Kept) }
  const remove = (id: string) => { const m = all.get(id); if (!m) return; all.delete(id); drop(`model/${id}`); if (used[m.side] === id) used[m.side] = ""; note() }
  // A name that nobody here has yet: My falcon, My falcon 2, my-falcon-3
  const free = (side: Side, name: string) => { const taken = new Set(list(side).map((m) => m.name)), by = /[ A-Z]/.test(name) ? " " : "-"; let n = 1, now = name; while (taken.has(now)) now = `${name}${by}${++n}`; return now }
  function add(m: Pick<Kept, "side" | "name" | "by" | "bytes" | "weights"> & Partial<Model>) {
    const made: Model = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), stages: [], past: [], curve: [], lines: {}, notes: [], seconds: 0, live: false, ...m }
    all.set(made.id, made); use(m.side, made.id)
    // Not without end. Whoever learned for the shortest time leaves first
    const many = list(m.side).filter((o) => o !== made && !o.live)
    if (many.length >= MOST) remove(many.reduce((a, b) => (b.seconds < a.seconds ? b : a)).id)
    return made
  }
  // How it is now, as an opponent for later. Of the older ones, every second stays
  function remember(m: Model) {
    if (m.past.at(-1)?.at === m.seconds) return
    m.past.push({ at: m.seconds, bytes: m.bytes })
    if (m.past.length > PAST) m.past = m.past.filter((_, k) => k % 2 === 1 || k === m.past.length - 1)
  }

  // ---- What earlier versions of this page kept: one model from the buttons and one from their own code, for each side
  async function older() {
    const got: Model[] = [], base = { stages: [], past: [], curve: [], lines: {}, notes: [], live: false }
    let was: Record<string, any> = {}
    try { was = JSON.parse(localStorage.getItem(OLD) ?? "{}") ?? {} } catch { /* it cannot be read */ }
    for (const side of SIDES) {
      try {
        const m = was[side]
        if (m) {
          const w = new Float32Array(Uint8Array.from(atob(m.w), (c) => c.charCodeAt(0)).buffer), plan: Plan = { ...usual[side], ...m.plan, reward: { ...usual[side].reward, ...m.plan.reward } }, n = sizes(plan)
          if (w.length === n.all && w.every(Number.isFinite)) {
            const bytes = onnx(plan, w).buffer, past = ((await take<{ at: number; w: Float32Array }[]>(side)) ?? []).filter((p) => p.w?.length === n.acts).map((p) => ({ at: p.at, bytes: onnx(plan, p.w).buffer as ArrayBuffer }))
            const stages: Stage[] = (m.stages ?? []).map((g: Stage) => ({ ...g, together: typeof g.together === "string" ? { name: g.together } : g.together, against: g.against.map((a: string | Stage["against"][0]) => (typeof a === "string" ? { name: a, share: 1 / g.against.length } : a)) }))
            got.push({ ...base, id: `old-buttons-${side}`, side, name: m.name, at: Date.now() - 2, by: "buttons", bytes, weights: read(side, bytes).weights, last: await checkpoint(plan, w), plan, stages, past, curve: m.curve ?? [], lines: m.lines ?? {}, seconds: m.seconds ?? 0, flown: m.flown, hits: m.hits || undefined, score: m.score, error: m.error, place: m.place, each: m.each })
          }
        }
      } catch { /* from an even older version */ }
      try {
        const o = await take<Record<string, any>>(`code-${side}`), sent = await take<{ desk: string; files: Record<string, string> }>(`sent-${side}`)
        if (o?.bytes) got.push({ ...base, id: `old-code-${side}`, side, name: o.name, at: Date.now() - 1, by: o.here ? "code" : "file", bytes: o.bytes, weights: read(side, o.bytes).weights, files: o.here ? sent?.files : undefined, rule: o.here && sent?.desk.endsWith("heuristic"), curve: o.curve ?? [], lines: o.lines ?? {}, notes: o.notes ?? [], seconds: o.seconds ?? 0, score: o.score, error: o.error, place: o.place, each: o.each })
      } catch { /* from an even older version */ }
    }
    // The old ones are only cleared away when the new ones can be read again
    let safe = true
    for (const m of [...got]) {
      // It was already here, and has gone on learning since. An old tab that is still open can bring it a second time
      const has = await take<Kept>(`model/${m.id}`)
      if (has?.bytes) { if (has.seconds >= m.seconds) { got.splice(got.indexOf(m), 1); continue } m.id += `-${Date.now().toString(36)}` }
      const { live: _, ...kept } = m
      await put(`model/${m.id}`, kept)
      if (!(await take<Kept>(`model/${m.id}`))?.bytes) safe = false
    }
    if (safe) { try { localStorage.removeItem(OLD) } catch { /* it stays */ } for (const s of SIDES) for (const k of [s, `code-${s}`, `sent-${s}`]) await drop(k) }
    for (const m of got) { all.set(m.id, m); if (!used[m.side] || m.by === "buttons") used[m.side] = m.id }
  }
  try { const u = JSON.parse(localStorage.getItem(KEY) ?? "{}"); for (const s of SIDES) if (typeof u[s] === "string") used[s] = u[s] } catch { /* not allowed to remember */ }
  await older()
  for (const m of await every<Kept>("model/")) if (m?.bytes && !all.has(m.id)) all.set(m.id, { ...m, live: false })
  for (const s of SIDES) if (!all.has(used[s])) used[s] = ""
  note()
  return { list, now, use, add, save, remove, free, remember, pilot }
}
