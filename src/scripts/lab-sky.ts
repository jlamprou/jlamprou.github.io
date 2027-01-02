import { $, C } from "./lab-draw"
import { daylight } from "./daylight"
import { Feathers, fit, spot, type Moment, type Place } from "./lab-feathers"
import { startHours } from "./hours"
import { ink, paper, type Sheet } from "./lab-paper"
import { photo, rest, scenery, startSky } from "./sky"
import { handStamper } from "./stamps"
// The same match in the sky of the website. The lab is a drawing on grid paper: the sheet lifts off the page, paint
// spreads over it from the falcon, and where it dries there is the sky, with real birds in the places of the drawn ones.
// Nobody stops flying meanwhile. On the way back the paint goes the way it came, and the sheet returns to its place

export type Link = {
  moment(): Moment
  paper(): { place: Place; edge: Sheet["edge"]; fine: number } // where the drawing is on the screen now
  mine(): boolean // whether a person flies
  left(on: boolean): void // the page is covered, or about to be seen again
}
const root = document.documentElement, quiet = matchMedia("(prefers-reduced-motion: reduce)")
const soft = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t) }, mix = (a: number, b: number, t: number) => a + (b - a) * t
// The colours that the page has on the rest of the site. The lab has its own, so they are taken from the root
const PAGE = ["bg", "ink", "soft", "line", "tint", "foot"]
// What to paint with: the sky's own colours, and a darker one for the edges
export const paints = () => { const look = scenery.look ?? daylight.sky, dark = daylight.dark(); return dark ? { paint: look.mid.map((v, i) => mix(v, look.sun[i], 0.35)), deep: look.sun.map((v, i) => mix(v, look.mid[i], 0.3)) } : { paint: look.mid.map((v, i) => mix(v, look.far[i], 0.35)), deep: look.far.map((v, i) => mix(v, look.near[i], 0.35)) } }
export const between = (a: Place, b: Place, t: number): Place => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), u: a.u * (b.u / a.u) ** t, turn: mix(a.turn, b.turn, t) })

