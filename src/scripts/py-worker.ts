import { Arena, DT, SUBSTEPS, type Rules } from "../bench/engine"
import { card, type Card } from "../bench/gpu"
import { Model } from "../bench/onnx"
import { RULES, type Pilot, type Side } from "../bench/play"
import { hurry } from "../bench/quick"
import { within } from "../bench/simd"
import { frame, states } from "../bench/states"
import { flier } from "./lab-study"
import type { Ask, Told } from "./sky-worker"
// Runs a train.py right here, whether the buttons wrote it or the visitor did: Python in the browser, a small PyTorch, and the
// lab's own sky. Nothing is installed and nothing leaves the device. To stop it, the page tells it so, and ends it when Python has let go
export type Job = { side: Side; name: string; files: Record<string, string | ArrayBuffer>; script: string; args: string[]; gpu: boolean; known: string[]; panel: Record<Side, string[]>; from: string; copies?: number; rank?: number } // copies: how many of this training run at once, each on a core of its own
// flown: seconds in the sky, of all games together. hits: how many of its dives caught something, from 0 to 1. saved: last.pt or rival.pt
export type News = { say?: string; bad?: boolean; step?: string; show?: Side | ""; flown?: number; hits?: number; saved?: string; film?: string; info?: string; met?: { side: Side; id: string; file?: Uint8Array }; file?: Uint8Array; over?: string; error?: string }
hurry() // the opponents answer faster
const HOME = "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/", ROOT = "/flock-benchmark"
const lib = import.meta.glob("../bench/py/**/*.py", { query: "?raw", import: "default", eager: true }) as Record<string, string>
type Agreed = { w: Float32Array; numbers: Record<string, number>; minutes?: number }
export type Mix = Partial<Record<Side, Record<string, number>>> // how the opponents that fly this side share the games
type Between = { load: true } | { mix: Mix } | { agreed: Agreed } | { copy: MessagePort; k: number } | { first: MessagePort } | { lost: number } | { stop: true }
type Out = News | { ready: true } | { agree: Agreed } | { gone: true }
let line: MessagePort | undefined, rank = 0 // line: from another copy to the first one
const tell = (n: Out, move: Transferable[] = []) => { if (!line) (postMessage as (m: unknown, move: Transferable[]) => void)(n, move); else if ("ready" in n || "agree" in n || "over" in n) line.postMessage(n, move) }
// ---- The other copies. The page starts them. Only the first one talks to it, and after every round it collects what all of them have learned
type Copy = { k: number; port: MessagePort; ready: Promise<boolean>; ended: Promise<void>; next(): Promise<Agreed | undefined>; lost(): void }
let team: Copy[] = [], hears: ((a: Agreed) => void) | undefined, begun = 0
function another(port: MessagePort, k: number): Copy {
  const came: Agreed[] = []
  let is: (on: boolean) => void, take: ((a?: Agreed) => void) | undefined, end: () => void, over = false
  const ready = new Promise<boolean>((yes) => (is = yes)), ended = new Promise<void>((yes) => (end = yes)), lost = () => { over = true; is(false); end(); take?.(); take = undefined }
  port.onmessage = ({ data }: MessageEvent<{ ready?: true; agree?: Agreed; over?: string }>) => { if (data.ready) is(true); else if (data.agree) { if (take) { take(data.agree); take = undefined } else came.push(data.agree) } else if (data.over !== undefined) lost() }
  return { k, port, ready, ended, lost, next: () => new Promise((yes) => { if (came.length) yes(came.shift()); else if (over) yes(undefined); else take = yes }) }
}
// Whoever stops a training waits until Python has let go of everything. A browser can crash when it is cut off in the middle
let halted = false
const waits = new Set<() => void>(), halt = () => { halted = true; waits.forEach((no) => no()) }
const unless = <T>(p: Promise<T>) => new Promise<T>((yes, no) => { const end = () => { waits.delete(end); no(new Error("Stopped")) }; if (halted) { end(); return } waits.add(end); p.then((v) => { waits.delete(end); yes(v) }, (e) => { waits.delete(end); no(e) }) })
async function agree(mine: Agreed, first: boolean): Promise<Agreed> {
  if (rank) { const answer = new Promise<Agreed>((yes) => (hears = yes)); tell({ agree: mine }, [mine.w.buffer]); return unless(answer) }
  const got = await unless(Promise.all(team.map((c) => c.next()))), all = [mine]
  // One that is gone, or that does something else, is left behind
  team = team.filter((c, k) => { const a = got[k]; if (a?.w.length !== mine.w.length) { c.port.postMessage({ stop: true } satisfies Between); return false } if (!first) all.push(a); return true })
  if (all.length > 1) { const w = mine.w; for (const a of all.slice(1)) for (let i = 0; i < w.length; i++) w[i] += a.w[i]; for (let i = 0; i < w.length; i++) w[i] /= all.length }
  const numbers: Record<string, number> = {}
  for (const name of new Set(all.flatMap((a) => Object.keys(a.numbers)))) { const v = all.map((a) => a.numbers[name]).filter((v) => v !== undefined); numbers[name] = v.reduce((a, b) => a + b, 0) / v.length }
  const minutes = (performance.now() - begun) / 60000
  for (const c of team) { const w = mine.w.slice(); c.port.postMessage({ agreed: { w, numbers, minutes } } satisfies Between, [w.buffer]) }
  return { w: mine.w, numbers, minutes }
}

