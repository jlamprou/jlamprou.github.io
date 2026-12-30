import { DT, type Sky, type Thought } from "./hunt-sim"

// Puts into words what an animal is doing and why. What it does is measured from its flight, not taken from
// its network; a reason is only named when, without it, the animal would do less of what it is doing.
// Everything is averaged over a fifth of a second: single decisions jump around too much to follow.
const SOFT = 0.3, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const size = (v: number[]) => Math.hypot(v[0], v[1]) + Math.abs(v[2]) * 0.5

export class Reading {
  thought: Thought | undefined
  say = [0, 0, 0] // the averaged decision
  parts = [0, 1, 2, 3].map(() => [0, 0, 0]) // what each reason adds to it
  weight = [0, 0, 0, 0]
  main = 0
  text = ""
  dial = ["", ""]
  target = -1
  turn = 0 // measured, in radians a second; left is positive
  gain = 0 // measured change of speed
  private tick = -99
  private heading = 0
  private speed = 0
  private wish = ""
  private wished = 0
  private since = -99
  private marks = new Map<number, number>()
  private end = 0 // when the last dive ended
  private diving = false
  private got = 0
  private gap = 0
  private closing = 0

  constructor(readonly who: number, readonly falconry: boolean) {}

  caught() { this.got++ }

  update(sky: Sky, brain: Float32Array, hunter: Float32Array, flown: boolean) {
    const passed = (sky.tick - this.tick) * DT, first = !this.thought
    if (!first && passed < 0.05) return
    this.tick = sky.tick
    const t = (this.thought = this.falconry ? sky.falconThought(hunter) : sky.birdThought(this.who, brain)), soft = first ? 1 : SOFT
    for (let j = 0; j < 3; j++) {
      this.say[j] += (t.say[j] - this.say[j]) * soft
      for (let k = 0; k < 4; k++) this.parts[k][j] += (t.say[j] - t.without[k][j] - this.parts[k][j]) * soft
    }
    this.weight = this.parts.map(size)
    // The flight itself
    const { falcon: f } = sky, i = this.who, x = this.falconry ? f.x : sky.pos[i * 2], y = this.falconry ? f.y : sky.pos[i * 2 + 1], vx = this.falconry ? f.vx : sky.vel[i * 2], vy = this.falconry ? f.vy : sky.vel[i * 2 + 1]
    const heading = Math.atan2(vy, vx), speed = Math.hypot(vx, vy)
    if (!first) {
      this.turn += (wrap(heading - this.heading) / passed - this.turn) * SOFT
      this.gain += ((speed - this.speed) / passed - this.gain) * SOFT
    }
    this.heading = heading
    this.speed = speed
    // The main reason is the one that pushes the most towards what it does; it only changes for a clearly better one
    const long = Math.hypot(...this.say) || 1, helps = this.parts.map((p) => (p[0] * this.say[0] + p[1] * this.say[1] + p[2] * this.say[2]) / long), best = helps.indexOf(Math.max(...helps))
    if (first || helps[best] > helps[this.main] * 1.25 + 0.03) this.main = best

    const now = sky.tick * DT, urgent = this.falconry ? this.hunts(sky, x, y, vx, vy, now, flown) : this.flies(sky, x, y, helps)
    // A sentence has to stay true for a moment before it is shown, and then stays long enough to be read
    if (this.said !== this.wish) { this.wish = this.said; this.wished = now }
    if (this.text !== this.said && (first || (urgent && now - this.since > 0.25) || (now - this.wished > 0.12 && now - this.since > (this.falconry || Math.hypot(f.x - x, f.y - y) < 1 ? 0.45 : 0.8)))) { this.text = this.said; this.since = now }
    // The word at the dial is short, so it may follow more closely
    if (this.words[0] !== this.dial[0] || this.words[1] !== this.dial[1]) { if (first || this.falconry || ++this.late > 2) { this.dial = this.words; this.late = 0 } } else this.late = 0
  }
  private late = 0
  private said = ""
  private words = ["", ""]

