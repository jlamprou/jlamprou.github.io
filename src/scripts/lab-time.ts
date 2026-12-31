import { el } from "./lab-draw"
// For how long? Any time: type it ("45", "90 s", "1h30", "2 days"), step up and down, or let it go on until you stop it
const STEPS = [10, 30, 60, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600, 5400, 7200, 10800, 14400, 21600, 28800, 43200, 86400, 172800, 259200, 604800]
const UNITS: [RegExp, number][] = [[/^d/, 86400], [/^h/, 3600], [/^m/, 60], [/^s/, 1]]
export function read(text: string): number | undefined {
  const t = text.trim().toLowerCase().replace(/,/g, "."), clock = /^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/.exec(t)
  if (/^(∞|inf.*|no end|forever)$/.test(t)) return Infinity
  if (clock) return clock[3] === undefined ? +clock[1] * 60 + +clock[2] : +clock[1] * 3600 + +clock[2] * 60 + +clock[3]
  let sum = 0, last = 60, rest = t.replace(/and|\s+/g, "")
  if (!rest) return undefined
  while (rest) {
    const m = /^(\d*\.?\d+)([a-z]*)/.exec(rest)
    if (!m) return undefined
    const unit = m[2] ? UNITS.find(([r]) => r.test(m[2]))?.[1] : last === 60 && !sum ? 60 : last / 60 // "1h30": what follows hours is minutes
    if (!unit) return undefined
    sum += +m[1] * unit; last = unit; rest = rest.slice(m[0].length)
  }
  return sum
}
export function words(s: number) {
  if (s === Infinity) return "No end"
  if (s < 60) return `${Math.round(s)} s`
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = +((s % 3600) / 60).toFixed(s < 3600 ? 1 : 0)
  return [d && `${d} ${d > 1 ? "days" : "day"}`, h && `${h} h`, m && `${m} min`].filter(Boolean).join(" ")
}
export function timer(box: HTMLElement, name: string, start: number, changed: (s: number) => void) {
  let now = start, was = start
  const less = el("button") as HTMLButtonElement, more = el("button") as HTMLButtonElement, end = el("button", "No end", "endless") as HTMLButtonElement, input = document.createElement("input"), field = el("span", "", "steps")
  less.type = more.type = end.type = "button"; less.setAttribute("aria-label", "Shorter"); more.setAttribute("aria-label", "Longer"); less.className = "less"; more.className = "more"
  Object.assign(input, { type: "text", autocomplete: "off", spellcheck: false }); input.setAttribute("aria-label", `${name} Type any time, such as 45 min, 2 h or 1h30`); input.title = "Any time: 90 s, 45 min, 2 h, 1h30, 3 days"
  end.title = "It goes on until you stop it"
  const show = () => { input.value = now === Infinity ? "Until I stop it" : words(now); end.setAttribute("aria-pressed", String(now === Infinity)); less.disabled = box.classList.contains("off") || now <= STEPS[0] }
  const set = (s: number, tell = true) => { if (s !== Infinity) was = s; now = s; show(); if (tell) changed(now) }
  const step = (by: 1 | -1) => { const from = now === Infinity ? was : now, next = by > 0 ? STEPS.find((s) => s > from) ?? from + 86400 : [...STEPS].reverse().find((s) => s < from) ?? STEPS[0]; set(now === Infinity ? was : next) }
  less.addEventListener("click", () => step(-1)); more.addEventListener("click", () => step(1))
  end.addEventListener("click", () => set(now === Infinity ? was : Infinity))
  input.addEventListener("focus", () => input.select())
  input.addEventListener("change", () => { const s = read(input.value); if (s === undefined || !(s > 0)) show(); else set(s === Infinity ? s : Math.max(STEPS[0], Math.round(s))) })
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); else if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); step(e.key === "ArrowUp" ? 1 : -1) } })
  field.append(less, input, more); box.classList.add("time-box"); box.append(field, end)
  show()
  return { get: () => now, set: (s: number) => set(s, false), lock(off: boolean) { box.classList.toggle("off", off); for (const e of [input, more, end]) e.disabled = off; show() } }
}
