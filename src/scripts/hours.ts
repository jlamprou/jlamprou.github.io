import { daylight } from "./daylight"
import { paused } from "./sky"
// The time of day in the header. Time goes on by itself; here it can be moved, through the day and through the moon's
// month. The whole sky follows on its real way: it is always the sky of one moment, never a mixture.

const GROUND = 0.7, MONTH = 30 // where the horizon is in the picture of the day, and how many days of the moon there are
// The bright part of the moon: half of its edge, and the border of the shadow
function crescent(phase: number, r: number) {
  const back = phase > Math.PI, edge = Math.cos(phase) * r, side = back ? 0 : 1
  return `M0 ${-r}A${r} ${r} 0 0 ${side} 0 ${r}A${Math.abs(edge).toFixed(2)} ${r} 0 0 ${edge > 0 ? 1 - side : side} 0 ${-r}Z`
}
const two = (v: number) => String(Math.floor(v)).padStart(2, "0"), clock = (hour: number) => { const m = Math.round(hour * 60) % 1440; return `${two(m / 60)}:${two(m % 60)}` }
function part(at: number) {
  const far = Math.abs(at)
  if (far > 1.85) return "Night"
  if (far > 1.25) return at < 0 ? "Early morning" : "Late evening"
  if (far > 0.75) return at < 0 ? "Sunrise" : "Sunset"
  return far < 0.16 ? "Noon" : at < 0 ? "Morning" : "Afternoon"
}
function named(degrees: number) {
  const quarter = Math.round(degrees / 90), off = Math.abs(degrees - quarter * 90)
  if (off < 6.2) return ["New moon", "First quarter", "Full moon", "Last quarter"][quarter % 4]
  return ["Waxing crescent", "Waxing gibbous", "Waning gibbous", "Waning crescent"][Math.floor(degrees / 90)]
}

