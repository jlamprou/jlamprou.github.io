// The sky follows the clock. Where the sun and the moon stand, and how much of the moon is lit, is worked out from the
// date, the time and the time zone, for a place 41 degrees from the equator. Summer time in January means that the place
// is in the south. Nothing is looked up. The page and the painter of the sky (sky-paint.ts) take their colours from here.
const RAD = Math.PI / 180, LATITUDE = 41, AXIS = 23.44
const sin = (x) => Math.sin(x * RAD), cos = (x) => Math.cos(x * RAD), round = (x) => x - 360 * Math.round(x / 360)
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// hour is the time on the visitor's clock. Angles are in degrees
function heavens(moment, hour) {
  const date = new Date(moment), year = date.getFullYear(), zone = (month) => -new Date(year, month, 1).getTimezoneOffset() / 60
  const south = zone(0) > zone(6), summer = -date.getTimezoneOffset() / 60 - Math.min(zone(0), zone(6)), days = moment / 864e5 - 10957.5
  const ahead = 297.85 + 12.190749 * days, swing = 134.963 + 13.064993 * days // the moon's way, with its largest irregularities
  const sunLong = 280.459 + 0.98564736 * days + 1.915 * sin(357.529 + 0.98560028 * days)
  const moonLong = 218.316 + 13.176396 * days + 6.289 * sin(swing) + 1.274 * sin(2 * ahead - swing) + 0.658 * sin(2 * ahead)
  // Among the stars: along the equator, and away from it
  const among = (long, lat) => [Math.atan2(sin(long) * cos(AXIS) - Math.tan(lat * RAD) * sin(AXIS), cos(long)) / RAD, (Math.asin(sin(lat) * cos(AXIS) + cos(lat) * sin(AXIS) * sin(long)) / RAD) * (south ? -1 : 1)]
  const [sunAlong, sunTilt] = among(sunLong, 0), [moonAlong, moonTilt] = among(moonLong, 5.128 * sin(93.272 + 13.22935 * days))
  // The sun is up to a quarter of an hour ahead of the clock, or behind it
  const turned = round((hour - 12.5 - summer) * 15 + round(280.459 + 0.98564736 * days - sunAlong)), away = sunAlong - moonAlong
  // In the sky: how far the earth has turned since it stood highest, and its height. Air lifts everything a little, and
  // the moon is so near that it stands lower for us than for the middle of the earth
  const body = (turned, tilt, near = 0) => { const height = Math.asin(sin(LATITUDE) * sin(tilt) + cos(LATITUDE) * cos(tilt) * cos(turned)) / RAD; return { turned, tilt, height: height + 0.8 - near * cos(height) } }
  const moon = body(round(turned + away), moonTilt, 0.95)
  // How far the moon leans over on its way, and where its bright side points: towards the sun. Clockwise, from the right
  const lean = Math.atan2(sin(moon.turned), Math.tan(LATITUDE * RAD) * cos(moonTilt) - sin(moonTilt) * cos(moon.turned)) / RAD
  const bright = lean - 90 - Math.atan2(cos(sunTilt) * sin(away), sin(sunTilt) * cos(moonTilt) - cos(sunTilt) * sin(moonTilt) * cos(away)) / RAD
  return { south, sun: body(turned, sunTilt), moon, lean, bright, phase: (((moonLong - sunLong) % 360) + 360) % 360 }
}