  // How a bird flies. helps: how much each reason (falcon, neighbours, edge, own speed) pushes the way it goes
  private flies(sky: Sky, x: number, y: number, helps: number[]) {
    const { falcon: f, pos, vel, whom } = sky, { turn, gain, main } = this, turning = Math.abs(turn) > 0.7, faster = gain > 0.3, slower = gain < -0.3
    this.words = [turning ? `${Math.abs(turn) > 2.6 ? "Hard " : ""}${turn > 0 ? "left" : "right"}`.replace(/^./, (c) => c.toUpperCase()) : "Straight", faster ? "faster" : slower ? "slower" : ""]
    const far = Math.hypot(f.x - x, f.y - y), side = wrap(Math.atan2(f.y - y, f.x - x) - this.heading), away = Math.abs(side) > 2.1
    const mates = [...whom].filter((j) => j >= 0), n = mates.length, ahead = n ? wrap(Math.atan2(mates.reduce((a, j) => a + pos[j * 2 + 1], 0) / n - y, mates.reduce((a, j) => a + pos[j * 2], 0) / n - x) - this.heading) : 0
    const theirs = n ? wrap(Math.atan2(mates.reduce((a, j) => a + vel[j * 2 + 1], 0), mates.reduce((a, j) => a + vel[j * 2], 0)) - this.heading) : 0
    const edge = Math.min(sky.W - Math.abs(x), sky.H - Math.abs(y)), nose = Math.sign(turn), strong = [...this.weight.keys()].sort((a, b) => this.weight[b] - this.weight[a]), names = ["the falcon", "its neighbours", "the edge of the sky", "its own speed"]
    const [p, q] = [this.parts[strong[0]], this.parts[strong[1]]]
    const say = (text: string) => { this.said = text }
    if (f.dash > 0 && far < 0.6 && helps[0] > 0.2) { say(turning ? "Dodging a dive!" : "A dive, close by!"); return true }
    // Two strong reasons against each other, and it goes neither way
    if (!turning && this.weight[strong[1]] > 0.4 && strong[1] !== 3 && strong[0] !== 3 && p[0] * q[0] < -0.12) say(`Torn between ${names[Math.min(strong[0], strong[1])]} and ${names[Math.max(strong[0], strong[1])]}.`)
    else if (main === 0 && far < 1 && helps[0] > 0.1) say(away ? "Fleeing from the falcon." : turning && nose !== Math.sign(side) ? "Turning away from the falcon." : turning ? "Swerving around the falcon." : faster ? "Speeding up because of the falcon." : "Keeping an eye on the falcon.")
    else if (main === 2 && edge < 0.35 && helps[2] > 0.1) say(turning ? "Turning away from the edge of the sky." : "Following the edge of the sky.")
    else if (main === 1 && n && helps[1] > 0.08) say(
      turning && nose === Math.sign(ahead) && Math.abs(ahead) > 0.35 ? "Turning to join its neighbours." : turning && nose === Math.sign(theirs) ? "Turning with its neighbours." : turning ? "Making room for its neighbours."
      : faster ? "Speeding up to stay with its neighbours." : slower ? "Slowing down for its neighbours." : "Flying along with its neighbours.")
    else say(turning ? `Drifting ${turn > 0 ? "left" : "right"}.` : faster ? "Picking up speed." : slower ? "Easing off." : n > 1 ? `Cruising with ${n} neighbours.` : n ? "Cruising with one neighbour." : "Cruising alone.")
    return false
  }

  private hunts(sky: Sky, x: number, y: number, vx: number, vy: number, now: number, flown: boolean) {
    const { falcon: f, pos } = sky, t = this.thought!, say = (text: string) => { this.said = text }
    // The target is the bird that mattered the most over the last moments
    for (const [i, v] of this.marks) { if (v < 0.05) this.marks.delete(i); else this.marks.set(i, v * 0.8) }
    if (t.target >= 0) this.marks.set(t.target, (this.marks.get(t.target) ?? 0) + 0.2)
    const top = [...this.marks].sort((a, b) => b[1] - a[1])[0]
    if (top && (!this.marks.has(this.target) || top[1] > this.marks.get(this.target)! * 1.3)) { this.target = top[0]; this.gap = 0 }
    const dx = this.target < 0 ? 0 : pos[this.target * 2] - x, dy = this.target < 0 ? 0 : pos[this.target * 2 + 1] - y, far = Math.hypot(dx, dy) || 1e-6, fast = Math.hypot(vx, vy) || 1e-6
    this.closing = this.gap ? this.closing + ((this.gap - far) / 0.05 - this.closing) * SOFT : 0
    this.gap = far
    const wants = Math.hypot(this.say[0], this.say[1]) || 1e-6, at = (this.say[0] * dx + this.say[1] * dy) / wants / far, flies = (vx * dx + vy * dy) / fast / far
    const loud = t.around.indexOf(Math.max(...t.around)), crowd = ((loud + 0.5) / t.around.length) * 2 * Math.PI, thither = Math.cos(crowd - Math.atan2(this.say[1], this.say[0]))
    const edge = Math.min(sky.W - Math.abs(x), sky.H - Math.abs(y))
    this.words = [f.dash > 0 ? "Diving" : f.wait > 0 ? `Rests ${Math.ceil(f.wait * 5) / 5 > 1.8 ? "1.8" : (Math.ceil(f.wait * 5) / 5).toFixed(1)} s` : `Dive ${Math.round(this.say[2] * 100)}%`, ""]
    if (f.dash > 0) {
      if (!this.diving) this.got = 0
      this.diving = true
      say(this.got ? `Got ${this.got === 1 ? "one" : this.got}!` : "Diving!")
      return true
    }
    if (this.diving) { this.diving = false; this.end = now }
    if (now - this.end < 0.6 && this.end) { say(this.got ? `Got ${this.got === 1 ? "one" : this.got}!` : now - this.end > 0.2 ? "Missed." : "Diving!"); return true }
    const doing = at > 0.7 && flies > 0.7 && this.closing > 0.2 ? "Closing in on the marked bird."
      : at > 0.7 ? (flies > 0.7 ? "Chasing the marked bird." : "Turning towards the marked bird.")
      : this.main === 3 && edge < 0.5 ? "Turning away from the edge of the sky."
      : this.main === 2 && thither > 0.6 ? "Heading for a crowd further away."
      : "Positioning itself among several birds."
    say(flown ? `You are flying. It would be ${doing[0].toLowerCase()}${doing.slice(1)}` : doing)
    return false
  }
}
