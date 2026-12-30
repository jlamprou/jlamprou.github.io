// A mouse wheel turns in clicks, and each one is a push of its own. Here they become one movement: the page follows
// the wheel like something on a soft spring, without a jolt at any click. Touchpads and fingers glide by themselves,
// so only a wheel is taken over.
const SPRING = 13 // per second: higher follows faster, lower floats longer
const root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)")

let goal = 0, at = 0, speed = 0, put = 0, last = 0, frame = 0, slow = 0, pad = 0, turned = 0

export const stopGlide = () => { cancelAnimationFrame(frame); frame = 0; speed = 0 }

function move(now: number) {
  const moved = scrollY - put
  if (Math.abs(moved) > 2) {
    // Something else has moved the page: the keyboard, the scroll bar, a link
    if (performance.now() - turned > 250) return stopGlide()
    // Or something above has changed its height, and the browser keeps your place
    at += moved
    goal += moved
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000))
  // Where the computer cannot keep up, the browser's own scrolling is smoother
  slow = now - last > 34 ? slow + 1 : Math.max(0, slow - 0.2)
  last = now
  if (slow > 12) { stopGlide(); return removeEventListener("wheel", turn) }
  goal = Math.min(goal, root.scrollHeight - innerHeight)
  const off = at - goal, push = speed + SPRING * off, fade = Math.exp(-SPRING * dt)
  at = goal + (off + push * dt) * fade
  speed = (speed - SPRING * push * dt) * fade
  const done = Math.abs(at - goal) < 0.4 && Math.abs(speed) < 12
  scrollTo({ top: done ? goal : at, behavior: "instant" })
  put = scrollY
  if (done) stopGlide()
  else frame = requestAnimationFrame(move)
}

// A list or a box of code that scrolls by itself keeps the wheel
function inner(el: Element | null, down: boolean) {
  for (; el && el !== root && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue
    if (down ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true
  }
  return false
}

function turn(e: WheelEvent) {
  if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || !e.deltaY || e.deltaX || still.matches) return
  // A click of a wheel counts 120, whatever its distance. Touchpads count three for every pixel
  const clicks = Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0), far = e.deltaY
  if (!clicks || clicks % 120 || Math.abs(clicks - 3 * Math.abs(far)) < 1) pad = e.timeStamp
  if (pad && e.timeStamp - pad < 400) return stopGlide()
  const most = root.scrollHeight - innerHeight
  if (most < 1 || inner(e.target as Element, far > 0)) return
  e.preventDefault()
  turned = performance.now()
  if (!frame) {
    at = goal = put = scrollY
    speed = 0
    last = performance.now()
    frame = requestAnimationFrame(move)
  }
  // Turning back takes effect at once
  if ((goal - at) * far < 0) goal = at
  goal = Math.min(most, Math.max(0, goal + far * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? innerHeight * 0.9 : 1)))
}

export const startGlide = () => addEventListener("wheel", turn, { passive: false })