type Python = { _module: { HEAPU8: Uint8Array; HEAPF32: Float32Array }; FS: { writeFile(p: string, d: string | Uint8Array): void; mkdirTree(p: string): void; readFile(p: string): Uint8Array }; registerJsModule(n: string, m: object): void; runPython(c: string): unknown; loadPackage(n: string[], o?: object): Promise<unknown>; loadPackagesFromImports(c: string, o?: object): Promise<unknown>; runPythonAsync(c: string, o?: object): Promise<unknown>; setStdout(o: object): void; setStderr(o: object): void; toPy(o: unknown): unknown }

// The fast loops work directly on Python's numbers. Its memory is made while it loads, so it is noted then
let memory: WebAssembly.Memory | undefined
const Plain = WebAssembly.Memory
WebAssembly.Memory = class extends Plain { constructor(d: WebAssembly.MemoryDescriptor) { super(d); memory ??= this } }

function lab(py: Python, job: Job, gpu?: Card) {
  const m = py._module, loops = memory && memory.buffer === m.HEAPU8.buffer ? within(memory) : undefined, skies = new Map<number, Arena[] | Shared>(), pilots: Pilot[] = [], floats = (at: number, n: number) => m.HEAPF32.subarray(at >> 2, (at >> 2) + n)
  let next = 1
  // How much is flown in every sky, and how the dives in it end. The sky that is filmed is the one of whoever learns, the other one is its rival's
  const count = new Map<number, { flown: number; dives: number[]; hits: number[] }>(), sums = (a: number[]) => a.reduce((x, y) => x + y, 0)
  let filmed = 0
  const done = (id: number, games: number, part: number, dives: number, hits: number) => { const c = count.get(id)!; c.flown += games * DT * SUBSTEPS; c.dives[part] = dives; c.hits[part] = hits }
  const facts = (side: Side | "") => { const mine = [...count].filter(([id]) => !filmed || (id === filmed) === (side === job.side)).map(([, c]) => c), dives = sums(mine.flatMap((c) => c.dives)); return { flown: sums(mine.map((c) => c.flown)) * (1 + team.length), hits: dives ? sums(mine.flatMap((c) => c.hits)) / dives : undefined } }
  const math = loops && {
    // c = a * b, for m rows of a, and many of these
    mul(c: number, b: number, a: number, rows: number, k: number, n: number, many: number) { for (let q = 0; q < many; q++, b += k * n * 4) for (let i = 0; i < rows; i++, c += n * 4, a += k * 4) loops.mul(c, b, a, a + k * 4, n * 4) },
    outer(g: number, a: number, d: number, rows: number, k: number, n: number) { for (let i = 0; i < rows; i += 4, a += k * 16, d += n * 16) loops.outer(g, a, a + k * 4, d, n * 4, k * 4) },
    tanh(y: number, x: number, n: number) { const n4 = n & ~3, f = m.HEAPF32; if (n4) loops.tanh(y, x, x + n4 * 4); for (let i = n4; i < n; i++) f[(y >> 2) + i] = Math.tanh(f[(x >> 2) + i]) },
    slope(y: number, g: number, t: number, n: number) { const n4 = n & ~3, f = m.HEAPF32; if (n4) loops.slope(y, g, t, t + n4 * 4); for (let i = n4; i < n; i++) f[(y >> 2) + i] = f[(g >> 2) + i] * (1 - f[(t >> 2) + i] ** 2) },
  }
  type Shared = ReturnType<typeof share>
  function share(id: number, rules: Rules, seeds: number[], many: number) {
    const n = Math.round(rules.birds), parts = Array.from({ length: many }, (_, w) => ({ from: Math.floor((w * seeds.length) / many), to: Math.floor(((w + 1) * seeds.length) / many), worker: new Worker(new URL("./sky-worker.ts", import.meta.url), { type: "module" }) }))
    const ask = (worker: Worker, a: Ask, move: Transferable[] = []) => new Promise<Told>((ok, no) => { worker.onmessage = (e) => ok(e.data); worker.onerror = (e) => no(new Error(e.message || "The games could not be started")); worker.postMessage(a, move) })
    let new_ = true, other: Rules | undefined, birds: Float32Array | undefined, falcons: Float32Array | undefined
    return {
      games: seeds.length, birds: seeds.length * n,
      change(to: Rules) { other = to },
      move(b: Float32Array, f: Float32Array) { birds = b; falcons = f },
      frame: async (game: number, at: number) => { const p = parts.find((q) => game < q.to)!; m.HEAPF32.set((await ask(p.worker, { game: game - p.from })).state!, at >> 2) },
      end: () => parts.forEach((p) => p.worker.terminate()),
      step: (act: number, hunt: number, caught: number, prey: number, predator: number) => Promise.all(parts.map(async ({ from, to, worker }, part) => {
        const a = act ? floats(act + from * n * 8, (to - from) * n * 2).slice() : undefined, b = act ? floats(hunt + from * 12, (to - from) * 3).slice() : undefined
        const got = await ask(worker, { ...(new_ ? { rules, seeds: seeds.slice(from, to) } : {}), other, birds: birds?.slice(from * n * 4, to * n * 4), falcons: falcons?.slice(from * 6, to * 6), prey: a, predator: b }, a && b ? [a.buffer, b.buffer] : [])
        if (act) { m.HEAPU8.set(got.caught!, caught + from * n); done(id, to - from, part, got.dives!, got.hits!) }
        m.HEAPF32.set(got.prey!, (prey >> 2) + (from * got.prey!.length) / (to - from)); m.HEAPF32.set(got.predator!, (predator >> 2) + (from * got.predator!.length) / (to - from))
      })).then(() => { new_ = false; other = birds = falcons = undefined }),
      state: (what: string, at: number) => Promise.all(parts.map(async ({ from, to, worker }) => { const v = (await ask(worker, { what })).state!; m.HEAPF32.set(v, (at >> 2) + (from * v.length) / (to - from)) })).then(() => {}),
    }
  }
  const read = (name: string) => {
    for (const from of ["/bench/", job.from]) { const x = new XMLHttpRequest(); x.open("GET", `${from}models/${name}/model.onnx`, false); x.responseType = "arraybuffer"; try { x.send() } catch { continue } if (x.status === 200) return x.response as ArrayBuffer }
  }
  // The opponents take most of the time. When there are many rows to answer, several workers do it together
  let crew: Worker[] | undefined
  const made: Ask["pilot"][] = [], free = () => {
    if (!("Suspending" in WebAssembly) || (job.copies ?? 1) > 1) return
    if (!crew) { crew = Array.from({ length: Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 2) - 2)) }, () => new Worker(new URL("./sky-worker.ts", import.meta.url), { type: "module" })); for (const w of crew) for (const p of made) w.postMessage({ pilot: p } satisfies Ask) }
    return crew
  }
  const together = (team: Worker[], who: number, x: number, rows: number, out: number, wide: number, z: number) => Promise.all(team.map((w, k) => {
    const from = Math.floor((k * rows) / team.length), to = Math.floor(((k + 1) * rows) / team.length), see = floats(x + from * wide * 4, (to - from) * wide).slice()
    return new Promise<void>((ok, no) => { w.onmessage = (e: MessageEvent<Told>) => { m.HEAPF32.set(e.data.state!, (out >> 2) + from * z); ok() }; w.onerror = (e) => no(new Error(e.message || "An opponent could not answer")); w.postMessage({ who, see } satisfies Ask, [see.buffer]) })
  })).then(() => {})
  const sky = {
    // Many games are shared between several workers, if this browser can let Python wait for them
    sky(games: number, names: Iterable<string>, values: Iterable<number>, seed: number) {
      const v = [...values], rules = Object.fromEntries([...names].map((n, k) => [n, v[k]])) as unknown as Rules, seeds = Array.from({ length: games }, (_, k) => (seed + k * 7919) % 2 ** 30)
      const many = "Suspending" in WebAssembly && (job.copies ?? 1) < 2 && games * rules.birds >= 1200 ? Math.min(6, games, Math.max(1, (navigator.hardwareConcurrency || 2) - 2)) : 1
      count.set(next, { flown: 0, dives: [], hits: [] })
      if (many > 1) skies.set(next, share(next, rules, seeds, many)); else { const all = seeds.map((s) => new Arena(rules, s)); skies.set(next, all) }
      return next++
    },
    change(id: number, names: Iterable<string>, values: Iterable<number>) { const s = skies.get(id)!, v = [...values], to = Object.fromEntries([...names].map((n, k) => [n, v[k]])) as unknown as Rules; if (Array.isArray(s)) s.forEach((a) => a.change(to)); else s.change(to) },
    // Another place for everybody, for a world whose physics is written in Python
    place(id: number, birds: number, falcons: number) { const s = skies.get(id)!; if (Array.isArray(s)) s.forEach((a, k) => a.move(floats(birds + k * a.n * 16, a.n * 4), floats(falcons + k * 24, 6))); else s.move(floats(birds, s.birds * 4).slice(), floats(falcons, s.games * 6).slice()) },
    frame(id: number, game: number, at: number) { filmed = id; const s = skies.get(id)!; if (!Array.isArray(s)) return s.frame(game, at); m.HEAPF32.set(frame(s[game]), at >> 2) },
    close(id: number) { const s = skies.get(id); if (s && !Array.isArray(s)) s.end(); skies.delete(id) },
    // Without actions it only looks. Gives a promise when Python has to wait
    step(id: number, act: number, hunt: number, caught: number, prey: number, predator: number) {
      const all = skies.get(id)!
      if (!Array.isArray(all)) return all.step(act, hunt, caught, prey, predator)
      const n = all[0].n, h = m.HEAPU8, f = m.HEAPF32
      if (act) h.fill(0, caught, caught + all.length * n)
      all.forEach((s, k) => {
        if (act) for (const i of s.step(floats(act + k * n * 8, n * 2), floats(hunt + k * 12, 3))) h[caught + k * n + i] = 1
        f.set(s.preyObs, (prey >> 2) + k * s.preyObs.length); f.set(s.predatorObs, (predator >> 2) + k * s.predatorObs.length)
      })
      if (act) done(id, all.length, 0, sums(all.map((s) => s.dives)), sums(all.map((s) => s.hits)))
    },
    state(id: number, what: string, at: number) { const all = skies.get(id)!; if (!Array.isArray(all)) return all.state(what, at); let i = at >> 2; for (const s of all) { const v = states(s, what); m.HEAPF32.set(v, i); i += v.length } },
    pilot(side: Side, name: string, at: number, size: number) {
      const names = [...Object.keys(RULES[side]), ...job.known.filter((k) => k.startsWith(`${side}/`)).map((k) => k.slice(side.length + 1))]
      let p = RULES[side][name]?.pilot, bytes: ArrayBuffer | undefined
      if (!p) { const file = size ? m.HEAPU8.slice(at, at + size).buffer : names.includes(name) ? read(`${side}/${name}`) : undefined; if (!file) return `No ${side} called ${name}. There are ${names.join(", ")}`; p = flier(new Model(file), side); bytes = file }
      const same = bytes ? { side, file: bytes } : { side, rule: name }; made.push(same); crew?.forEach((w) => w.postMessage({ pilot: same } satisfies Ask))
      return pilots.push(p) - 1
    },
    act(who: number, x: number, rows: number, out: number) { const p = pilots[who], falcon = !prey(who), wide = falcon ? 328 : 34, z = falcon ? 3 : 2, team = rows >= (falcon ? 48 : 600) ? free() : undefined; if (team && team.length > 1) return together(team, who, x, rows, out, wide, z); if (falcon) for (let i = 0; i < rows; i++) m.HEAPF32.set(p.act(floats(x + i * wide * 4, wide), 1), (out >> 2) + i * z); else m.HEAPF32.set(p.act(floats(x, rows * wide), rows), out >> 2) },
    film(info: string, at: number, size: number) { const file = m.HEAPU8.slice(at, at + size * 4); tell({ film: info, file }, [file.buffer]) },
    show(side: Side | "", info: string, at: number, size: number) { const file = size ? m.HEAPU8.slice(at, at + size) : undefined; tell({ show: side, info, file, ...facts(side) }, file ? [file.buffer] : []) },
    // What torch.save() wrote. The page keeps it, so that a training can go on another day
    saved(path: string) { const name = path.split("/").pop()!; if (name !== "last.pt" && name !== "rival.pt") return; const file = py.FS.readFile(path).slice(); tell({ saved: name, file }, [file.buffer]) },
    // The page can change the mix while it trains, if this browser lets Python wait: only then its messages arrive here
    breathe: () => ("Suspending" in WebAssembly ? unless(new Promise<void>((go) => setTimeout(go))) : undefined),
    rank: () => rank, copies: () => job.copies ?? 1,
    async agree(first: boolean, at: number, size: number, numbers: string) { const got = await agree({ w: floats(at, size).slice(), numbers: JSON.parse(numbers) }, first); m.HEAPF32.set(got.w, at >> 2); return JSON.stringify({ numbers: got.numbers, minutes: got.minutes }) },
    mixed: (side: Side) => JSON.stringify(mix[side] ?? {}),
  }
  const sides: boolean[] = [], prey = (who: number) => sides[who], first = sky.pilot
  sky.pilot = (side, name, at, size) => { const got = first(side, name, at, size); if (typeof got === "number") { sides[got] = side === "prey"; tell({ met: { side, id: name, file: size ? m.HEAPU8.slice(at, at + size) : undefined } }) } return got }
  return { ...math, ...sky, official: (side: Side) => job.panel[side === "prey" ? "predator" : "prey"].join(" "), limit: () => 0, ...gpu, name: () => gpu?.name ?? "" }
}

