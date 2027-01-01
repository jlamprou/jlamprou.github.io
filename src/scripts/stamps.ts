import { peregrine } from "./birds"
// Everything that flies is a stamp: a small picture that is put on the sky somewhere, turned and stretched. A list of
// them goes to the graphics card, which puts them all on the sky in one go. The sky and its birds have to be one
// picture: a second one that covers the whole screen, even an empty one, makes browsers drop half of theirs while scrolling.

export const VALUES = 12, MOST = 1600
// The kinds of stamps: a piece of the sheet, a bar with a soft edge, a ring
export const PIECE = 0, BAR = 1, RING = 2

// The sky, and with it the stamps, may be drawn in a worker, where there is no page
const blank = () => (typeof document === "undefined" ? new OffscreenCanvas(1, 1) : document.createElement("canvas")) as HTMLCanvasElement

export class Stamps {
  data = new Float32Array(VALUES * MOST)
  count = 0
  version = 0 // counts up with every new list
  width = 1 // the space that the positions are in, y pointing down
  height = 1
  veil = 0 // how much of them can be seen
  gold = [1, 0.77, 0.43]
  // The small pictures. One corner is kept free for the falcon: it has too many shapes for the sheet, so it is drawn anew every time
  sheet: HTMLCanvasElement | ImageBitmap = blank()
  drawn = 0 // counts up when the sheet changes
  falcon = blank()
  corner = [0, 0]
  span = 1 // how large that corner is
  pose = [1, 0, 1, 0, 0, 0] // how it flies: its length as a vector, which side is up, the wings, how far it dives, and whether it is dark

  clear() { this.count = 0; this.version++ }
  private pen?: CanvasRenderingContext2D
  drawFalcon() {
    const pen = (this.pen ??= this.falcon.getContext("2d", { willReadFrequently: true })!), [ax, ay, flat, angle, tuck, dark] = this.pose, half = this.span / 2
    if (this.falcon.width !== this.span) this.falcon.width = this.falcon.height = this.span
    pen.resetTransform()
    pen.clearRect(0, 0, this.span, this.span)
    pen.setTransform(ax, ay, ay * flat, -ax * flat, half, half)
    peregrine(pen, angle, tuck, !!dark)
  }
  // The middle, half of the length as a vector, the height as a share of the length (negative: upside down), what
  // to show, how solid, and behind which land it can be: nothing (0), the near trees, or all hills but the farthest
  add(x: number, y: number, ax: number, ay: number, flat: number, a: number, b: number, c: number, d: number, alpha: number, kind = PIECE, behind = 0) {
    if (this.count >= MOST) return
    const at = this.count++ * VALUES, to = this.data
    to[at] = x; to[at + 1] = y; to[at + 2] = ax; to[at + 3] = ay; to[at + 4] = flat
    to[at + 5] = a; to[at + 6] = b; to[at + 7] = c; to[at + 8] = d
    to[at + 9] = alpha; to[at + 10] = kind; to[at + 11] = behind
  }
}

export const STAMP_VERTEX = `#version 300 es
layout(location = 0) in vec2 middle;
layout(location = 1) in vec3 axis;
layout(location = 2) in vec4 what;
layout(location = 3) in vec3 how;
uniform vec2 space, sheetSize;
uniform float lift;
out vec2 c, at, piece; flat out vec4 shape; flat out vec3 tone; flat out float level;
void main() {
  c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 p = middle + axis.xy * c.x + vec2(axis.y, -axis.x) * axis.z * c.y;
  at = vec2(p.x / space.x, 1. - p.y / space.y + lift);
  piece = (what.xy + (c * .5 + .5) * what.zw) / sheetSize; shape = what; tone = how;
  // Small ones are taken from a smaller copy of the sheet, so that thin wings do not flicker
  level = max(0., log2(what.z / (2. * length(axis.xy))) - .25);
  gl_Position = vec4(at * 2. - 1., 0., 1.);
}`
export const STAMP_FRAGMENT = `#version 300 es
precision highp float;
in vec2 c, at, piece; flat in vec4 shape; flat in vec3 tone; flat in float level;
uniform sampler2D sheet, land;
uniform vec3 gold;
uniform float veil, sunk;
out vec4 color;
void main() {
  if (tone.y < .5) color = textureLod(sheet, piece, level);
  else if (tone.y < 1.5) color = vec4(1., .416, .302, 1.) * clamp(shape.x + .5 - abs(c.y) * shape.y, 0., 1.);
  else color = vec4(gold, 1.) * clamp(shape.z + .5 - abs(length(c) * shape.x - shape.y), 0., 1.);
  // What stands in front of it: the land knows how far away it is
  float v = (at.y - sunk) * 2.;
  if (tone.z > 0. && v > 0. && v < 1.) { vec4 l = textureLod(land, vec2(at.x, v), 0.); color *= 1. - l.a * step(l.b, tone.z); }
  color *= tone.x * veil;
}`