// Colours along the day: 0 is noon, -1 sunrise, 1 sunset, and beyond 1.9 it is night. They never stand still in between.
// The sky: top, middle, horizon, sun, its disc, the land far away and close by; then its glow, and the stars.
// Text stays readable in all of them: the dark ones are never bright, the light ones never dark.
// night is under a full moon, black without one
const SKIES = {
  dark: {
    night: "#050616 #101438 #2b2f66 #6a62b0 #f3ecff #282c6e #05060f 0.1 1",
    black: "#03040f #090c26 #1c1f4b #544d94 #e4dcff #1a1d50 #040509 0.07 1",
    day: [
      [-1.45, "#0a0b28 #1f1d50 #573a6e #c77489 #ffdcd0 #3d3176 #090919 0.38 0.75"],
      [-0.9, "#10123a #35265c #834867 #ffa98a #ffe6cc #5d3a78 #0e0a22 0.6 0.35"],
      [-0.5, "#111a44 #2d3368 #6b5a84 #ffb084 #ffecd0 #46448a #0c0d2a 0.52 0.05"],
      [0, "#0f1f4a #25407a #4e5f92 #ffb27c #ffefd4 #2f4a8c #0a1130 0.42 0"],
      [0.5, "#131d48 #36386f #7a5a7c #ffa066 #ffe6bc #504386 #0d0c2a 0.56 0.05"],
      [0.92, "#120a2c #41175a #9e394c #ff8a4c #ffd9a0 #7d2549 #12061c 0.75 0.6"],
      [1.45, "#0a0822 #26164e #652c57 #d4605c #ffcfb0 #4a2059 #0a0617 0.42 0.85"],
    ],
  },
  light: {
    night: "#e2e2f4 #eeecf9 #f3eaf3 #cfc6ea #ffffff #aaa4d6 #6a64a0 0.1 0",
    black: "#d8d8ed #e3e1f2 #e9e2ee #c2badf #ffffff #9a95c9 #5c5793 0.07 0",
    day: [
      [-1.45, "#e8e5f7 #f6ecf4 #fadfe0 #f0b6b8 #fff2e8 #c8a5c4 #85668f 0.38 0"],
      [-0.9, "#f4effc #fff4ee #ffd9c8 #ffb08c #fff0d4 #eba5a2 #a8606f 0.7 0"],
      [-0.5, "#e7eefc #f8f5f3 #fee5d5 #ffc798 #fff6de #bfafbe #7a708b 0.62 0"],
      [0, "#dcecfb #f0f7fd #fdf0e6 #ffdca6 #fffaea #93b8dc #4d7aa6 0.55 0"],
      [0.5, "#e5eaf9 #f9f2ed #ffe1ca #ffc187 #fff4d5 #c6aaaa #7c6a84 0.64 0"],
      [0.92, "#f0e4f6 #ffeae4 #ffc6ae #ff9d78 #ffecd0 #f09a80 #a5505c 0.75 0"],
      [1.45, "#e6dff4 #f7e6ec #fbd2ce #f0a69f #fff0e3 #cb93a2 #84597c 0.42 0"],
    ],
  },
}
// The page takes its surfaces, lines and text from the sky: bg, ink, soft, line, tint, foot. Coral and gold stay the
// same all day. Without JavaScript the dusk colours in global.css are used.
const PALETTE_NAMES = ["bg", "ink", "soft", "line", "tint", "foot"]
const PALETTES = {
  dark: {
    night: "#0d0c20 #f0eefa #bfbbd6 #544f80 #1c1a38 #1e1a40",
    black: "#0a0a1a #eeecf9 #bab6d3 #4c4776 #181731 #191637",
    day: [[-0.9, "#17142f #f5eff8 #c9c0d9 #6f6391 #282246 #4a2846"], [0, "#121b39 #eef2fb #bcc8e0 #586a9c #1f2c52 #2d3a68"], [0.92, "#1d0d22 #fbeef0 #d0bdd1 #7d5577 #321a38 #5a1c33"]],
  },
  light: {
    night: "#fcfbff #1e1a3c #504b6e #b7b1d4 #eae7f7 #cfc8ea",
    black: "#f8f7fe #1b1738 #4b4669 #ada6cd #e4e1f4 #c5bde4",
    day: [[-0.9, "#fffdfc #2b1630 #5e4a62 #dcb3ae #ffece4 #ffc9b4"], [0, "#ffffff #14233f #45556f #a9bfd8 #e6f0fa #c4dbf0"], [0.92, "#ffffff #2a1230 #5c4763 #d3aab6 #ffe9e2 #ffb9a1"]],
  },
}
const numbers = (row) => row.split(" ").flatMap((v) => (v[0] === "#" ? [1, 3, 5].map((k) => parseInt(v.slice(k, k + 2), 16) / 255) : +v))
for (const set of [SKIES, PALETTES]) for (const colours of Object.values(set)) {
  colours.night = numbers(colours.night)
  colours.black = numbers(colours.black)
  colours.day = colours.day.map(([at, row]) => [at, numbers(row)])
}
// A smooth curve through the colours of the day, so that there is no corner at any of them
function along({ night, black, day }, at, moonlit) {
  const dark = black.map((v, i) => v + (night[i] - v) * moonlit), stops = [[-2.4, dark], [-1.9, dark], ...day, [1.9, dark], [2.4, dark]]
  const k = Math.max(1, Math.min(stops.length - 3, stops.findIndex(([place]) => place > at) - 1)), [[x0, a], [x1, b], [x2, c], [x3, d]] = stops.slice(k - 1, k + 3)
  const wide = x2 - x1, t = (at - x1) / wide, t2 = t * t, t3 = t2 * t
  return b.map((v, i) => Math.max(0, Math.min(1, v * (2 * t3 - 3 * t2 + 1) + c[i] * (3 * t2 - 2 * t3) + wide * (((c[i] - a[i]) / (x2 - x0)) * (t3 - 2 * t2 + t) + ((d[i] - v) / (x3 - x1)) * (t3 - t2)))))
}