const START = `
import os, runpy, sys, traceback, linecache
def go(path, args):
    folder = path.rsplit("/", 1)[0]
    os.chdir(folder)
    sys.path[:0] = [folder, "${ROOT}/python"]
    sys.argv = [path, *args]
    try:
        runpy.run_path(path, run_name="__main__")
    except SystemExit as e:
        return "" if e.code in (None, 0) else str(e.code)
    except BaseException as e:
        # Only the lines that the visitor wrote. A syntax error names its own line
        rows = [f for f in traceback.extract_tb(e.__traceback__) if f.filename.startswith("${ROOT}/models")]
        text = "Traceback (most recent call last):\\n" + "".join(traceback.format_list(rows)) + "".join(traceback.format_exception_only(e))
        print(text.replace("${ROOT}/", "").rstrip(), file=sys.stderr)
        return "".join(traceback.format_exception_only(e)).strip().splitlines()[-1]
    return ""
go(path, args)`

// Python itself takes a few seconds, so the page asks for it as soon as somebody looks at the training page
const quiet = { messageCallback: () => {}, errorCallback: (t: string) => tell({ say: t, bad: true }) }
async function load() {
  const { loadPyodide } = (await import(/* @vite-ignore */ `${HOME}pyodide.mjs`)) as { loadPyodide(o: object): Promise<Python> }
  const py = await loadPyodide({ indexURL: HOME, packages: ["numpy"], messageCallback: () => {}, errorCallback: () => {} })
  for (const [path, text] of Object.entries(lib)) write(py, path.includes("/py/lab/") ? `${ROOT}/python/${path.split("/py/lab/")[1]}` : `/lib/small/${path.split("/py/")[1]}`, text)
  py.runPython("import numpy")
  return py
}
const write = (py: Python, path: string, what: string | Uint8Array) => { py.FS.mkdirTree(path.replace(/\/[^/]*$/, "")); py.FS.writeFile(path, what) }
let ready: Promise<Python> | undefined, mix: Mix = {}

