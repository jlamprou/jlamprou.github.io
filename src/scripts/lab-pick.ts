import { el } from "./lab-draw"
// A dropdown drawn by us. The real select stays underneath and holds the value, so everything else works as before.
// An option can carry a second line (data-by) and a number (data-score). With many options there is a field to search in them
const PLAIN: Record<string, string> = { ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i" }
export const flat = (t: string) => t.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[øæœßłđðþı]/g, (l) => PLAIN[l])
export const MANY = 12
let n = 0
export function dropdown(select: HTMLSelectElement) {
  const box = el("span", "", "choice"), button = el("button", "", "choice-now") as HTMLButtonElement, name = el("b"), by = el("small"), list = el("div", "", "choice-list"), id = `choice-${++n}`
  select.before(box)
  box.append(button, list, select)
  select.className = "sr"; select.tabIndex = -1; select.setAttribute("aria-hidden", "true")
  button.type = "button"; button.append(name, by); button.insertAdjacentHTML("beforeend", '<svg class="icon" aria-hidden="true"><use href="/icons.svg#down"></use></svg>')
  Object.entries({ role: "combobox", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-controls": id }).forEach(([k, v]) => button.setAttribute(k, v))
  list.id = id; list.setAttribute("role", "listbox"); list.hidden = true
  const label = box.closest("label")?.querySelector("span")
  if (label) { label.id ||= `${id}-label`; button.setAttribute("aria-labelledby", `${label.id} ${id}-now`); list.setAttribute("aria-labelledby", label.id) }
  name.id = `${id}-now`
  let items: HTMLElement[] = [], options: HTMLOptionElement[] = [], at = -1, typed = "", since = 0
  const find = document.createElement("input"), rest = el("div")
  Object.assign(find, { type: "text", className: "choice-find", placeholder: "Search", autocomplete: "off", spellcheck: false }); find.setAttribute("aria-label", "Search in this list"); find.setAttribute("aria-controls", id)
  const mark = (k: number) => { at = Math.max(0, Math.min(items.length - 1, k)); items.forEach((e, i) => e.classList.toggle("at", i === at)); items[at]?.scrollIntoView({ block: "nearest" }); if (items[at]) button.setAttribute("aria-activedescendant", items[at].id) }
  const now = () => { const o = select.selectedOptions[0]; name.textContent = o?.text ?? ""; by.textContent = o?.dataset.by ?? "" }
  const fill = () => {
    items = []; options = []
    const want = flat(find.value).split(/\s+/).filter(Boolean), fits = (o: HTMLOptionElement) => want.every((w) => flat(`${o.text} ${o.dataset.by ?? ""}`).includes(w))
    const option = (o: HTMLOptionElement) => { options.push(o); const e = el("div", "", "choice-item"), t = el("span"); e.id = `${id}-${items.length}`; e.setAttribute("role", "option"); e.setAttribute("aria-selected", String(o.selected)); t.append(el("b", o.text), el("small", o.dataset.by ?? "")); e.append(t); if (o.dataset.score) e.append(el("em", o.dataset.score)); e.addEventListener("pointermove", () => { const k = items.indexOf(e); if (k !== at) mark(k) }); e.addEventListener("click", () => take(o)); items.push(e); return e }
    rest.replaceChildren(...[...select.children].flatMap((c) => { if (c instanceof HTMLOptionElement) return fits(c) ? [option(c)] : []; const all = [...c.children].filter((o) => fits(o as HTMLOptionElement)); if (!all.length) return []; const g = el("div"); g.setAttribute("role", "group"); g.setAttribute("aria-label", (c as HTMLOptGroupElement).label); g.append(el("p", (c as HTMLOptGroupElement).label), ...all.map((o) => option(o as HTMLOptionElement))); return [g] }))
    if (!items.length) rest.append(el("p", "Nobody has this name"))
    if (!rest.isConnected) list.append(...(select.options.length > MANY ? [find] : []), rest)
    if (find.isConnected !== select.options.length > MANY) { if (select.options.length > MANY) list.prepend(find); else find.remove() }
  }
  const open = (on: boolean) => {
    if (on === !list.hidden) return
    if (on) { find.value = ""; fill() }
    list.hidden = !on
    button.setAttribute("aria-expanded", String(on))
    if (on) { const r = button.getBoundingClientRect(); list.classList.toggle("up", innerHeight - r.bottom < 260 && r.top > innerHeight - r.bottom); mark(options.indexOf(select.selectedOptions[0])); if (find.isConnected) find.focus({ preventScroll: true }) } else button.removeAttribute("aria-activedescendant")
  }
  function take(o: HTMLOptionElement) { open(false); if (o.selected) return; select.value = o.value; select.dispatchEvent(new Event("change")) }
  button.addEventListener("click", () => { button.focus(); open(list.hidden) }) // Safari does not focus a clicked button
  // Inside a label, a click on the list would press the button again
  list.addEventListener("click", (e) => { e.preventDefault(); button.focus() })
  for (const e of [button, find]) e.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== button && document.activeElement !== find) open(false) }, 120))
  list.addEventListener("pointerdown", (e) => { if (e.target !== find) e.preventDefault() })
  find.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation() })
  find.addEventListener("input", () => { fill(); mark(0) })
  find.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key]
    if (step) { e.preventDefault(); mark(at + step) } else if (e.key === "Enter") { e.preventDefault(); if (options[at]) { button.focus(); take(options[at]) } } else if (e.key === "Escape") { e.preventDefault(); button.focus(); open(false) }
  })
  // In Firefox, letting go of the space bar would press the button again
  let chose = false
  button.addEventListener("keyup", (e) => { if (e.key === " " && chose) e.preventDefault(); chose = false })
  button.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5 }[e.key]
    if (step) { e.preventDefault(); if (list.hidden) open(true); else mark(at + step) }
    else if (list.hidden) return
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); mark(e.key === "Home" ? 0 : items.length - 1) }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); chose = true; if (options[at]) take(options[at]) }
    else if (e.key === "Escape") { e.preventDefault(); open(false) }
    else if (e.key.length === 1) { typed = e.timeStamp - since < 700 ? typed + e.key.toLowerCase() : e.key.toLowerCase(); since = e.timeStamp; const k = options.findIndex((o) => o.text.toLowerCase().startsWith(typed)); if (k >= 0) mark(k) }
  })
  // The page sets the value from code too
  const { get, set } = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!
  Object.defineProperty(select, "value", { get() { return get!.call(select) }, set(v) { set!.call(select, v); now() } })
  select.addEventListener("change", now)
  new MutationObserver(() => { now(); if (!list.hidden) fill() }).observe(select, { childList: true, subtree: true })
  now()
}