type Program = { made: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }
// Puts the stamps on what has been drawn so far. unit is a free place for the sheet, land the one of the land
export function stamper(gl: WebGL2RenderingContext, { made, at }: Program, unit: number, land: number) {
  const spots = gl.createVertexArray(), store = gl.createBuffer(), sheet = gl.createTexture()
  const places = Object.fromEntries(["space", "sheetSize", "lift", "gold", "veil", "sunk"].map((name) => [name, at(name)]))
  gl.bindVertexArray(spots)
  gl.bindBuffer(gl.ARRAY_BUFFER, store)
  gl.bufferData(gl.ARRAY_BUFFER, VALUES * MOST * 4, gl.DYNAMIC_DRAW)
  for (const [i, n, from] of [[0, 2, 0], [1, 3, 2], [2, 4, 5], [3, 3, 9]]) {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, VALUES * 4, from * 4)
    gl.vertexAttribDivisor(i, 1)
  }
  gl.bindVertexArray(null)
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, sheet)
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value)
  gl.useProgram(made)
  gl.uniform1i(at("sheet"), unit)
  gl.uniform1i(at("land"), land)
  let drawn = -1, version = -1

  return (list: Stamps, lift: number, sunk: number) => {
    if (!list.count || list.veil < 0.004) return
    if (list.version !== version) {
      version = list.version
      list.drawFalcon()
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      if (drawn !== list.drawn) { drawn = list.drawn; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, list.sheet); gl.generateMipmap(gl.TEXTURE_2D) }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, list.corner[0], list.corner[1], gl.RGBA, gl.UNSIGNED_BYTE, list.falcon)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      gl.bindBuffer(gl.ARRAY_BUFFER, store)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, list.data, 0, list.count * VALUES)
      gl.bindBuffer(gl.ARRAY_BUFFER, null)
    }
    gl.useProgram(made)
    gl.uniform2f(places.space, list.width, list.height)
    gl.uniform2f(places.sheetSize, list.sheet.width, list.sheet.height)
    gl.uniform1f(places.lift, lift)
    gl.uniform1f(places.sunk, sunk)
    gl.uniform1f(places.veil, list.veil)
    gl.uniform3fv(places.gold, list.gold)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(spots)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.count)
    gl.bindVertexArray(null)
    gl.disable(gl.BLEND)
  }
}

// The same without the graphics card's help, for browsers that cannot draw the sky, or not yet
// busy: nothing may go through the graphics card. lift: how far the land has risen, and the birds with it
export function handStamper(canvas: HTMLCanvasElement | OffscreenCanvas, busy: boolean) {
  const g = canvas.getContext("2d", { willReadFrequently: busy }) as CanvasRenderingContext2D
  return (list: Stamps, lift = 0) => {
    // Without the graphics card the largest screens would be too slow, so they get fewer dots
    const k = busy ? Math.min(1, Math.sqrt(4e6 / (list.width * list.height))) : 1, width = Math.round(list.width * k), height = Math.round(list.height * k)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    g.resetTransform()
    g.clearRect(0, 0, width, height)
    list.drawFalcon()
    const gold = `rgb(${list.gold.map((v) => Math.round(v * 255)).join(" ")})`
    for (let i = 0; i < list.count; i++) {
      const [x, top, ax, ay, flat, a, b, c, d, alpha, kind] = list.data.subarray(i * VALUES, (i + 1) * VALUES), y = top - lift * list.height
      g.globalAlpha = Math.max(0, Math.min(1, alpha * list.veil))
      g.setTransform(ax * k, ay * k, ay * flat * k, -ax * flat * k, x * k, y * k)
      if (kind === PIECE) {
        const own = a === list.corner[0] && b === list.corner[1]
        g.drawImage(own ? list.falcon : list.sheet, own ? 0 : a, own ? 0 : b, c, d, -1, -1, 2, 2)
      } else if (kind === BAR) {
        g.fillStyle = "#ff6a4d"
        g.fillRect(-1, -a / b, 2, (2 * a) / b)
      } else {
        g.setTransform(k, 0, 0, k, 0, 0)
        g.strokeStyle = gold
        g.lineWidth = c * 2
        g.beginPath()
        g.arc(x, y, b, 0, 7)
        g.stroke()
      }
    }
  }
}
