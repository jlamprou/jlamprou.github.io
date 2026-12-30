// The logo in the header draws itself when you point at it, and keeps doing so while the game or the next
// page is loading. A drawing that has started is always finished.

const root = document.documentElement, logo = document.querySelector(".top .name, .lab-top .home")
const still = matchMedia("(prefers-reduced-motion: reduce)")

export const drawLogo = () => { if (!still.matches) logo?.classList.add("drawing") }
logo?.addEventListener("pointerenter", drawLogo)
logo?.addEventListener("animationend", (e) => { if ((e as AnimationEvent).animationName === "fill-again") logo.classList.remove("drawing") })

// Once the line has run out, the logo is drawn one last time
function finish() {
  if (!root.classList.contains("loading")) return
  if (!logo || still.matches) return root.classList.remove("loading")
  logo.addEventListener("animationiteration", () => { root.classList.remove("loading"); drawLogo() }, { once: true })
}

// Quick work shows nothing
export async function showLoading<T>(job: Promise<T>) {
  const timer = setTimeout(() => root.classList.add("loading"), 250)
  try { return await job } finally { clearTimeout(timer); finish() }
}

let leaving = 0
addEventListener("click", (e) => {
  const link = (e.target as Element).closest?.("a")
  if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target || link.hasAttribute("download")) return
  if (link.origin !== location.origin || (link.pathname === location.pathname && link.hash)) return
  leaving = window.setTimeout(() => root.classList.add("loading"), 250)
})
// Coming back with the back button shows the page as it was left
addEventListener("pageshow", (e) => { if (e.persisted) { clearTimeout(leaving); root.classList.remove("loading") } })
