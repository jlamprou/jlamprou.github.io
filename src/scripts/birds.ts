// How the animals look: seen from the side, like the landscape. x runs along the flight and y to the back,
// in body lengths.

// A wing as a flat shape in space: [distance from the body, forward]. It is hinged at the shoulder and seen
// from the side and a little from above, so the far wing (side 1) shows higher than the near one (side -1).
// Pairs are curves (bend, then end); single points are straight edges. fold lays it along the body.
type Outline = number[][]
function wing(g: CanvasRenderingContext2D, shape: Outline, x: number, angle: number, side: number, fold = 0) {
  const lift = Math.sin(angle) * 0.95 + side * 0.5 * Math.cos(angle), sweep = 0.2 + 0.1 * Math.sin(angle)
  const at = (s: number, f: number) => {
    const px = x + f - s * sweep, py = 0.06 + s * lift + f * 0.1
    return [px + (x + 0.2 + f * 0.3 - s * 0.72 - px) * fold, py + (0.08 + f * 0.22 - py) * fold] as const
  }
  g.beginPath()
  g.moveTo(...at(shape[0][0], shape[0][1]))
  for (const p of shape.slice(1)) {
    if (p.length === 4) g.quadraticCurveTo(...at(p[0], p[1]), ...at(p[2], p[3]))
    else g.lineTo(...at(p[0], p[1]))
  }
  g.fill()
}
// Wings go higher than they go low, and the way down is the slower half of the beat
export const beating = (t: number) => 0.24 + 0.86 * Math.sin(t + 0.35 * Math.sin(t))

// A starling: a plump body, a short tail and broad pointed wings
const STARLING: Outline = [[0, 0.26], [0.42, 0.4, 0.62, 0.27], [0.95, 0.12, 1.2, -0.22], [0.8, -0.14, 0.5, -0.14], [0.2, -0.16, 0, -0.24]]
export function starling(g: CanvasRenderingContext2D, angle: number, [body, shade]: string[]) {
  g.fillStyle = shade
  wing(g, STARLING, 0.12, angle, 1)
  g.fillStyle = body
  g.beginPath()
  g.moveTo(0.78, 0.02)
  g.quadraticCurveTo(0.62, 0.17, 0.44, 0.17)
  g.quadraticCurveTo(0.05, 0.2, -0.32, 0.06)
  g.lineTo(-0.7, 0.11)
  g.lineTo(-0.66, -0.07)
  g.quadraticCurveTo(-0.3, -0.08, -0.1, -0.16)
  g.quadraticCurveTo(0.35, -0.26, 0.58, -0.02)
  g.fill()
  wing(g, STARLING, 0.02, angle, -1)
}

// A peregrine: long wings with dark ends, a dark hood, a pale chest; the wings fold in a dive (tuck 1)
const PEREGRINE: Outline = [[0, 0.3], [0.4, 0.5, 0.74, 0.4], [1.25, 0.22, 1.78, -0.28], [1.38, -0.16], [1.36, -0.27], [1.04, -0.12], [1.02, -0.22], [0.5, -0.14, 0, -0.26]]
const HAND: Outline = [[0.92, 0.33], [1.33, 0.15, 1.78, -0.28], [1.38, -0.16], [1.36, -0.27], [1.04, -0.13], [1.08, 0.1, 0.92, 0.33]]
export function peregrine(g: CanvasRenderingContext2D, angle: number, tuck: number, dark: boolean) {
  const [coral, deep, shade, dusk, pale] = dark ? ["#ff6a4d", "#8e2a2c", "#c04634", "#6d2029", "#ffd2a0"] : ["#ff6a4d", "#8a2a26", "#d4553f", "#7a2622", "#ffe6c8"]
  g.fillStyle = shade
  wing(g, PEREGRINE, 0.16, angle, 1, tuck)
  g.fillStyle = dusk
  wing(g, HAND, 0.16, angle, 1, tuck)
  g.fillStyle = deep
  g.beginPath() // tail, a little spread
  g.moveTo(-0.2, 0.1)
  g.lineTo(-0.92, 0.16 - 0.06 * tuck)
  g.lineTo(-0.96, -0.02)
  g.lineTo(-0.86, -0.12 + 0.06 * tuck)
  g.lineTo(-0.2, -0.12)
  g.fill()
  g.fillStyle = coral
  g.beginPath()
  g.moveTo(0.72, 0.12)
  g.quadraticCurveTo(0.4, 0.26, 0, 0.18)
  g.quadraticCurveTo(-0.3, 0.12, -0.5, 0.06)
  g.lineTo(-0.5, -0.07)
  g.quadraticCurveTo(0.1, -0.1, 0.72, 0.12)
  g.fill()
  g.fillStyle = pale
  g.beginPath() // chest
  g.moveTo(0.74, 0.02)
  g.quadraticCurveTo(0.5, -0.32, 0.02, -0.24)
  g.quadraticCurveTo(-0.3, -0.18, -0.5, -0.07)
  g.quadraticCurveTo(0.1, 0.04, 0.74, 0.06)
  g.fill()
  g.fillStyle = deep
  g.beginPath() // hood, with the hooked beak and the dark stripe below the eye
  g.moveTo(0.46, 0.2)
  g.quadraticCurveTo(0.66, 0.3, 0.8, 0.16)
  g.quadraticCurveTo(0.92, 0.1, 0.9, -0.04)
  g.quadraticCurveTo(0.84, 0.02, 0.76, 0.02)
  g.lineTo(0.68, -0.1)
  g.quadraticCurveTo(0.64, 0.05, 0.46, 0.2)
  g.fill()
  g.fillStyle = coral
  wing(g, PEREGRINE, 0.04, angle, -1, tuck)
  g.fillStyle = deep
  wing(g, HAND, 0.04, angle, -1, tuck)
}
