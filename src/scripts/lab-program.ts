import type { Side } from "../bench/play"
import type { Plan } from "../bench/trainer"
import { OLD, OWN } from "./lab-foes"
// What was put together with the buttons, written as the recipe of a train.py. Then anything can be changed
export type Step = { seconds: number; against: { id: string; share: number }[]; plan: Plan; hard: boolean }
export const MARK = "# What you put together in Flock Lab"
const RECIPE = /^def recipe\([^]*?(?=^[^\s])/m, num = (v: number) => String(+v.toPrecision(4)), text = (s: string) => JSON.stringify(s)
export function program(side: Side, step: Step, panel: string[], base: Record<string, string>): Record<string, string> {
  const last = step.plan, prey = side === "prey"
  const against = (s: Step) => {
    const all = s.against.map((a) => [a.id === OWN ? "rival" : a.id === OLD ? "rival, earlier" : a.id, a.share] as [string, number]), even = all.every(([, v]) => Math.abs(v - all[0][1]) < 0.02)
    if (even && all.length === panel.length && all.every(([id]) => panel.includes(id))) return "{name: 1 for name in official(OTHER)}"
    return `{${all.map(([id, v]) => `${text(id)}: ${even ? 1 : num(+v.toFixed(3))}`).join(", ")}}`
  }
  const wants = ({ reward: r }: Plan) => (prey ? [["catch", r.catch], ["near", r.near], ["friends", r.friends], ["edge", r.edge]] : [["catch", r.catch], ["near", r.near], ["miss", r.miss]]).filter(([k, v]) => v || k === "catch" || k === "near" || k === "edge").map(([k, v]) => `${k}=${num(v as number)}`).join(", ")
  const row = (s: Step) => `    dict(minutes=${num(s.seconds / 60)}, against=${against(s)}, adaptive=${s.hard ? "True" : "False"},\n         worlds=[${(s.plan.worlds ?? ["Official"]).map(text).join(", ")}], reward=dict(${wants(s.plan)}), pace=${num(s.plan.pace)}),`
  const recipe = `${MARK}. Add more of these to go through them one after the other
LESSONS = [
${row(step)}
]


def recipe(t, minute, rates):
    """Goes through LESSONS. How long each one takes is its share of --minutes."""
    done = t * sum(lesson["minutes"] for lesson in LESSONS)
    for lesson in LESSONS:
        part = done / lesson["minutes"]
        if part < 1:
            break
        done -= lesson["minutes"]
    return dict(
        against=adapt(lesson["against"], rates, ME) if lesson["adaptive"] else lesson["against"],
        world=random.choice(lesson["worlds"]),
        reward=lesson["reward"],
        learning_rate=lesson["pace"] * (1 - 0.8 * min(1, part)),
    )


`
  const swap = (t: string, from: RegExp, to: string) => { if (!from.test(t)) throw new Error("The template does not fit this version of the page. Please reload it"); return t.replace(from, () => to) }
  let train = swap(base["train.py"], RECIPE, recipe)
  train = swap(train, new RegExp(`"${side}": dict\\(gamma=[\\d.]+`), `"${side}": dict(gamma=${num(last.ahead)}`)
  if (Math.abs(last.loose + 1) > 0.02) train = swap(train, /torch\.full\(\(2,\), -1\.0,/, `torch.full((2,), ${num(last.loose)},`)
  return { "train.py": train, "model.py": swap(base["model.py"], /hidden=\(\d+, \d+\)/, `hidden=(${last.hidden.join(", ")})`) }
}
