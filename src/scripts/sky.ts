import { keep, kept } from "./keep"
import type { Ask, Birds, Told } from "./sky-back"
import { daylight } from "./daylight"
import type { Host, Memory, View, World } from "./sky-paint"
import { Stamps, VALUES } from "./stamps"
// The sky behind every page, seen from the page: it tells the painter (sky-paint.ts) what happens here, and the birds what
// the painter has done. The painter works in the background (sky-back.ts), or here in browsers that cannot do that.

// What the birds need to know to be part of this scene is in View. The other way round, stamps is what the sky has to draw
// of them, and fly asks them for something new. If there is no sky to draw them on, stage says so, and alone sends them off by themselves
export const scenery: {
  look?: View["look"]; light: [number, number]; rise: number; shown?: boolean; game?: boolean; building?: Promise<void>
  fixed?: boolean // it has nothing to do with how far the page is scrolled
  stamps: Stamps; stage: Promise<boolean>; fly?: (now: number) => boolean; alone?: () => void
} = { light: [0.74, 0.76], rise: 0, stamps: new Stamps(), stage: Promise.resolve(false) }

// For birds that have changed while nothing moves
export let awake = () => {}
let tell = (_: Partial<World>) => {}
// The sky as it is now, without its birds
export let photo = (): Promise<ImageBitmap | undefined> => Promise.resolve(undefined)
// For a page that only shows its sky now and then
let resting = false
const hidden = () => document.hidden || resting
export const rest = (on: boolean) => { resting = on; tell({ hidden: hidden() }) }

const session = (key: string) => { try { return sessionStorage.getItem(key) } catch { return null } }
const remember = (key: string, value: string) => { try { sessionStorage.setItem(key, value) } catch { /* the next page finds out by itself */ } }
function memory(): Memory {
  let last: { clock: number; when: number } | null = null
  try { last = JSON.parse(session("sky") ?? "null") } catch { /* a new one */ }
  return { sharp: Math.min(1, Math.max(0.3, +(session("sharp") ?? 1) || 1)), clock: last ? last.clock + (Date.now() - last.when) / 1000 : undefined }
}

const root = document.documentElement, quiet = matchMedia("(prefers-reduced-motion: reduce)")
export const paused = () => (kept("motion") ? kept("motion") === "off" : quiet.matches)
const label = () => { const button = document.getElementById("motion"); if (button) button.textContent = paused() ? "Play background" : "Pause background" }
quiet.addEventListener("change", label)
// For every page that is opened, also when the sky was there already
export function enterPage() {
  scenery.game = !!document.querySelector("#hunt[data-full]")
  // The button works for the birds too, even where the sky cannot be drawn
  const button = document.getElementById("motion")
  if (button) {
    button.hidden = false
    button.addEventListener("click", () => { keep("motion", paused() ? "on" : "off"); label(); tell({ paused: paused() }) })
  }
  label()
  tell({ paused: paused(), game: scenery.game })
}

const now = () => ({ dark: daylight.dark(), sky: daylight.sky, moment: daylight.moment() })
const length = () => (scenery.fixed ? 0 : root.scrollHeight - innerHeight), scrolled = () => (scenery.fixed ? 0 : scrollY)
function size(canvas: HTMLCanvasElement) { return { width: canvas.clientWidth, height: canvas.clientHeight, ratio: devicePixelRatio, screen: innerHeight, aspect: innerWidth / innerHeight } }
// Everything the painter knows about the page, and every change of it
function follow(canvas: () => HTMLCanvasElement, change: (next: Partial<World>) => void): World {
  addEventListener("resize", () => change({ ...size(canvas()), down: length() }))
  addEventListener("scroll", () => change({ scroll: scrolled() }), { passive: true })
  document.addEventListener("visibilitychange", () => change({ hidden: hidden() }))
  quiet.addEventListener("change", () => change({ paused: paused() }))
  new MutationObserver(() => change(now())).observe(root, { attributeFilter: ["class"] })
  document.addEventListener("daylight", () => change(now()))
  // The length of the page is only read when it changes: reading it makes the browser lay out the page
  const long = new ResizeObserver(() => change({ down: length() }))
  long.observe(root)
  long.observe(document.body)
  tell = change
  return { ...size(canvas()), scroll: scrolled(), down: length(), paused: paused(), hidden: hidden(), game: !!scenery.game, ...now() }
}

