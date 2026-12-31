import type { Side } from "../bench/play"
import { $, C, chart, dart, el, lines, mean, says, type Line } from "./lab-draw"
import { LONG, PARTS, type Flight, type Profile } from "./lab-study"
import type { Flyer } from "./lab-worker"

// Two models side by side. The questions are asked in workers (lab-study.ts), one for each side of the page
export type Known = { id: string; name: string; flyer: Flyer }
export function startModels(moments: (side: Side) => Promise<{ flock: Flyer; moments: Float32Array }>, facts: (side: Side, id: string) => { score: number; fog: number; bare: number; habits: Record<string, number> } | undefined) {
  const done = new Map<Flyer, Promise<Profile>>(), crew: (Worker | undefined)[] = []
  let job = 0
  // A worker that fails is thrown away, and the next question gets a new one
  function study(side: Side, { flyer }: Known, which: number) {
    if (!done.has(flyer)) {
      const asked = moments(side).then((real) => new Promise<Profile>((yes, no) => {
        const w = (crew[which] ??= new Worker(new URL("./lab-worker.ts", import.meta.url), { type: "module" })), id = ++job, fail = (m: string) => { w.terminate(); if (crew[which] === w) crew[which] = undefined; done.delete(flyer); no(new Error(m)) }
        w.addEventListener("message", ({ data }) => { if (data.id !== id) return; if (data.error) fail(data.error); else yes(data.profile) })
        w.addEventListener("error", () => fail("The models could not be compared"))
        w.postMessage({ id, study: { side, flyer, ...real } })
      }))
      asked.catch(() => done.delete(flyer))
      done.set(flyer, asked)
    }
    return done.get(flyer)!
  }

  const A = () => C.blue, B = () => C.ink, pc = (v: number) => `${Math.round(v * 100)}%`
  // The first place, coming from far away, where the answer is half as strong as it ever gets
  const half = (p: [number, number][]) => { const most = Math.max(...p.map((q) => q[1])); return most < 0.05 ? undefined : [...p].reverse().find((q) => q[1] >= most / 2)?.[0] }
  let ask_ = 0, playing: { id: string; f: Flight; m: number; side: Side }[] = []
  // The attack at step k: whole paths faintly, what has been flown so far strongly
  function show(k: number) {
    const on = Math.floor(k), rest = k - on
    for (const { id, f, m, side } of playing) chart(id, (g, w, h) => {
      const u = w / 2.7, X = (x: number) => w / 2 + (x - 0.1) * u, Y = (y: number) => h / 2 - y * u, hue = m ? B() : A(), flock = side === "prey" ? hue : C.soft, hawk = side === "prey" ? C.red : hue
      const trace = (p: [number, number][]) => { g.beginPath(); p.forEach(([x, y]) => g.lineTo(X(x), Y(y))); g.stroke() }
      const flown = (p: [number, number][], s: number, dead: boolean) => { const a = p[Math.min(on, p.length - 1)], b = p[Math.min(on + 1, p.length - 1)], e: [number, number] = [a[0] + (b[0] - a[0]) * rest, a[1] + (b[1] - a[1]) * rest], q = p[Math.max(0, Math.min(on, p.length - 1) - 2)]; trace([...p.slice(0, on + 1), e]); if (!dead) { g.beginPath(); dart(g, X(e[0]), Y(e[1]), on ? Math.atan2(e[1] - q[1], e[0] - q[0]) : Math.atan2(b[1] - a[1], b[0] - a[0]), s); g.fill() } }
      g.save(); g.beginPath(); g.rect(0, 0, w, h); g.clip()
      g.lineJoin = "round"
      g.lineWidth = 1.4; g.strokeStyle = flock; g.globalAlpha = 0.16; f.birds.forEach(trace); g.strokeStyle = hawk; g.lineWidth = 3; trace(f.falcon)
      g.lineWidth = 1.6; g.strokeStyle = g.fillStyle = flock; g.globalAlpha = 0.75; for (const b of f.birds) flown(b, 6, b.length <= LONG && on >= b.length - 1)
      g.globalAlpha = 1; g.lineWidth = 3; g.strokeStyle = g.fillStyle = hawk; flown(f.falcon, 11, false)
      for (const [x, y, t] of f.lost) if (t <= k) for (const [c, wd] of [[C.sheet, 6], [side === "prey" ? C.red : C.ink, 2.6]] as const) { g.strokeStyle = c; g.lineWidth = wd; g.beginPath(); g.moveTo(X(x) - 5, Y(y) - 5); g.lineTo(X(x) + 5, Y(y) + 5); g.moveTo(X(x) + 5, Y(y) - 5); g.lineTo(X(x) - 5, Y(y) + 5); g.stroke() }
      g.restore()
    })
  }
  const still = matchMedia("(prefers-reduced-motion: reduce)")
  // At most 60 pictures a second, and none while the last one stands still
  let drawn = -1, when = 0
  const animate = (now: number) => { const k = Math.min(LONG, ((now % 4200) / 1000) * 16); if (!playing.length || still.matches || k === drawn || now - when < 15) return; drawn = k; when = now; show(k) }
  return Object.assign(compare, { animate })
  async function compare(side: Side, a: Known, b: Known) {
    const mine = ++ask_, names = [a.name, a.name === b.name ? `${b.name} (B)` : b.name]
    $("both-models").classList.add("busy")
    says("models-say", "Asking both models…")
    const [pa, pb] = await Promise.all([study(side, a, 0), study(side, b, 1)]).catch((e) => { if (mine === ask_) { $("both-models").classList.remove("busy"); says("models-say", "") } throw e })
    if (mine !== ask_) return
    const pair = (get: (p: Profile) => [number, number][] | undefined): Line[] => [{ name: names[0], colour: A(), at: get(pa) ?? [] }, { name: names[1], colour: B(), at: get(pb) ?? [], dash: true }]
    const top = (get: (p: Profile) => [number, number][] | undefined) => Math.max(0.1, ...[pa, pb].flatMap((p) => (get(p) ?? []).map((q) => Math.abs(q[1])))), nice = (v: number) => { const u = 10 ** Math.floor(Math.log10(v)); return [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map((k) => k * u).find((k) => k >= v * 0.999)! }
    const plural = (s: string) => s.replace("flies", "fly").replace("does", "do").replace(/\b(react|turn|ignore|dive|aim|give|prefer)s\b/, "$1").replace("its", "their")
    const both = (f: (p: Profile) => string) => { const x = f(pa), y = f(pb); return x === y ? `Both ${plural(x)}.` : `${names[0]} ${x}. ${names[1]} ${y}.` }
    document.querySelectorAll<HTMLElement>("#view-models [data-side]").forEach((e) => (e.hidden = e.dataset.side !== side))
    // The attacks, side by side
    playing = [pa, pb].flatMap((p, m) => p.attack.flights.map((f, k) => { says(`m-attack-${k}${m ? "b" : "a"}-say`, `${names[m]}: ${f.lost.length} caught`); return { id: `m-attack-${k}${m ? "b" : "a"}`, f, m, side } }))
    show(LONG)
    says("m-attack-say", `On average over 30 attacks: ${names[0]} ${side === "prey" ? "loses" : "catches"} ${pa.attack.caught.toFixed(1)} of 12 birds, ${names[1]} ${pb.attack.caught.toFixed(1)}.`)
    says("m-attack-note", side === "prey" ? "Twelve birds fly right and Ambusher (red) attacks. Two seconds, slowed down. A cross is a bird that was caught." : "The falcon attacks twelve Selfish birds (grey) flying right. Two seconds, slowed down. A cross is a bird that was caught.")
    if (side === "prey") {
      lines("m-far", () => ({ lines: pair((p) => p.far), x: [0, 1.1], y: [0, nice(top((p) => p.far))], xs: (v) => v.toFixed(1), ys: (v) => v.toFixed(1), ticks: [0, 0.5, 1] }))
      says("m-far-say", both((p) => { const d = half(p.far!); return d ? `reacts from about ${d.toFixed(2)} away` : "hardly reacts" }))
      lines("m-pull", () => { const t = nice(top((p) => p.pull)); return { lines: pair((p) => p.pull), x: [0, 0.5], y: [-t, t], xs: (v) => v.toFixed(2), ys: (v) => (Math.abs(v) < 0.005 ? "0" : v.toFixed(1)), zero: true } })
      says("m-pull-say", both((p) => { const v = mean(p.pull!.map((q) => q[1])); return v > 0.08 ? "turns towards it" : v < -0.08 ? "turns away from it" : "mostly ignores it" }))
      lines("m-copy", () => { const t = nice(top((p) => p.copy)); return { lines: pair((p) => p.copy), x: [0, 180], y: [-t, t], xs: (v) => `${Math.round(v)}°`, ys: (v) => (Math.abs(v) < 0.005 ? "0" : v.toFixed(1)), zero: true } })
      says("m-copy-say", both((p) => { const v = mean(p.copy!.slice(3, 13).map((q) => q[1])); return v > 0.1 ? "turns the same way" : v < -0.1 ? "turns the other way" : "does not copy it" }))
    } else {
      lines("m-dive", () => ({ lines: pair((p) => p.dive), x: [0, 0.75], y: [0, 1], xs: (v) => v.toFixed(2), ys: pc, ticks: [0, 0.25, 0.5, 0.75] }))
      says("m-dive-say", both((p) => { const d = half(p.dive!); return !d ? "hardly ever dives" : d >= p.dive!.at(-1)![0] ? "dives from any distance" : `dives from about ${d.toFixed(2)} away` }))
      lines("m-lead", () => { const t = nice(Math.max(20, top((p) => p.lead))); return { lines: pair((p) => p.lead), x: [0, 1], y: [-t, t], xs: (v) => v.toFixed(1), ys: (v) => `${Math.round(v)}°`, zero: true } })
      says("m-lead-say", both((p) => { const v = mean(p.lead!.slice(3, 12).map((q) => q[1])); return v > 4 ? `aims ${Math.round(v)}° ahead` : v < -4 ? `aims ${Math.round(-v)}° behind` : "flies straight at it" }))
      lines("m-rank", () => ({ lines: pair((p) => p.rank), x: [1, 24], y: [0, Math.min(1, nice(top((p) => p.rank)))], xs: (v) => String(Math.round(v)), ys: pc, ticks: [1, 6, 12, 18, 24] }))
      says("m-rank-say", both((p) => `gives ${pc(p.rank![0][1])} of its attention to the first`))
    }
    const rows = (id: string, all: [string, number | undefined, number | undefined, (v: number) => string][], whole?: number) => {
      $(id).replaceChildren(...all.map(([name, x, y, show]) => {
        const li = el("li"), most = whole ?? (show === pc ? 1 : Math.max(1e-6, x ?? 0, y ?? 0)), bars = el("div")
        for (const [v, c] of [[x, "a"], [y, "b"]] as const) { const r = el("div", "", c), i = el("i"); i.style.setProperty("--v", String((v ?? 0) / most)); r.append(i, el("b", v === undefined ? "–" : show(v))); bars.append(r) }
        li.append(el("span", name), bars)
        return li
      }))
    }
    const sa = pa.matters.reduce((x, y) => x + y, 0) || 1, sb = pb.matters.reduce((x, y) => x + y, 0) || 1
    rows("m-matters", PARTS[side].map((p, k) => [p.name, pa.matters[k] / sa, pb.matters[k] / sb, pc]), 1)
    const fa = facts(side, a.id), fb = facts(side, b.id), num = (v: number) => v.toFixed(1)
    const lands = (f: typeof fa) => (f?.habits.dives ? f.habits.hits / f.habits.dives : undefined)
    // Two sides of one table: the better one is bold
    const tape: [string, number | undefined, number | undefined, (v: number) => string, number][] = [["Birds caught a minute", fa?.score, fb?.score, num, side === "prey" ? -1 : 1], ["In fog", fa?.fog, fb?.fog, num, side === "prey" ? -1 : 1], ["Without shelter", fa?.bare, fb?.bare, num, side === "prey" ? -1 : 1], ["Dives that catch", lands(fa), lands(fb), pc, side === "prey" ? -1 : 1], ["Birds in tight groups", fa?.habits.tight, fb?.habits.tight, pc, 0], ["Flying the same way", fa?.habits.alignment, fb?.habits.alignment, pc, 0]]
    $("m-results").replaceChildren(...tape.map(([name, x, y, show, good]) => {
      const li = el("li"), most = show === pc ? 1 : Math.max(1e-6, x ?? 0, y ?? 0), part = (v: number | undefined, o: number | undefined, cls: string) => { const b = el("b", v === undefined ? "–" : show(v), good && v !== undefined && o !== undefined && (v - o) * good > 0 ? "best" : ""), i = el("i", "", cls); i.style.setProperty("--v", String((v ?? 0) / most)); return [b, i] }
      const [ta, ba] = part(x, y, "a"), [tb, bb] = part(y, x, "b")
      li.append(ta, ba, el("span", name), bb, tb)
      return li
    }))
    says("models-say", "")
    $("both-models").classList.remove("busy")
  }
}