export function startHours() {
  const button = document.getElementById("hours-button"), panel = document.getElementById("hours")
  if (!button || !panel || !daylight) return
  const $ = <T extends Element = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!
  const strip = $<SVGElement>(".month svg")
  const icon = button.querySelector(".body")!, day = $(".day"), month = $(".month"), live = $<HTMLButtonElement>(".live"), ends = panel.querySelectorAll<HTMLElement>(".ends span")
  const pen = $<HTMLCanvasElement>("canvas").getContext("2d")!, { width, height } = pen.canvas

  // Time is moved towards the goal, through everything that lies in between
  let goal = { hours: daylight.hours, days: daylight.days }, held = false, frame = 0, last = 0
  function glide(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000), near = 1 - Math.exp(-dt * (held ? 26 : 9)), next = { ...goal }
    last = now
    for (const [key, most, end] of [["hours", 13, 0.02], ["days", 16, 0.02]] as const) {
      const off = goal[key] - daylight[key], way = held ? off * near : Math.max(-most * dt, Math.min(most * dt, off * near))
      if (Math.abs(off) > end) next[key] = daylight[key] + way
    }
    frame = next.hours === goal.hours && next.days === goal.days ? 0 : requestAnimationFrame(glide)
    daylight.show(next.hours, next.days)
  }
  function go(next: Partial<typeof goal>) {
    goal = { ...goal, ...next }
    try { if (goal.hours || goal.days) sessionStorage.setItem("moment", JSON.stringify(goal)); else sessionStorage.removeItem("moment") } catch { /* until the next page */ }
    if (paused()) return daylight.show(goal.hours, goal.days)
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(glide) }
  }
  const toHour = (hour: number) => go({ hours: goal.hours + Math.max(0, Math.min(1439 / 60, hour)) - daylight.clock(goal.hours) })
  const toDay = (days: number) => go({ days: Math.max(0, Math.min(MONTH - 1, Math.round(days))) })

  const moons = Array.from({ length: MONTH }, () => {
    const all = ["g", "circle", "path"].map((name) => document.createElementNS("http://www.w3.org/2000/svg", name))
    all[0].append(all[1], all[2])
    strip.append(all[0])
    return all
  })

  // The day in small: every column is the sky of that hour, and its land. It only changes with the date and the theme
  let painted = "", wide = 1, tall = 1, long = 1
  function paint(hour: number) {
    const dark = daylight.dark(), moment = daylight.moment(), key = `${wide} ${tall} ${dark} ${(daylight.days + (daylight.hours - hour) / 24).toFixed(2)}`
    if (key === painted) return
    painted = key
    const skies = Array.from({ length: width }, (_, i) => { const at = (i / (width - 1)) * 24; return daylight.at(moment + (at - hour) * 36e5, at, dark) })
    const picture = pen.createImageData(width, height), ground = GROUND * height
    skies.forEach(({ top, mid, low, far, near }, x) => {
      for (let y = 0; y < height; y++) {
        const t = y / ground, [a, b, k] = t < 0.55 ? [top, mid, t / 0.55] : t < 1 ? [mid, low, (t - 0.55) / 0.45] : [far, near, (y - ground) / (height - ground)]
        for (let c = 0; c < 3; c++) picture.data[(y * width + x) * 4 + c] = (a[c] + (b[c] - a[c]) * k) * 255
        picture.data[(y * width + x) * 4 + 3] = 255
      }
    })
    pen.putImageData(picture, 0, 0)
    for (const [k, name] of ["sun", "moon"].entries()) $(`.${name}-way`).setAttribute("d", skies.map((s, i) => `${i ? "L" : "M"}${((i / (width - 1)) * wide).toFixed(1)} ${high(s.heights[k])}`).join(""))
    let found = 0
    for (let i = 1; i < width && found < 2; i++) {
      const a = skies[i - 1].heights[0], b = skies[i].heights[0]
      if (a < 0 === b < 0) continue
      const at = ((i - 1 + a / (a - b)) / (width - 1)) * 24
      ends[found].textContent = clock(at)
      ends[found++].style.left = `${(at / 24) * 100}%`
    }
  }
  const high = (degrees: number) => +(tall * (GROUND - Math.sin((degrees * Math.PI) / 180) * 0.6)).toFixed(1)

  function draw() {
    const sky = daylight.sky, hour = daylight.clock(), now = !goal.hours && !goal.days, up = sky.heights[0] > -1
    button!.classList.toggle("night", !up)
    icon.setAttribute("d", up ? `M${12 + 9 * sky.x - 3.6} ${18 - 9 * Math.sqrt(Math.max(0, 1 - sky.x * sky.x))}a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0 -7.2 0Z` : crescent(sky.phase, 4.6))
    icon.setAttribute("transform", up ? "" : "translate(12 9.5)")
    if (panel!.hidden) return
    paint(hour)
    const x = ((hour / 24) * wide).toFixed(2)
    $(".now").setAttribute("transform", `translate(${x})`)
    for (const [k, name] of ["sun", "moon"].entries()) {
      const body = $(`.${name}`)
      body.setAttribute("transform", `translate(${x} ${high(sky.heights[k])})`)
      body.classList.toggle("down", sky.heights[k] < -2)
    }
    $(".moon path").setAttribute("d", crescent(Math.acos(Math.cos(sky.phase)), 8))
    $(".moon path").setAttribute("transform", `rotate(${(sky.bright * 180) / Math.PI})`)
    day.style.setProperty("--sun", `rgb(${sky.sun.map((v) => Math.round(v * 255)).join(" ")})`)
    $(".time").textContent = clock(hour)
    $(".part").textContent = part(sky.at)
    live.textContent = now ? "Live" : "Back to now"
    live.disabled = now
    // The chosen moon is large, and its neighbours make room
    const moment = daylight.moment()
    const gap = (long - 36) / (MONTH - 1), one = Math.min(1.1, gap / 11)
    moons.forEach(([g, disc, bright], i) => {
      const off = i - daylight.days, size = one * (3.6 + 6.4 * Math.exp(-off * off * 0.9)), { phase } = daylight.at(moment + off * 864e5, hour, true)
      g.setAttribute("transform", `translate(${(18 + i * gap + one * (9 * Math.tanh(off * 0.9) - 10.8 * (i / (MONTH - 1) - 0.5))).toFixed(2)} ${strip.clientHeight / 2})`)
      disc.setAttribute("r", size.toFixed(2))
      bright.setAttribute("d", crescent(phase, size))
    })
    const name = named(sky.full), date = new Date(moment).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long" })
    $(".phase").textContent = `${name}, ${Math.round(sky.lit * 100)}% lit`
    $(".date").textContent = date
    day.setAttribute("aria-valuenow", String(Math.floor(hour * 60)))
    day.setAttribute("aria-valuetext", `${clock(hour)}, ${part(sky.at)}`)
    month.setAttribute("aria-valuenow", String(Math.round(daylight.days)))
    month.setAttribute("aria-valuetext", `${date}, ${name}`)
  }
  document.addEventListener("daylight", draw)
  new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ["class"] })

  function slide(place: HTMLElement, to: (share: number) => void, keys: Record<string, () => void>) {
    const follow = (e: PointerEvent) => { const box = place.getBoundingClientRect(); to(Math.max(0, Math.min(1, (e.clientX - box.left) / box.width))) }
    place.addEventListener("pointerdown", (e) => { if (e.button) return; place.setPointerCapture(e.pointerId); follow(e) })
    place.addEventListener("pointermove", (e) => { if (place.hasPointerCapture(e.pointerId)) { held = true; follow(e) } })
    place.addEventListener("lostpointercapture", () => { held = false })
    place.addEventListener("keydown", (e) => { if (!keys[e.key] || e.ctrlKey || e.metaKey || e.altKey) return; e.preventDefault(); keys[e.key]() })
  }
  const later = (hours: number) => () => toHour(daylight.clock(goal.hours) + hours), days = (n: number) => () => toDay(goal.days + n)
  slide(day, (share) => toHour(share * 24), { ArrowRight: later(1 / 6), ArrowUp: later(1 / 6), ArrowLeft: later(-1 / 6), ArrowDown: later(-1 / 6), PageUp: later(1), PageDown: later(-1), Home: () => toHour(0), End: () => toHour(24) })
  slide(month, (share) => toDay((share * long - 18) / ((long - 36) / (MONTH - 1))), { ArrowRight: days(1), ArrowUp: days(1), ArrowLeft: days(-1), ArrowDown: days(-1), PageUp: days(7), PageDown: days(-7), Home: () => toDay(0), End: () => toDay(MONTH) })
  live.addEventListener("click", () => { go({ hours: 0, days: 0 }); day.focus({ preventScroll: true }) })

  function fit() {
    if (panel!.hidden) return
    wide = day.clientWidth; tall = day.clientHeight; long = month.clientWidth
    $(".ground").setAttribute("d", `M0 ${tall * GROUND}h${wide}`)
    $(".now").setAttribute("d", `M0 0v${tall}`)
    draw()
  }
  new ResizeObserver(fit).observe(panel)
  function open(on: boolean) {
    const inside = panel!.contains(document.activeElement)
    panel!.hidden = !on
    button!.setAttribute("aria-expanded", String(on))
    if (on) { fit(); day.focus({ preventScroll: true }) } else if (inside) button!.focus({ preventScroll: true })
  }
  button.addEventListener("click", () => open(panel.hidden))
  $(".close").addEventListener("click", () => open(false))
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) open(false) })
  button.hidden = false
  draw()
}