export function startAir(link: Link) {
  const air = $("air"), sheet = $<HTMLCanvasElement>("air-paper"), pen = $<HTMLCanvasElement>("air-ink"), feathers = new Feathers(scenery.stamps), g = pen.getContext("2d")!
  let on = false, busy = false, begun = false, way = 0, last = 0, draw: ReturnType<typeof paper>, alone: ReturnType<typeof handStamper> | undefined
  let home: ReturnType<Link["paper"]> | undefined // while the sheet is on its way
  const size = () => ({ w: air.clientWidth, h: air.clientHeight }), ratio = () => Math.min(2, devicePixelRatio || 1)
  // Below the bar with the buttons, and above what stands at the bottom of a phone
  const inSky = () => { const { w, h } = size(), m = link.moment(); return fit(w, h, m, $("air-top").offsetHeight + 8, innerWidth <= 760 ? 84 : 22) }
  const place = () => (home ? between(home.place, inSky(), soft(way / 0.45)) : inSky())

  function dress() { for (const name of PAGE) air.style.setProperty(`--${name}`, root.style.getPropertyValue(`--${name}`)) }
  // The birds are part of the sky's picture, which asks for them whenever it is drawn
  function fly(now: number) {
    const { w, h } = size(), r = ratio(), at = place(), dt = Math.min(0.1, (now - last) / 1000)
    last = now
    feathers.draw(link.moment(), { x: at.x * r, y: at.y * r, u: at.u * r, turn: at.turn }, { width: Math.round(w * r), height: Math.round(h * r), ratio: r, now, dt, look: scenery.look, dark: daylight.dark(), light: scenery.light, mine: link.mine() })
    return true
  }
  // It is made as soon as somebody reaches for the button
  let there: Promise<void> | undefined
  const begin = () => (there ??= new Promise<void>((done) => {
    begun = scenery.game = scenery.fixed = true
    scenery.fly = fly
    scenery.alone = () => { scenery.fly = undefined; alone = handStamper($<HTMLCanvasElement>("birds"), false); $("birds").classList.add("on"); air.classList.add("plain"); done() }
    dress()
    document.addEventListener("daylight", dress)
    new MutationObserver(() => setTimeout(dress)).observe(root, { attributeFilter: ["class"] })
    startHours()
    startSky($<HTMLCanvasElement>("air-sky"))
    draw = paper(sheet)
    const look = () => (scenery.shown ? done() : setTimeout(look, 30))
    look()
  }))

  const SPAN = 2300, BACK = 1600, TOP = 0.86 // on the way back it begins where the paint begins to move
  // way goes from 0, on the page, to 1, in the sky. First the sheet comes up, and then the paint runs
  function paint() {
    const { w, h } = size(), r = Math.min(ratio(), Math.sqrt(4e6 / (w * h))), m = link.moment(), at = place(), up = soft(way / 0.45), px = (p: Place): Place => ({ x: p.x * r, y: p.y * r, u: p.u * r, turn: p.turn })
    const edge = home!.edge.map((v, k) => mix(v, [-2, -2, w + 2, h + 2][k], up) * r) as Sheet["edge"]
    const s: Sheet = { width: w * r, height: h * r, ratio: r, edge, place: px(at), world: [m.width, m.height], fine: home!.fine, lift: Math.sin(Math.PI * Math.min(1, up)) * 0.9 + 0.1 * +(up > 0 && up < 1), spread: up, front: Math.max(0, (way - 0.24) / 0.76), from: spot(px(at), from[0], from[1]), ...paints() }
    draw!(s, C)
    // Around the sheet there is still the page
    const inset = up < 1 ? `inset(${[edge[1], w * r - edge[2], h * r - edge[3], edge[0]].map((v) => `${Math.max(0, v / r).toFixed(1)}px`).join(" ")})` : ""
    for (const id of ["air-sky", "birds"]) $(id).style.clipPath = inset
    if (pen.width !== Math.round(w * r)) pen.width = Math.round(w * r)
    if (pen.height !== Math.round(h * r)) pen.height = Math.round(h * r)
    g.clearRect(0, 0, pen.width, pen.height)
    ink(g, m, px(at), C, r, s, link.mine())
  }
  let from: [number, number] = [0, 0] // where the falcon was when the paint began to run

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), picture = () => new Promise<number>((r) => requestAnimationFrame(r))
  async function go(up: boolean) {
    if (!draw || quiet.matches) {
      if (!up) link.left(false)
      air.classList.toggle("on", up)
      await wait(260)
      if (up) link.left(true)
      return
    }
    const m = link.moment(), began = await picture()
    from = [m.falcon.x, m.falcon.y]
    way = up ? 0 : TOP
    home = link.paper()
    paint()
    air.classList.add("turning")
    if (up) air.classList.add("on")
    else { link.left(false); home = link.paper() }
    for (let now = began; ; now = await picture()) {
      const t = Math.min(1, (now - began) / (up ? SPAN : BACK))
      way = up ? t : TOP * (1 - t)
      if (!up) { home = link.paper(); const f = link.moment().falcon; from = [f.x, f.y] } // the page may have moved, and the falcon takes the paint with it
      paint()
      if (up && t > 0.8) air.classList.add("there")
      if (t === 1) break
    }
    home = undefined
    way = up ? 1 : 0
    if (up) link.left(true); else { await picture(); air.classList.remove("on") }
    air.classList.remove("turning")
    g.clearRect(0, 0, pen.width, pen.height)
  }
  async function open() {
    if (on || busy) return
    busy = true
    last = performance.now()
    await begin()
    scenery.fly = alone ? undefined : fly
    rest(false)
    // One picture with the birds in it before anything can be seen
    await wait(alone ? 0 : 120)
    on = true
    await go(true)
    air.classList.add("there")
    busy = false
  }
  async function close() {
    if (!on || busy) return
    busy = true
    air.classList.remove("there")
    await go(false)
    on = busy = false
    rest(true)
  }
  return {
    // Ready, but at rest until it is wanted
    begin() { const first = !begun, done = begin(); if (first) void done.then(() => { if (!on && !busy) rest(true) }); return done },
    open, close, place,
    get on() { return on }, get busy() { return busy },
    // Without a painted sky the birds have a canvas of their own
    frame(now: number) { if (alone && on) { fly(now); alone(scenery.stamps) } },
    photo: () => photo(),
  }
}
export type Air = ReturnType<typeof startAir>