const hear = async (data: Job | Between) => {
  if ("mix" in data) { mix = data.mix; for (const c of team) c.port.postMessage(data); return }
  if ("agreed" in data) { hears?.(data.agreed); return }
  if ("copy" in data) { team = [...team.filter((c) => c.k < data.k), another(data.copy, data.k)]; return } // it may take the place of one that was let go
  if ("lost" in data) { team.find((c) => c.k === data.lost)?.lost(); return }
  if ("first" in data) { line = data.first; line.onmessage = (e) => hear(e.data) }
  if ("load" in data || "first" in data) { ready ??= load(); ready.then(() => tell({ ready: true }), () => (ready = undefined)); return }
  if ("stop" in data) { halt(); for (const c of team) c.port.postMessage(data); return }
  const job = data
  rank = job.rank ?? 0
  try {
    tell({ step: "Loading Python" })
    team = team.slice(0, (job.copies ?? 1) - 1)
    const py = await unless((ready ??= load()))
    // Copies begin together. Without those that could not be started
    const there = await unless(Promise.all(team.map((c) => Promise.race([c.ready, new Promise<boolean>((no) => setTimeout(() => no(false), 15000))]))))
    team = team.filter((_, k) => there[k])
    if (!rank) job.copies = 1 + team.length
    team.forEach((c, k) => c.port.postMessage({ ...job, rank: k + 1 } satisfies Job))
    begun = performance.now()
    py.setStdout({ batched: (say: string) => tell({ say }) }); py.setStderr({ batched: (say: string) => tell({ say, bad: true }) })
    await py.loadPackagesFromImports(Object.entries(job.files).filter(([f]) => f.endsWith(".py")).map(([, t]) => t).join("\n"), quiet).catch(() => {}) // a mistake in the code shows up when it runs
    const here = `${ROOT}/models/${job.side}/${job.name}`
    for (const [f, what] of Object.entries(job.files)) write(py, `${here}/${f}`, typeof what === "string" ? what : new Uint8Array(what))
    const gpu = job.gpu ? await card(() => py._module.HEAPU8) : undefined
    if (job.gpu && !gpu) tell({ say: "Python found no graphics card it can use in this browser. It trains on the processor instead", bad: true })
    py.registerJsModule("_lab", lab(py, job, gpu))
    await py.runPythonAsync(`import sys; sys.path.insert(0, "/lib/small")`)
    tell({ step: "Training" })
    const error = (await py.runPythonAsync(START, { globals: py.toPy({ path: `${here}/${job.script}`, args: job.args }) })) as string
    let file: Uint8Array | undefined
    try { file = py.FS.readFile(`${here}/model.onnx`) } catch { /* it wrote none */ }
    tell({ over: "", error, file })
  } catch (e) { tell({ over: "", error: (e as Error).message }) }
  await Promise.all(team.map((c) => c.ended))
  tell({ gone: true })
}
addEventListener("message", (e) => hear(e.data))