// Everything there is to see at a moment. across goes from -1 (where things rise) to 1 (where they set), up from 0 (the horizon) to 1
function skyAt(moment, hour, dark) {
  const { south, sun, moon, lean, bright, phase } = heavens(moment, hour), theme = dark ? "dark" : "light", way = south ? -1 : 1
  const most = cos(LATITUDE - sun.tilt), high = sun.height < 0 ? Math.max(-1, sun.height / 18) : sin(sun.height) / most, at = (1 - high) * (sun.turned < 0 ? -1 : 1)
  const night = step(0, -0.6, high), lit = (1 - cos(phase)) / 2, moonUp = sin(moon.height) / 0.95, risen = step(-0.06, 0.12, moonUp), moonlit = night * risen * Math.sqrt(lit)
  const sky = along(SKIES[theme], at, moonlit), colour = (i) => sky.slice(i * 3, i * 3 + 3), low = step(0.45, 0, moonUp)
  return {
    top: colour(0), mid: colour(1), low: colour(2), sun: colour(3), disc: colour(4), far: colour(5), near: colour(6), glow: sky[21], stars: sky[22],
    // The moon is amber while it is low
    pearl: (dark ? [[0.953, 0.925, 1], [1, 0.74, 0.47]] : [[1, 1, 1], [1, 0.87, 0.7]]).reduce((a, b) => a.map((v, i) => v + (b[i] - v) * low)),
    x: way * sin(sun.turned), y: Math.max(-0.75, (sin(sun.height) / most) * (0.8 + (0.2 * (sun.tilt + AXIS)) / (2 * AXIS))),
    moonX: way * sin(moon.turned), moonY: Math.max(-0.75, moonUp), night, moonlit, risen,
    moon: risen * step(0, 0.04, lit) * ((dark ? 0.3 : 0.55) + (dark ? 0.7 : 0.45) * night), // by day it is pale
    phase: ((way * phase + 360) % 360) * RAD, lean: way * lean * RAD, bright: (south ? 180 - bright : bright) * RAD,
    spin: way * sun.turned * RAD, // how far the stars have turned
    at, lit, full: phase, page: along(PALETTES[theme], at, moonlit), heights: [sun.height, moon.height],
  }
}

// The moment that is shown: now, or as far away from now as somebody has chosen (scripts/hours.ts). It goes on from there.
// ?hour=21.5 in the address starts at that time
let painted = 0, soon
const daylight = window.daylight = {
  hours: 0, days: 0, at: skyAt,
  clock: (hours = daylight.hours) => { const d = new Date(Date.now() + hours * 36e5); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 },
  moment: () => Date.now() + (daylight.hours + daylight.days * 24) * 36e5,
  dark: () => document.documentElement.classList.contains("dark"),
  get sky() { return skyAt(daylight.moment(), daylight.clock(), daylight.dark()) },
  show(hours, days) {
    daylight.hours = hours
    daylight.days = days
    // New colours make the browser go through the whole page, so while the time is being moved it gets them 20 times a second
    clearTimeout(soon)
    if (performance.now() - painted > 50) paint(); else soon = setTimeout(paint, 50)
    document.dispatchEvent(new Event("daylight"))
  },
}
try { Object.assign(daylight, JSON.parse(sessionStorage.getItem("moment"))) } catch { /* now */ }
const asked = parseFloat(new URLSearchParams(location.search).get("hour"))
if (asked >= 0 && asked <= 24) Object.assign(daylight, { hours: asked - daylight.clock(0), days: 0 })

const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(" ")})`
function paintPage() {
  const { page } = daylight.sky
  PALETTE_NAMES.forEach((name, i) => document.documentElement.style.setProperty(`--${name}`, css(page.slice(i * 3, i * 3 + 3))))
}

// Until the sky is drawn (scripts/sky.ts), the page shows a picture of the last one, or else its colours
function paintSky() {
  const dark = daylight.dark(), { top, mid, low, far, near } = daylight.sky
  let last = null
  try { last = JSON.parse(sessionStorage.getItem("sky")) } catch { /* storage is blocked */ }
  const same = last && last.dark === dark && Date.now() - last.when < 12e5 && Math.abs(last.moment - daylight.moment()) < 12e5 && Math.abs(last.aspect / (innerWidth / innerHeight) - 1) < 0.03
  document.documentElement.style.setProperty("--sky", `${same ? `url(${last.picture}), ` : ""}linear-gradient(to top, ${css(near)}, ${css(near)} 7%, ${css(far)} 23%, ${css(low)} 27%, ${css(mid)} 46%, ${css(top)})`)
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
paintSky()
// From page to page there is no big entrance, only on arrival
if (document.referrer.startsWith(location.origin + "/")) document.documentElement.classList.add("hop")
function paint() {
  painted = performance.now()
  paintPage()
  if (document.documentElement.style.getPropertyValue("--sky") !== "none") paintSky() // sky.ts takes it away once it has drawn
}
new MutationObserver(paint).observe(document.documentElement, { attributeFilter: ["class"] })
// Time goes on, also while nobody was looking
const go = () => { if (!document.hidden) daylight.show(daylight.hours, daylight.days) }
setInterval(go, 10000)
document.addEventListener("visibilitychange", go)
