// Sunrise and sunset, estimated from the clock, the date and the time zone for a place 41 degrees from
// the equator. Summer time in January means that the place is in the south. Nothing is looked up.
function sunTimes(now) {
  const year = now.getFullYear(), zone = (month) => -new Date(year, month, 1).getTimezoneOffset() / 60
  const south = zone(0) > zone(6), summer = -now.getTimezoneOffset() / 60 - Math.min(zone(0), zone(6))
  const day = (now.getTime() - new Date(year, 0, 1).getTime()) / 864e5
  const tilt = -0.409 * Math.cos((2 * Math.PI * (day + 10)) / 365) * (south ? -1 : 1)
  const half = (Math.acos(-Math.tan(0.716) * Math.tan(tilt)) * 12) / Math.PI + 0.1, noon = 12.5 + summer
  return [noon - half, noon + half]
}

// Which two skies this moment lies between, and how far along (t). ?hour=21.5 in the address shows that time
function skyTime() {
  const now = new Date(), [rise, set] = sunTimes(now), asked = parseFloat(new URLSearchParams(location.search).get("hour"))
  const hour = Number.isNaN(asked) ? now.getHours() + now.getMinutes() / 60 : asked
  const plan = [[rise - 1.4, "night"], [rise + 0.3, "dawn"], [rise + 0.8, "dawn"], [rise + 3, "day"], [set - 3, "day"], [set - 0.9, "dusk"], [set + 0.1, "dusk"], [set + 1.5, "night"], [rise + 22.6, "night"]]
  const at = hour < plan[0][0] ? hour + 24 : hour
  const next = Math.max(1, plan.findIndex(([time]) => time >= at)), [t0, from] = plan[next - 1], [t1, to] = plan[next]
  return { from, to, t: Math.max(0, Math.min(1, (at - t0) / (t1 - t0))) }
}

// The page takes its surfaces, lines and text from the sky. Coral and gold stay the same all day.
// Without JavaScript the dusk colours in global.css are used.
const PALETTE_NAMES = ["bg", "ink", "soft", "line", "tint", "foot"]
const PALETTES = {
  dark: {
    dawn: "#17142f #f5eff8 #c9c0d9 #6f6391 #282246 #4a2846",
    day: "#121b39 #eef2fb #bcc8e0 #586a9c #1f2c52 #2d3a68",
    dusk: "#1d0d22 #fbeef0 #d0bdd1 #7d5577 #321a38 #5a1c33",
    night: "#0d0c20 #f0eefa #bfbbd6 #544f80 #1c1a38 #1e1a40",
  },
  light: {
    dawn: "#fffdfc #2b1630 #5e4a62 #dcb3ae #ffece4 #ffc9b4",
    day: "#ffffff #14233f #45556f #a9bfd8 #e6f0fa #c4dbf0",
    dusk: "#ffffff #2a1230 #5c4763 #d3aab6 #ffe9e2 #ffb9a1",
    night: "#fcfbff #1e1a3c #504b6e #b7b1d4 #eae7f7 #cfc8ea",
  },
}
function paintPage() {
  const root = document.documentElement, set = PALETTES[root.classList.contains("dark") ? "dark" : "light"], { from, to, t } = skyTime()
  const a = set[from].split(" "), b = set[to].split(" ")
  PALETTE_NAMES.forEach((name, i) => {
    const mixed = [1, 3, 5].map((k) => Math.round(parseInt(a[i].slice(k, k + 2), 16) * (1 - t) + parseInt(b[i].slice(k, k + 2), 16) * t))
    root.style.setProperty(`--${name}`, `rgb(${mixed.join(" ")})`)
  })
}

function changeTheme() {
  const element = document.documentElement
  const theme = element.classList.contains("dark") ? "light" : "dark"

  const css = document.createElement("style")

  css.appendChild(
    document.createTextNode(
      `* {
           -webkit-transition: none !important;
           -moz-transition: none !important;
           -o-transition: none !important;
           -ms-transition: none !important;
           transition: none !important;
        }`,
    ),
  )
  document.head.appendChild(css)

  if (theme === "dark") {
    element.classList.add("dark")
  } else {
    element.classList.remove("dark")
  }

  window.getComputedStyle(css).opacity
  document.head.removeChild(css)
  try { localStorage.theme = theme } catch { /* storage is blocked: until the page closes */ }
}

function preloadTheme() {
  const theme = (() => {
    let userTheme
    try { userTheme = localStorage.theme } catch { /* storage is blocked */ }

    if (userTheme === "light" || userTheme === "dark") {
      return userTheme
    } else {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
    }
  })()

  const element = document.documentElement

  if (theme === "dark") {
    element.classList.add("dark")
  } else {
    element.classList.remove("dark")
  }

}

window.onload = () => {
  function initializeThemeButtons() {
    const headerThemeButton = document.getElementById("header-theme-button")
    const drawerThemeButton = document.getElementById("drawer-theme-button")
    headerThemeButton?.addEventListener("click", changeTheme)
    drawerThemeButton?.addEventListener("click", changeTheme)
  } 
  
  document.addEventListener("astro:after-swap", initializeThemeButtons)
  initializeThemeButtons()
}

document.addEventListener("astro:after-swap", preloadTheme)

// Follows the system when it changes, unless the visitor has chosen
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", preloadTheme)

preloadTheme()
paintPage()
new MutationObserver(paintPage).observe(document.documentElement, { attributeFilter: ["class"] })
setInterval(paintPage, 60000)