export function startSky(place: HTMLCanvasElement) {
  let staged = (_: boolean) => {}
  scenery.stage = new Promise((done) => { staged = done })
  const canvas = place.cloneNode() as HTMLCanvasElement, seen = () => (canvas.isConnected ? canvas : place)
  const told = ({ look, light, rise }: View) => { scenery.look = look; scenery.light = light; scenery.rise = rise }
  const shared = {
    told, staged: (view: View) => { told(view); staged(true) },
    none() { scenery.stage = Promise.resolve(false); staged(false); scenery.shown = true; scenery.alone?.() },
    // The page waits for every canvas in it, so the sky only takes its place once it can be drawn
    ready() {
      if (!canvas.isConnected) { place.replaceWith(canvas); void canvas.offsetWidth }
      canvas.classList.add("on")
      scenery.shown = true
      setTimeout(() => root.style.setProperty("--sky", "none"), 1500)
    },
    lost: () => canvas.classList.remove("on"),
    sharp: (value: number) => remember("sharp", String(value)),
    picture: (last: object) => remember("sky", JSON.stringify(last)),
  }
  // Here, in the page
  async function here() {
    const { paintSky } = await import("./sky-paint")
    const host: Host = {
      ...shared, stamps: scenery.stamps, get fly() { return scenery.fly }, hold: (job) => { scenery.building = job },
    }
    const painter = paintSky(canvas, follow(seen, (next) => painter.change(next)), host, memory())
    awake = painter.wake
    photo = async () => painter.still()
  }
  if (!place.transferControlToOffscreen) return void here()

  const painter = new Worker(new URL("./sky-back.ts", import.meta.url), { type: "module" }), ask = (m: Ask, move: Transferable[] = []) => painter.postMessage(m, move)
  const { stamps } = scenery
  // Lists that have been drawn come back to be filled again. With two on their way there is no need for more
  const lists = [1, 2].map(() => new Float32Array(stamps.data.length))
  let drawn = 0, flying = false, frame = 0, late = false, early: HTMLCanvasElement | undefined, shown: HTMLCanvasElement | undefined
  function send() {
    const data = lists.pop()
    late = !data // it follows as soon as a list is back
    if (!data) return
    data.set(stamps.data.subarray(0, stamps.count * VALUES))
    const { count, width, height, veil, gold, corner, span, pose } = stamps, birds: Birds = { count, width, height, veil, gold, corner, span, pose, data }, move: Transferable[] = [data.buffer]
    if (drawn !== stamps.drawn) {
      drawn = stamps.drawn
      const sheet = stamps.sheet as HTMLCanvasElement, copy = new OffscreenCanvas(sheet.width, sheet.height)
      copy.getContext("2d", { willReadFrequently: !!early })!.drawImage(sheet, 0, 0)
      move.push(birds.sheet = copy.transferToImageBitmap())
    }
    ask({ birds }, move)
  }
  function loop(now: number) {
    frame = requestAnimationFrame(loop)
    if (flying && !scenery.fly) ask({ none: true })
    flying = !!scenery.fly
    if (lists.length && scenery.fly?.(now)) send()
  }
  // Firefox goes on preparing the land further down after the first picture, and draws nothing else meanwhile. The birds need
  // not wait for that: they start on a canvas of their own that does without the graphics card, and then join the sky
  function first() {
    const birds = document.getElementById("birds") as HTMLCanvasElement
    shown?.remove()
    shown = early = birds.cloneNode() as HTMLCanvasElement
    birds.after(early)
    ;(stamps.sheet as HTMLCanvasElement).getContext("2d", { willReadFrequently: true })
    ask({ early: true })
  }
  function show(picture: ImageBitmap) {
    if (!shown) return picture.close()
    if (shown.width !== picture.width || shown.height !== picture.height) { shown.width = picture.width; shown.height = picture.height }
    shown.getContext("bitmaprenderer")!.transferFromImageBitmap(picture)
  }
  // For a moment they are in both pictures, in the same places, while the first one fades away
  function join() {
    early?.classList.remove("on")
    early = undefined
    setTimeout(() => {
      if (early) return // again already, after a graphics reset
      shown?.remove()
      shown = undefined
      ask({ early: false })
    }, 700)
  }
  const roll = () => {
    const on = (!paused() || !!scenery.game) && !hidden()
    if (on && !frame) frame = requestAnimationFrame(loop)
    else if (!on) { cancelAnimationFrame(frame); frame = 0 }
  }
  let wanted: ((picture?: ImageBitmap) => void)[] = []
  const pictured = () => new Promise<ImageBitmap | undefined>((done) => { wanted.push(done); ask({ still: true }) })
  painter.onmessage = ({ data }: MessageEvent<Told>) => {
    if (data.back) {
      lists.push(data.back)
      if (late) send()
    }
    else if (data.birds) show(data.birds)
    else if (data.still !== undefined) wanted.shift()?.(data.still ?? undefined)
    else if (data.told) told(data.told)
    else if (data.able) {
      const off = canvas.transferControlToOffscreen()
      ask({ canvas: off, world: follow(seen, (next) => { ask({ world: next }); roll() }), memory: memory() }, [off])
      awake = send
      photo = pictured
      roll()
    } else if (data.able === false) { painter.terminate(); here() }
    else if (data.staged) { shared.staged(data.staged); early?.classList.add("on") }
    else if (data.none) { cancelAnimationFrame(frame); frame = -1; shown?.remove(); shown = early = undefined; shared.none() }
    else if (data.ready) shared.ready()
    else if (data.lost) shared.lost()
    else if (data.hold) first()
    else if (data.hold === false) join()
    else if (data.sharp) shared.sharp(data.sharp)
    else if (data.picture) shared.picture(data.picture)
  }
  // It could not even be loaded
  painter.onerror = (e) => { if (awake === send) return; e.preventDefault(); painter.terminate(); here() }
}
