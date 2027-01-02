// Going to another page of this site changes only what stands in it. The sky and the birds stay as they are:
// starting them again would keep the graphics card busy for a second or two, on every page.
import { enterPage, startSky } from "./sky"
import { startHunt } from "./hunt"
import { startHours } from "./hours"
import { startReveal } from "./reveal"
import { startGlide, stopGlide } from "./glide"
import { drawLogo, showLoading } from "./loading"

const $ = (selector: string, page: Document = document) => page.querySelector(selector)
const HEAD = 'title, link[rel="canonical"], script[type="application/ld+json"], meta:not([charset], [name="viewport"], [name="theme-color"])'
// A page that needs other files than this one, for example after an update, is loaded in full. So is the lab
const files = (page: Document) => [...page.querySelectorAll('link[rel="stylesheet"], script[src]')].map((el) => el.getAttribute("href") ?? el.getAttribute("src")).sort().join(" ")
const here = (url: URL) => url.origin === location.origin && !url.search && /^\/([\w-]+\/)*$/.test(url.pathname) && !url.pathname.startsWith("/play/lab/")

// Pages are fetched when you point at a link, and kept
const pages = new Map<string, Promise<string>>()
function read(path: string) {
  let page = pages.get(path)
  if (!page) {
    page = fetch(path).then((r) => {
      if (!r.ok || r.redirected || !r.headers.get("content-type")?.includes("html")) throw new Error(`HTTP ${r.status}`)
      return r.text()
    })
    pages.set(path, page)
    page.catch(() => pages.delete(path))
  }
  return page
}

let stay = new AbortController()
function begin() {
  stay = new AbortController()
  startReveal()
  enterPage()
  const { signal } = stay
  showLoading(startHunt(signal)).catch((e) => {
    if (signal.aborted) return
    console.error(e)
    const sorry = document.createElement("p")
    sorry.className = "sorry"
    sorry.textContent = "The birds could not be loaded. Please check your connection and reload the page."
    $("#hunt[data-full]")?.append(sorry)
  })
}

export function startPages() {
  startSky($("#flock") as HTMLCanvasElement)
  begin()
  startGlide()
  startHours()

  const own = files(document), fresh = () => Math.random().toString(36).slice(2)
  // Every entry of the history remembers how far its page was scrolled
  const places = new Map<string, number>()
  let shown = location.pathname, key: string = history.state?.key ?? fresh(), turn = 0
  history.replaceState({ ...history.state, key }, "")

  function swap(next: Document, y: number, hash: string) {
    stay.abort()
    for (const old of document.head.querySelectorAll(HEAD)) old.remove()
    document.head.append(...next.head.querySelectorAll(HEAD))
    const links = next.querySelectorAll(".top nav a")
    for (const [i, link] of document.querySelectorAll(".top nav a").entries()) {
      if (links[i]?.hasAttribute("aria-current")) link.setAttribute("aria-current", "page")
      else link.removeAttribute("aria-current")
    }
    const main = $("main", next) as HTMLElement, foot = $("footer.foot", next)
    $("footer.foot")?.remove()
    $("main")!.replaceWith(main)
    if (foot) main.after(foot)
    document.documentElement.classList.add("hop")
    stopGlide()
    scrollTo({ top: y, behavior: "instant" })
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ behavior: "instant" })
    // Screen readers and the keyboard go on from the top of the new page
    main.tabIndex = -1
    main.focus({ preventScroll: true })
    ;(window as { copyButtons?: () => void }).copyButtons?.()
    drawLogo()
    begin()
  }

  // back is the entry of the history to return to
  async function go(url: URL, back?: string) {
    const mine = ++turn
    let next: Document | undefined
    try { next = new DOMParser().parseFromString(await showLoading(read(url.pathname)), "text/html") } catch { /* the browser tries by itself, and says what is wrong */ }
    if (mine !== turn) return
    if (!next || !$("main", next) || !$("#flock", next) || $("astro-island", next) || files(next) !== own) return back ? location.reload() : location.assign(url)
    if (!back) {
      places.set(key, scrollY)
      key = fresh()
      history.scrollRestoration = "manual"
      history.pushState({ key }, "", url)
    } else key = back
    shown = url.pathname
    swap(next, back ? places.get(back) ?? 0 : 0, back ? "" : url.hash)
  }

  document.addEventListener("click", (e) => {
    const link = (e.target as Element).closest?.("a")
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target || link.hasAttribute("download")) return
    const url = new URL(link.href)
    if (!here(url) || (url.pathname === location.pathname && url.hash)) return
    e.preventDefault()
    if (url.pathname === shown) { turn++; stopGlide(); scrollTo({ top: 0, behavior: "smooth" }) } else go(url)
  })
  addEventListener("popstate", (e) => {
    const to: string | undefined = e.state?.key
    if (location.pathname === shown) { // another place on the same page
      turn++
      stopGlide()
      if (to && to !== key) { places.set(key, scrollY); key = to; if (places.has(to)) scrollTo({ top: places.get(to)!, behavior: "instant" }) }
      return
    }
    places.set(key, scrollY)
    go(new URL(location.href), to ?? fresh())
  })
  // After a reload, or on the way back from another site, the browser finds the place again
  addEventListener("pagehide", () => { history.scrollRestoration = "auto" })

  const ahead = (e: Event) => {
    const link = (e.target as Element).closest?.("a")
    if (link && !link.target && here(new URL(link.href)) && link.pathname !== shown) read(link.pathname).catch(() => {})
  }
  for (const kind of ["pointerover", "touchstart", "focusin"]) document.addEventListener(kind, ahead, { passive: true })
  // The pages of the menu are small, so they are fetched once everything else is there
  if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData)
    setTimeout(() => { for (const link of document.querySelectorAll<HTMLAnchorElement>(".top a")) if (here(new URL(link.href)) && link.pathname !== shown) read(link.pathname).catch(() => {}) }, 3000)
}
