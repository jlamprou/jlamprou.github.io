import { paintSky, type Host, type Memory, type View, type World } from "./sky-paint"
import { handStamper, Stamps } from "./stamps"
// The painter of the sky at work in the background. Whatever the graphics card is busy with, the page never waits for it

// The birds of one picture: the list, and the sheet they are on if it is a new one
export type Birds = Pick<Stamps, "count" | "width" | "height" | "veil" | "gold" | "corner" | "span" | "pose"> & { data: Float32Array<ArrayBuffer>; sheet?: ImageBitmap }
export type Ask = { canvas?: OffscreenCanvas; world?: Partial<World>; memory?: Memory; birds?: Birds; none?: boolean
  still?: boolean // the sky without birds, as a picture
  early?: boolean } // whether the birds are needed as pictures too, because the sky cannot be drawn yet
export type Told = {
  able?: boolean; staged?: View; told?: View; none?: true; ready?: true; lost?: true; hold?: boolean; sharp?: number; picture?: Parameters<Host["picture"]>[0]
  birds?: ImageBitmap // painted early
  still?: ImageBitmap | null
  back?: Float32Array<ArrayBuffer> // a list of birds that has been drawn, to be filled again
}
const tell = postMessage as (m: Told, move?: Transferable[]) => void
const stamps = new Stamps()
let painter: ReturnType<typeof paintSky> | undefined, next: Birds | undefined, paused = false, rise = 0
const sheet = new OffscreenCanvas(1, 1), paint = handStamper(sheet, true)
let early = false, painted = false, waiting = false
const nobody = new Stamps()

// The newest birds are the ones to draw
function take() {
  if (!next) return false
  const { data, sheet, ...rest } = next
  next = undefined
  Object.assign(stamps, rest)
  stamps.data.set(data.subarray(0, rest.count * 12))
  stamps.version++
  if (sheet) { (stamps.sheet as ImageBitmap).close?.(); stamps.sheet = sheet; stamps.drawn++ }
  tell({ back: data }, [data.buffer])
  return true
}
// For the sky, birds that have been painted early are new as well
function fly() {
  const fresh = take() || painted
  painted = false
  return fresh
}
const host: Host = {
  // While the sky stands still, there must be no birds in it: they would hang there
  get stamps() { return early && waiting ? nobody : stamps },
  fly: undefined, hold: (job) => { waiting = !!job; tell({ hold: waiting }) },
  staged: (view) => tell({ staged: view }), told: (view) => { rise = view.rise; tell({ told: view }) }, none: () => tell({ none: true }), ready: () => tell({ ready: true }), lost: () => tell({ lost: true }),
  sharp: (sharp) => tell({ sharp }), picture: (picture) => tell({ picture }),
}
addEventListener("message", ({ data: { canvas, world, memory, birds, none, still, early: also } }: MessageEvent<Ask>) => {
  if (canvas) { paused = world!.paused!; painter = paintSky(canvas, world as World, host, memory!) } else if (world) { paused = world.paused ?? paused; painter!.change(world) }
  early = also ?? early
  if (still) void Promise.resolve(painter?.still()).catch(() => undefined).then((got) => tell({ still: got ?? null }, got ? [got] : []))
  if (none) host.fly = undefined // nobody flies: the sky goes on by itself
  if (birds) {
    // A sheet must not get lost when newer birds come before these are drawn
    if (next) { birds.sheet ??= next.sheet; tell({ back: next.data }, [next.data.buffer]) }
    next = birds
    host.fly = fly
    // The page shows them. Given the canvas itself, Firefox sometimes waits ten seconds for its next picture
    if (early) {
      painted = take()
      paint(stamps, rise)
      const picture = sheet.transferToImageBitmap()
      tell({ birds: picture }, [picture])
    }
    if (paused) { fly(); painter!.wake() }
  }
})
tell({ able: !!new OffscreenCanvas(1, 1).getContext("webgl2") })
