// Content arrives as you scroll to it. Only what is still below the screen is hidden, and only by this
// script, so without it (or with reduced motion) every page is simply there.

const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)"
type Play = (el: HTMLElement, delay: number) => void

const move = (el: Element, from: Keyframe, delay: number, duration = 650, pseudoElement?: string) =>
  el.animate([from, {}], { duration, delay, easing: EASE, fill: "backwards", pseudoElement })

const rise: Play = (el, delay) => move(el, { opacity: 0, transform: "translateY(1.6rem)" }, delay)

// Numbers count up to the value that is written in the page
function count(el: HTMLElement, delay: number, duration: number) {
  const text = el.textContent!, value = parseFloat(text), digits = text.match(/\.(\d+)/)?.[1].length ?? 0
  const unit = text.replace(/^[\d.]+/, ""), start = performance.now() + delay
  const tick = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / duration))
    el.textContent = t === 1 ? text : (value * (1 - (1 - t) ** 3)).toFixed(digits) + unit
    if (t < 1) requestAnimationFrame(tick)
  }
  tick(performance.now())
}

const plays: [string, Play][] = [
  // Section headings: the icon pops, then the line runs across the page
  [".heading", (el, delay) => {
    move(el, { opacity: 0 }, delay, 400)
    move(el.querySelector(".badge")!, { transform: "scale(0.4) rotate(-25deg)" }, delay, 600)
    move(el.querySelector(".rule")!, { transform: "scaleX(0)" }, delay + 150, 900)
  }],
  // Experience: each step pops in and the line grows down to the next one
  [".timeline > li", (el, delay) => {
    rise(el, delay)
    move(el.querySelector(".badge")!, { transform: "scale(0.4)" }, delay + 100, 600)
    move(el, { transform: "scaleY(0)" }, delay + 350, 900, "::before")
  }],
  // White-Basilisk against StarCoder2: the bars race once their card is there
  [".bars .score", (el) => {
    move(el.querySelector(".bar")!, { transform: "scaleX(0)" }, 450, 1300)
    count(el.querySelector("b")!, 450, 1300)
  }],
  [".lead .big", (el, delay) => { rise(el, delay); count(el, delay + 200, 1300) }],
  [".about .face", (el, delay) => move(el, { opacity: 0, transform: "scale(0.85)" }, delay, 800)],
  [".rows > li, .panel:not(.rows, .timeline .panel, #hunt .panel)", rise],
]

export function startReveal() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const waiting = new Map<Element, Play>()
  for (const [selector, play] of plays)
    for (const el of document.querySelectorAll<HTMLElement>(selector))
      if (el.getBoundingClientRect().top > innerHeight) { waiting.set(el, play); el.style.opacity = "0" }

  const show = (el: Element, delay?: number) => {
    const play = waiting.get(el)
    if (!play) return
    waiting.delete(el)
    watch.unobserve(el)
    ;(el as HTMLElement).style.opacity = ""
    if (delay !== undefined) play(el as HTMLElement, delay)
  }
  const watch = new IntersectionObserver((entries) => {
    // Neighbours that appear together follow each other
    const before = new Map<Element | null, number>()
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue
      const i = before.get(target.parentElement) ?? 0
      before.set(target.parentElement, i + 1)
      show(target, Math.min(i, 6) * 90)
    }
  }, { rootMargin: "0px 0px -40px" })
  for (const el of waiting.keys()) watch.observe(el)
  addEventListener("beforeprint", () => { for (const el of [...waiting.keys()]) show(el) })
}
