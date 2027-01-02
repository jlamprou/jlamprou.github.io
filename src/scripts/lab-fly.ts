import { $, el, says } from "./lab-draw"
import { keep, kept } from "./keep"
import type { Pilot } from "../bench/play"
// A visitor as the falcon, against any birds of the lab. They play by the rules of the benchmark like every model: one
// decision twenty times a second, [x, y, whether it dives], and one minute, as long as a match of the leaderboard

export const YOU = "_you", MINUTE = 60 // no folder on the leaderboard can have this name
export type Rival = { name: string; v?: number }
type Link = {
  here(): boolean // whether the match can be seen
  arena: HTMLElement; air: HTMLElement // the two places where one can fly
  at(x: number, y: number): [number, number] // from the window to the world
  falcon(): { x: number; y: number; wait: number }; wait(): number
  high(): boolean // whether the falcon is in the upper half of what one sees
  go(): void; again(): void; stop(): void; clip(): void
  rivals(tell: (all: Rival[]) => void): void // how other falcons do against these birds
  who(): string // the birds, and their world, for your best
}
type State = "off" | "ready" | "up" | "over"
const KEYS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, 1], KeyS: [0, -1] }
const ABOVE = 52 // pixels: a finger would hide what it points at

export function startFly(link: Link) {
  const card = $("flight"), mark = $("reticle"), root = document.documentElement, held = new Set<string>()
  let state: State = "off", x = 0, y = 0, pressed = -1e9, seen = false, score = 0, landed = 0
  const coarse = matchMedia("(pointer: coarse)")

  const pilot: Pilot = { act() {
    const f = link.falcon(), now = performance.now(), dives = now - pressed < 300 && f.wait <= 0
    if (dives) pressed = -1e9
    let dx = 0, dy = 0
    if (held.size) {
      for (const k of held) { dx += KEYS[k][0]; dy += KEYS[k][1] }
      const a = link.at(0, 0), b = link.at(dx * 1000, -dy * 1000) // the world may stand on its side
      dx = b[0] - a[0]; dy = b[1] - a[1]
    } else if (seen) { const p = link.at(x, y); dx = (p[0] - f.x) * 3.33; dy = (p[1] - f.y) * 3.33 }
    // The direction stays the same, whatever is too fast
    const most = Math.max(1, Math.abs(dx), Math.abs(dy))
    return [dx / most, dy / most, dives ? 50 : -50]
  } }

  function turn(to: State) {
    state = to
    root.classList.toggle("flying", to === "up"); root.classList.toggle("piloting", to !== "off")
    card.hidden = to === "off" || to === "up"; card.dataset.state = to; card.classList.toggle("low", to === "ready" && link.high()); card.classList.toggle("high", to === "ready" && !link.high())
    mark.hidden = to !== "up" || !seen
    if (to !== "up") held.clear()
  }
  const start = () => { if (state !== "ready") return; pressed = -1e9; turn("up"); (document.activeElement as HTMLElement | null)?.blur(); link.go() }
  const best = () => { try { return JSON.parse(kept("flown") ?? "{}") as Record<string, number> } catch { return {} } }

  function land() {
    turn("over")
    landed = performance.now()
    const all = best(), who = link.who(), was = all[who]
    if (score > (was ?? -1)) { all[who] = score; keep("flown", JSON.stringify(all)) }
    says("flight-score", String(score)); says("flight-birds", score === 1 ? "bird" : "birds")
    says("flight-best", was === undefined ? "Your first minute against these birds" : score > was ? `Your best so far. Before: ${was}` : `Your best: ${was}`)
    const mine = score
    says("flight-say", "")
    $("flight-ladder").replaceChildren()
    link.rivals((rivals) => {
      if (state !== "over") return
      const rows = [...rivals, { name: "You", v: mine, me: true }].sort((a, b) => (b.v ?? -1) - (a.v ?? -1)), most = Math.max(1, ...rows.map((r) => r.v ?? 0))
      let place = 0
      $("flight-ladder").replaceChildren(...rows.map((r) => { const li = el("li", "", "me" in r ? "me" : ""), bar = el("i"); bar.style.setProperty("--v", String((r.v ?? 0) / most)); li.append(el("span", r.v === undefined ? "" : String(++place)), el("b", r.name), bar, el("em", r.v === undefined ? "…" : String(Math.round(r.v)))); return li }))
      const known = rivals.filter((r) => r.v !== undefined) as { name: string; v: number }[], above = known.filter((r) => r.v >= mine).sort((a, b) => a.v - b.v)[0], below = known.filter((r) => r.v < mine)
      if (known.length < rivals.length) says("flight-say", "The other falcons are flying against the same birds…")
      else says("flight-say", !known.length ? "" : !above ? "Better than every falcon here." : below.length ? `Better than ${below.map((r) => r.name).join(" and ").replace(/ and (?=.* and )/g, ", ")}. Next: ${above.name}.` : `Next: ${above.name}, with ${Math.round(above.v)}.`)
    })
    setTimeout(() => { if (state === "over" && !(document.activeElement as HTMLElement)?.closest?.("dialog")) $("fly-again").focus({ preventScroll: true }) }, 900)
  }

  // ---- The pointer: a mouse leads the falcon wherever it is. A finger leads it from a little below
  const over = (e: Event) => { const t = e.target as Element; return (link.arena.contains(t) || link.air.contains(t)) && !t.closest?.("button, a, input, label, [role=slider], #hours, dialog") }
  const follow = (e: PointerEvent) => { x = e.clientX; y = e.clientY - (e.pointerType === "touch" ? ABOVE : 0); if (!seen) { seen = true; if (state === "up") mark.hidden = false } }
  const fingers = new Map<number, { x: number; y: number; t: number }>()
  addEventListener("pointermove", (e) => {
    if (state === "off" || e.pointerType === "touch" && [...fingers.keys()][0] !== e.pointerId) return
    held.clear(); follow(e)
  }, { passive: true })
  addEventListener("pointerdown", (e) => {
    if (state === "off" || !link.here() || e.button || !over(e)) return
    if (state !== "up" && !(e.target as Element).closest("canvas, .air")) return
    // Nothing else happens in the sky while somebody flies: no zoom, and nobody is picked
    e.stopPropagation()
    if (e.pointerType === "touch") { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp }); if (fingers.size === 1) follow(e) } else { e.preventDefault(); follow(e) }
    if (state === "ready") start()
    else if (state === "up" && (e.pointerType !== "touch" || fingers.size > 1)) pressed = performance.now()
  }, { capture: true })
  for (const kind of ["pointerup", "pointercancel"] as const) addEventListener(kind, (e) => {
    const was = fingers.get(e.pointerId)
    fingers.delete(e.pointerId)
    // A short tap is a dive to that place
    if (was && kind === "pointerup" && state === "up" && !fingers.size && e.timeStamp - was.t < 220 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 14) { y = e.clientY; pressed = performance.now() }
  }, { capture: true })
  for (const kind of ["click", "dblclick", "contextmenu"]) addEventListener(kind, (e) => { if (state !== "off" && over(e) && (state === "up" || (e.target as Element).closest("canvas"))) { e.stopPropagation(); e.preventDefault() } }, { capture: true })

  // ---- The keys: arrows or WASD, and the space bar dives
  addEventListener("keydown", (e) => {
    if (state !== "up" && state !== "ready" || !link.here() || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.("input, select, textarea, dialog, [role=slider], .choice")) return
    const moves = e.code in KEYS, strikes = e.key === " "
    if (!moves && !strikes) return
    if (state === "ready" && strikes && (e.target as Element).closest?.("button, a")) return // that button
    e.preventDefault()
    if (state === "ready") start()
    else if (strikes && !e.repeat) pressed = performance.now()
    if (moves) { held.add(e.code); mark.hidden = true; seen = false }
  }, { capture: true })
  addEventListener("keyup", (e) => { held.delete(e.code) })
  addEventListener("blur", () => held.clear())

  $("take-off").addEventListener("click", start)
  const calmly = (f: () => void) => () => { if (performance.now() - landed > 600) f() } // whoever was still diving does not press a button
  $("fly-again").addEventListener("click", calmly(link.again)); $("fly-clip").addEventListener("click", calmly(link.clip)); $("fly-stop").addEventListener("click", calmly(link.stop))

  return {
    pilot,
    get state() { return state },
    // A new match. Whoever flies starts when they are ready
    reset(human: boolean) { score = 0; says("flight-how", coarse.matches ? "Lead it with a finger, and tap to dive." : "Lead it with the mouse, and click to dive. Or use the arrow keys and the space bar."); turn(human ? "ready" : "off") },
    still: () => state === "ready" || state === "over",
    // Before every picture
    tick(time: number, caught: number) {
      if (state !== "up") return
      if (caught > score) { mark.classList.remove("hit"); void mark.offsetWidth; mark.classList.add("hit") }
      score = caught
      if (!mark.hidden) { mark.style.transform = `translate(${x}px, ${y}px)`; mark.style.setProperty("--ready", String(1 - Math.min(1, Math.max(0, link.falcon().wait) / link.wait()))); mark.classList.toggle("can", link.falcon().wait <= 0) }
      if (time >= MINUTE - 1e-6) land()
    },
  }
}
