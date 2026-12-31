import type { Job, Mix, News } from "./py-worker"
// Python in the background. One is made ready before anybody asks for it, so that a training begins at once
// How many copies of a training run at once: one for each core, with room left for this page and the rest of the computer
export function cores() {
  const n = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile: boolean } }, small = n.userAgentData?.mobile || /Mobi|Android/.test(n.userAgent)
  return "Suspending" in WebAssembly ? Math.max(1, Math.min((n.hardwareConcurrency || 4) - 2, small ? 3 : 6, n.deviceMemory && n.deviceMemory < 8 ? n.deviceMemory / 2 : 6)) : 1
}
export type Going = { stop(now?: boolean): void; mix(shares: Mix): void }
type Crew = ReturnType<typeof make>
let spare: Crew | undefined
// The first copy talks to the page, and to the others through a line of their own
function make() {
  const one = () => new Worker(new URL("./py-worker.ts", import.meta.url), { type: "module" }), first = one(), others: Worker[] = []
  first.postMessage({ load: true })
  return {
    first,
    grow(copies: number) {
      while (others.length < copies - 1) {
        const w = one(), k = others.push(w), { port1, port2 } = new MessageChannel()
        w.onerror = () => first.postMessage({ lost: k })
        first.postMessage({ copy: port1, k }, [port1]); w.postMessage({ first: port2 }, [port2])
      }
    },
    end(from = 0) { others.splice(Math.max(0, from - 1)).forEach((w) => w.terminate()); if (!from) first.terminate() },
  }
}
export function ready(copies: number) {
  if (!spare && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
  spare ??= make(); spare.end(copies); spare.grow(copies)
}
export const rest = () => { spare?.end(); spare = undefined }
addEventListener("pagehide", rest)
export function run(job: Job, hear: (n: News) => void): Going {
  const crew = spare ?? make(), files = Object.values(job.files).filter((f): f is ArrayBuffer => typeof f !== "string").map((f) => f.slice(0))
  spare = undefined
  let on = true, late = 0
  crew.end(job.copies ?? 1); crew.grow(job.copies ?? 1)
  const over = () => { on = false; clearTimeout(late); late = window.setTimeout(() => crew.end(), 6000) } // for those who do not listen
  crew.first.onerror = (e) => { crew.end(); if (on) { on = false; hear({ over: "", error: e.message || "Python could not be started" }) } }
  crew.first.onmessage = ({ data }: MessageEvent<News | { ready: true } | { gone: true }>) => {
    if ("gone" in data) { clearTimeout(late); crew.end(); return }
    if (!on || "ready" in data) return
    if (data.over !== undefined) over()
    hear(data)
  }
  // What it is given is copied, because the page still needs its own
  let k = 0
  crew.first.postMessage({ ...job, files: Object.fromEntries(Object.entries(job.files).map(([n, f]) => [n, typeof f === "string" ? f : files[k++]])) } satisfies Job, files)
  return {
    // now: the page is left. A browser can crash when it has to clear away many of them by itself
    stop(now) { if (now) { on = false; crew.end(); return } if (!on) return; if (!("Suspending" in WebAssembly)) { on = false; crew.end(); return } over(); crew.first.postMessage({ stop: true }) }, // a Python that cannot wait does not hear it either
    mix(shares) { if (on) crew.first.postMessage({ mix: shares }) },
  }
}
