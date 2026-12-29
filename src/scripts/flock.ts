// The site background: a murmuration of starlings at dusk.
// There is no leader. Every bird reacts only to about seven others close to it, as real
// starlings do, plus the wind and a loose pull towards the roost. The pointer is a falcon.

const RADIUS = 0.14 // how far a bird sees; the screen is 2 units high
const NEAR = 7
const BOX = { x: 4.4, y: 1.7, z: 1.3 }

const SKY_VERTEX = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`

const SKY = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform float time, aspect, glow;
uniform vec3 top, low, sun;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return v; }
void main() {
  vec2 p = vec2((uv.x - .5) * aspect, uv.y);
  vec3 c = mix(low, top, smoothstep(0., .85, uv.y));
  float d = length((p - vec2(aspect * .2, -.12)) * vec2(.55, 1.));
  float drift = clouds(vec2(p.x * 1.1 + time * .012, p.y * 4.2 - time * .004) + clouds(p * 1.6 + time * .008) * .9);
  float light = exp(-d * d * 3.2);
  c = mix(c, sun, light * glow * (.5 + .8 * drift));
  c = mix(c, sun, smoothstep(.5, .85, drift) * exp(-uv.y * 2.2) * .22 * glow);
  color = vec4(c + (hash(gl_FragCoord.xy) - .5) / 160., 1.);
}`

const BIRD_VERTEX = `#version 300 es
layout(location = 0) in vec3 shape; // x: along the wing, y: along the body, z: 1 at the wing tip
layout(location = 1) in vec3 place;
layout(location = 2) in vec3 speed;
layout(location = 3) in float beat;
uniform float aspect, time, size;
uniform vec2 text; // left and right edge of the text, on screen
out float shade; out float depth; out float clear;
void main() {
  float view = 3.2 / (3.2 - place.z);
  vec2 dir = normalize(speed.xy + vec2(1e-5, 0.));
  vec2 side = vec2(-dir.y, dir.x);
  float pace = length(speed);
  // Flap in bursts, glide in between
  float flap = sin(time * 17. + beat * 40.) * smoothstep(-.3, .4, sin(time * 1.3 + beat * 6.3));
  float bank = clamp(abs(speed.z) / pace, 0., 1.);
  float span = mix(.62, 1., bank) * (1. - .38 * shape.z * abs(flap));
  float body = mix(1., .6, bank);
  vec2 at = place.xy * view + (side * shape.x * span + dir * (shape.y * body - shape.z * .12 * flap)) * size * view;
  gl_Position = vec4(at.x / aspect, at.y, 0., 1.);
  // Dimmer behind the text
  float x = at.x / aspect;
  clear = 1. - .62 * smoothstep(text.x - .05, text.x + .01, x) * (1. - smoothstep(text.y - .01, text.y + .05, x));
  shade = .5 + .5 * flap * shape.z * .5 + bank * .5 - .25;
  depth = clamp((place.z + BOXZ) / (2. * BOXZ), 0., 1.);
}`.replaceAll("BOXZ", BOX.z.toFixed(2))

const BIRD = `#version 300 es
precision highp float;
in float shade; in float depth; in float clear; out vec4 color;
uniform vec3 far, near;
uniform float fade;
void main() { color = vec4(mix(far, near, clamp(shade * .55 + depth * .5, 0., 1.)), 1.) * (mix(.42, .95, depth) * fade * clear); }`

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
const THEMES = {
  dark: { top: rgb("#0f0616"), low: rgb("#2b1233"), sun: rgb("#d9523c"), far: rgb("#a34d5e"), near: rgb("#ffc4ae"), glow: 0.46, reading: 0.6 },
  light: { top: rgb("#ffffff"), low: rgb("#fff1ea"), sun: rgb("#ffa98d"), far: rgb("#d9705a"), near: rgb("#a82c16"), glow: 0.6, reading: 0.85 },
}
type Look = typeof THEMES.dark

