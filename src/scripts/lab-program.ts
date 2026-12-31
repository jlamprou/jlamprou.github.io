import type { Side } from "../bench/play"
import type { Plan } from "../bench/save"
import type { Stage } from "./lab-shelf"
import { OLD, OTHER, OWN } from "./lab-foes"
// What the buttons say, as a train.py and a model.py. There is only one way to train here: these files are what runs, and
// whoever looks at them can change anything
const MARK = "# What the buttons say"
export const MINE = "mine.onnx", BEFORE = "earlier/*.onnx"
export const RECIPE = /(?:^# What the buttons say[^\n]*\nLESSONS = \[[^]*?^\]\n+)?^def recipe\([^]*?(?=^[^\s])/m
const num = (v: number) => String(+v.toPrecision(4)), text = (s: string) => JSON.stringify(s), yes = (v?: boolean) => (v ? "True" : "False")
type Shares = { id: string; share: number }[]
// How Python calls them. In an arms race yours learns at the same time, otherwise it is a file next to train.py
export const called = (id: string, race: boolean) => (id === OWN ? (race ? "rival" : MINE) : id === OLD ? (race ? "rival, earlier" : BEFORE) : id)
type Way = { stages: Stage[]; panel: Record<Side, string[]>; base: Record<string, string>; world?: string }

export function program(side: Side, { stages, panel, base, world }: Way): Record<string, string> {
  const now = stages.at(-1)!, last = now.plan, other = OTHER[side], rival = [...stages].reverse().find((s) => s.together?.plan)?.together?.plan
  // named: when their order counts
  const against = (s: Side, all: Shares, race: boolean, named = false) => {
    const even = all.every((a) => Math.abs(a.share - all[0].share) < 0.02), name = s === side ? "OTHER" : "ME"
    if (!named && even && all.length === panel[s].length && all.every((a) => panel[s].includes(a.id))) return `{name: 1 for name in official(${name})}`
    return `{${all.map((a) => `${text(called(a.id, race))}: ${even ? 1 : num(+a.share.toFixed(3))}`).join(", ")}}`
  }
  const wants = ({ side: s, reward: r }: Plan) => `dict(${(s === "prey" ? [["catch", r.catch], ["near", r.near], ["friends", r.friends], ["edge", r.edge]] : [["catch", r.catch], ["near", r.near], ["miss", r.miss]]).filter(([k, v]) => v || (k !== "friends" && k !== "miss")).map(([k, v]) => `${k}=${num(v as number)}`).join(", ")})`
  const row = (s: Stage) => {
    const race = !!s.together, o = s.together
    return `    dict(minutes=${num((s.seconds || 60) / 60)}, against=${against(side, s.against as Shares, race, s.joins)},
         adaptive=${yes(s.hard)}, easy_first=${yes(s.joins)}, worlds=[${(s.plan.worlds ?? ["Official"]).map(text).join(", ")}],
         reward=${wants(s.plan)}, learning_rate=${num(s.plan.pace)}${s.plan.ahead === last.ahead ? "" : `, gamma=${num(s.plan.ahead)}`}${o?.plan && o.against ? `,
         rival=dict(against=${against(other, o.against, true)}, adaptive=${yes(s.hard)},
                    reward=${wants(o.plan)}, learning_rate=${num(o.plan.pace)})` : ""}),`
  }
  const recipe = `${MARK}. Add more of these to go through them one after the other
LESSONS = [
${stages.map(row).join("\n")}
]


def recipe(t, minute, rates):
    """Goes through LESSONS. How long each one takes is its share of --minutes."""
    done = t * sum(lesson["minutes"] for lesson in LESSONS)
    for lesson in LESSONS:
        part = min(1, done / lesson["minutes"])
        if part < 1:
            break
        done -= lesson["minutes"]
    plan = {**lesson, "world": random.choice(lesson["worlds"])}
    if lesson["easy_first"]:  # one after the other joins in the first half, and nobody leaves
        everybody = list(lesson["against"].items())
        plan["against"] = dict(everybody[:1 + int(part * 2 * len(everybody))])
    slower = 1 - 0.8 * part
    plan["learning_rate"] *= slower
    if "rival" in lesson:
        plan["rival"] = {**lesson["rival"], "learning_rate": lesson["rival"]["learning_rate"] * slower}
    return plan


`
  const swap = (t: string, from: RegExp, to: string) => { if (!from.test(t)) throw new Error("The template does not fit this version of the page. Please reload it"); return t.replace(from, () => to) }
  let train = swap(base["train.py"], RECIPE, recipe)
  for (const p of [last, rival]) if (p) train = swap(train, new RegExp(`"${p.side}": dict\\(gamma=[\\d.]+, spread=[\\d.]+`), `"${p.side}": dict(gamma=${num(p.ahead)}, spread=${num(+Math.exp(p.loose).toFixed(2))}`)
  if (rival) train = swap(train, /(def small\(outputs=\d, hidden=)\(\d+, \d+\)/, `def small(outputs=${side === "prey" ? 3 : 2}, hidden=(${rival.hidden.join(", ")})`)
  return { "train.py": train, "model.py": swap(base["model.py"], /hidden=\(\d+, \d+\)/, `hidden=(${last.hidden.join(", ")})`), ...(world ? { "world.py": world } : {}) }
}