export function startFlock(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" })
  if (!gl) return // the CSS background stays

  const program = (vertex: string, fragment: string) => {
    const p = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const s = gl.createShader(type)!
      gl.shaderSource(s, code)
      gl.compileShader(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null
  }
  const sky = program(SKY_VERTEX, SKY), birds = program(BIRD_VERTEX, BIRD)
  if (!sky || !birds) return
  const at = new Map<string, WebGLUniformLocation | null>()
  const u = (p: WebGLProgram, name: string) => {
    const key = (p === sky ? "s" : "b") + name
    if (!at.has(key)) at.set(key, gl.getUniformLocation(p, name))
    return at.get(key)!
  }

  let count = innerWidth < 700 ? 2600 : innerWidth < 1500 ? 6500 : 10000
  const pos = new Float32Array(count * 3), vel = new Float32Array(count * 3), acc = new Float32Array(count * 3)
  const beat = Float32Array.from({ length: count }, Math.random)

  // Neighbour search grid
  const nx = Math.ceil((2 * BOX.x) / RADIUS), ny = Math.ceil((2 * BOX.y) / RADIUS), nz = Math.ceil((2 * BOX.z) / RADIUS)
  const head = new Int32Array(nx * ny * nz), crowd = new Uint16Array(nx * ny * nz), next = new Int32Array(count)

  let aspect = 1, clock = 40 + Math.random() * 200, turn = 0
  const falcon = { x: 0, y: 0, on: 0 }

  // The roost wanders over the whole page, on a path that never quite repeats
  const roost = { x: 0, y: 0, rx: 1, ry: 0.4 }
  function moveRoost() {
    const t = clock
    roost.x = aspect * (0.62 * Math.sin(t * 0.11) + 0.16 * Math.sin(t * 0.047 + 2))
    roost.y = 0.34 * Math.sin(t * 0.17 + 1) + 0.14 * Math.sin(t * 0.071)
    roost.rx = Math.min(1.35, aspect * 0.55) * (1 + 0.2 * Math.sin(t * 0.13))
    roost.ry = 0.52 * (1 + 0.2 * Math.sin(t * 0.23))
  }

  function scatter() {
    moveRoost()
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()), k = i * 3
      pos[k] = roost.x + Math.cos(a) * r * roost.rx
      pos[k + 1] = roost.y + Math.sin(a) * r * roost.ry
      pos[k + 2] = (Math.random() - 0.5) * 0.9
      vel[k] = 0.4 + Math.random() * 0.1
      vel[k + 1] = (Math.random() - 0.5) * 0.1
      vel[k + 2] = (Math.random() - 0.5) * 0.3
    }
  }

  const cell = (x: number, y: number, z: number) => {
    const i = Math.min(nx - 1, Math.max(0, ((x + BOX.x) / RADIUS) | 0))
    const j = Math.min(ny - 1, Math.max(0, ((y + BOX.y) / RADIUS) | 0))
    const l = Math.min(nz - 1, Math.max(0, ((z + BOX.z) / RADIUS) | 0))
    return i + nx * (j + ny * l)
  }

  function step(dt: number) {
    clock += dt
    turn ^= 1
    moveRoost()
    head.fill(-1)
    crowd.fill(0)
    for (let i = 0; i < count; i++) {
      const c = cell(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
      next[i] = head[c]
      head[c] = i
      crowd[c]++
    }
    const t = clock
    // Half the birds look around on each frame; all of them fly
    for (let i = turn; i < count; i += 2) {
      const k = i * 3, x = pos[k], y = pos[k + 1], z = pos[k + 2]
      let n = 0, seen = 0, vx = 0, vy = 0, vz = 0, cx = 0, cy = 0, cz = 0, sx = 0, sy = 0, sz = 0
      const start = (Math.random() * 27) | 0
      const ci = ((x + BOX.x) / RADIUS) | 0, cj = ((y + BOX.y) / RADIUS) | 0, cl = ((z + BOX.z) / RADIUS) | 0
      for (let q = 0; q < 27 && n < NEAR; q++) {
        const w = q === 0 ? 13 : (start + q * 10) % 27
        const a = ci + (w % 3) - 1, b = cj + (((w / 3) | 0) % 3) - 1, c = cl + ((w / 9) | 0) - 1
        if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue
        for (let j = head[a + nx * (b + ny * c)]; j >= 0 && n < NEAR && seen < 40; j = next[j]) {
          if (j === i) continue
          seen++
          const m = j * 3, dx = pos[m] - x, dy = pos[m + 1] - y, dz = pos[m + 2] - z, d = dx * dx + dy * dy + dz * dz
          if (d > RADIUS * RADIUS) continue
          n++
          vx += vel[m]; vy += vel[m + 1]; vz += vel[m + 2]
          cx += dx; cy += dy; cz += dz
          const push = 1 / (d + 0.00012)
          sx -= dx * push; sy -= dy * push; sz -= dz * push
        }
      }
      let ax = 0, ay = 0, az = 0
      if (n) {
        ax = (vx / n - vel[k]) * 2.4 + (cx / n) * 0.9 + (sx / n) * 0.034
        ay = (vy / n - vel[k + 1]) * 2.4 + (cy / n) * 0.9 + (sy / n) * 0.034
        az = (vz / n - vel[k + 2]) * 2.4 + (cz / n) * 0.9 + (sz / n) * 0.034
      }
      // Crowding: drift from packed air towards open air
      if (ci > 0 && cj > 0 && cl > 0 && ci < nx - 1 && cj < ny - 1 && cl < nz - 1) {
        const here = ci + nx * (cj + ny * cl), press = Math.max(0, Math.min(0.05, (crowd[here] - 9) * 0.003))
        ax += Math.max(-2.5, Math.min(2.5, (crowd[here - 1] - crowd[here + 1]) * press))
        ay += Math.max(-2.5, Math.min(2.5, (crowd[here - nx] - crowd[here + nx]) * press))
        az += Math.max(-2.5, Math.min(2.5, (crowd[here - nx * ny] - crowd[here + nx * ny]) * press))
      }
      // Wind: slow waves that fold the flock into sheets and ribbons
      ax += 0.6 * Math.sin(y * 3.4 + t * 0.7) + 0.35 * Math.sin(z * 4.3 - t * 0.5)
      ay += 0.7 * Math.sin(x * 2.6 - t * 0.6) * Math.cos(z * 2.1 + t * 0.3)
      az += 0.55 * Math.sin(x * 2.4 + y * 2.2 + t * 0.45)
      // Roost: ignored nearby, stronger the further a bird strays
      const rx = (roost.x - x) / roost.rx, ry = (roost.y - y) / roost.ry, rz = -z / 0.5
      const far = Math.sqrt(rx * rx + ry * ry + rz * rz), pull = far > 0.45 ? Math.min(3, (far - 0.45) * 1.9) / far : 0
      ax += rx * pull; ay += ry * pull; az += rz * pull
      if (falcon.on > 0.01) {
        const fx = x - falcon.x, fy = y - falcon.y, d = fx * fx + fy * fy
        if (d < 0.2) { const f = (falcon.on * 7 * (1 - d / 0.2)) / (Math.sqrt(d) + 0.05); ax += fx * f; ay += fy * f; az += (z < 0 ? -1 : 1) * f * 0.12 }
      }
      acc[k] = ax; acc[k + 1] = ay; acc[k + 2] = az
    }
    for (let i = 0; i < count; i++) {
      const k = i * 3
      let x = vel[k] + acc[k] * dt, y = vel[k + 1] + acc[k + 1] * dt, z = vel[k + 2] + acc[k + 2] * dt
      y *= 1 - 0.35 * dt // birds prefer level flight
      const s = Math.sqrt(x * x + y * y + z * z) || 1, want = Math.min(0.95, Math.max(0.42, s)) / s
      x *= want; y *= want; z *= want
      vel[k] = x; vel[k + 1] = y; vel[k + 2] = z
      pos[k] = Math.min(BOX.x, Math.max(-BOX.x, pos[k] + x * dt))
      pos[k + 1] = Math.min(BOX.y, Math.max(-BOX.y, pos[k + 1] + y * dt))
      pos[k + 2] = Math.min(BOX.z, Math.max(-BOX.z, pos[k + 2] + z * dt))
    }
    falcon.on *= 1 - 1.6 * dt
  }

  // Geometry: two swept wings and a slim body
  const empty = gl.createVertexArray(), flight = gl.createVertexArray()
  gl.bindVertexArray(flight)
  const attribute = (slot: number, size: number, data: Float32Array, each: number) => {
    const b = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, data, each && size > 1 ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW)
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 0, 0)
    gl.vertexAttribDivisor(slot, each)
    return b
  }
  attribute(0, 3, new Float32Array([0, 0.3, 0, 0, -0.18, 0, 1, -0.32, 1, 0, 0.3, 0, 0, -0.18, 0, -1, -0.32, 1, 0, 0.62, 0, 0.13, -0.05, 0, -0.13, -0.05, 0, 0.13, -0.05, 0, -0.13, -0.05, 0, 0, -0.6, 0]), 0)
  const posBuffer = attribute(1, 3, pos, 1), velBuffer = attribute(2, 3, vel, 1)
  attribute(3, 1, beat, 1)

  const isDark = () => document.documentElement.classList.contains("dark")
  let look: Look = structuredClone(isDark() ? THEMES.dark : THEMES.light)
  let fade = 1, dusk = 1

  function draw(ease: number) {
    const to = isDark() ? THEMES.dark : THEMES.light
    for (const key of ["top", "low", "sun", "far", "near"] as const) look[key] = look[key].map((v, i) => v + (to[key][i] - v) * ease)
    look.glow += (to.glow - look.glow) * ease
    // The flock steps back once you scroll down to read
    const down = Math.min(1, scrollY / (innerHeight * 0.7))
    fade += (1 - (1 - to.reading) * down - fade) * ease
    dusk += (1 - 0.5 * down - dusk) * ease

    gl!.viewport(0, 0, canvas.width, canvas.height)
    gl!.disable(gl!.BLEND)
    gl!.useProgram(sky)
    gl!.bindVertexArray(empty)
    gl!.uniform1f(u(sky!, "time"), clock)
    gl!.uniform1f(u(sky!, "aspect"), aspect)
    gl!.uniform1f(u(sky!, "glow"), look.glow * dusk)
    for (const key of ["top", "low", "sun"] as const) gl!.uniform3fv(u(sky!, key), look[key])
    gl!.drawArrays(gl!.TRIANGLES, 0, 3)

    gl!.enable(gl!.BLEND)
    gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA)
    gl!.useProgram(birds)
    gl!.bindVertexArray(flight)
    gl!.bindBuffer(gl!.ARRAY_BUFFER, posBuffer)
    gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, pos)
    gl!.bindBuffer(gl!.ARRAY_BUFFER, velBuffer)
    gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, vel)
    gl!.uniform1f(u(birds!, "time"), clock)
    gl!.uniform1f(u(birds!, "aspect"), aspect)
    gl!.uniform1f(u(birds!, "size"), Math.max(0.0095, 7 / innerHeight))
    gl!.uniform1f(u(birds!, "fade"), fade)
    gl!.uniform2f(u(birds!, "text"), words[0], words[1] + (words[2] - words[1]) * (opening ? down : 1))
    gl!.uniform3fv(u(birds!, "far"), look.far)
    gl!.uniform3fv(u(birds!, "near"), look.near)
    gl!.drawArraysInstanced(gl!.TRIANGLES, 0, 12, count)
  }

  let frame = 0, last = 0, slow = 0
  const calm = matchMedia("(prefers-reduced-motion: reduce)")
  const paused = () => (localStorage.motion ? localStorage.motion === "off" : calm.matches)

  function loop(now: number) {
    frame = 0
    const took = now - last
    last = now
    if (took < 100) {
      // On a slow machine, fly fewer birds
      slow = slow * 0.97 + (took > 26 ? 1 : 0) * 0.03
      if (slow > 0.6 && count > 1200) { count = Math.round(count * 0.75); slow = 0 }
      step(Math.min(0.033, took / 1000))
    }
    draw(0.08)
    if (!paused() && !document.hidden) frame = requestAnimationFrame(loop)
  }
  const wake = () => {
    if (paused()) { cancelAnimationFrame(frame); frame = 0; requestAnimationFrame(() => draw(1)) }
    else if (!frame && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(loop) }
  }

  // Left edge of the text, then its right edge on the opening screen and further down
  const words = [-1, 1, 1], opening = document.querySelector(".hero")
  const resize = () => {
    const column = document.querySelector(".top .wrap")?.getBoundingClientRect()
    if (column) {
      words[0] = (column.left / innerWidth) * 2 - 1
      words[1] = ((column.left + column.width * (innerWidth < 900 ? 1 : 0.55)) / innerWidth) * 2 - 1
      words[2] = (column.right / innerWidth) * 2 - 1
    }
    const ratio = Math.min(devicePixelRatio, innerWidth > 2000 ? 1.25 : 2)
    canvas.width = Math.round(canvas.clientWidth * ratio)
    canvas.height = Math.round(canvas.clientHeight * ratio)
    aspect = canvas.width / canvas.height
    if (!frame) draw(1)
  }

  aspect = canvas.clientWidth / canvas.clientHeight
  scatter()
  for (let i = 0; i < 45; i++) step(0.033)
  resize()
  canvas.classList.add("on")
  wake()

  addEventListener("resize", resize)
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return
    falcon.x = ((e.clientX / innerWidth) * 2 - 1) * aspect
    falcon.y = 1 - (e.clientY / innerHeight) * 2
    falcon.on = 1
  }, { passive: true })
  addEventListener("scroll", () => { if (paused()) wake() }, { passive: true })
  document.addEventListener("visibilitychange", wake)
  calm.addEventListener("change", wake)
  new MutationObserver(() => { if (paused()) wake() }).observe(document.documentElement, { attributeFilter: ["class"] })
  canvas.addEventListener("webglcontextlost", () => { cancelAnimationFrame(frame); canvas.classList.remove("on") })

  const button = document.getElementById("motion")
  const label = () => { if (button) button.textContent = paused() ? "Play background" : "Pause background" }
  if (button) {
    button.hidden = false
    button.addEventListener("click", () => { localStorage.motion = paused() ? "on" : "off"; label(); wake() })
  }
  label()
}
