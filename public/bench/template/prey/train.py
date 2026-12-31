"""Trains these birds from nothing and writes model.onnx next to this file:

    python train.py --minutes 10

recipe() says what to practise, and is asked again before every round. It is plain Python, so it can do anything: change
the opponents halfway, follow the results, begin with easy ones, raise a rival. Below it is the method: PPO, in its simplest
form. Replace that with anything too, such as evolution, imitation, or a planner that you distil into a network. Two things
must stay: running this file is enough, and it ends by writing model.onnx. Then anybody can check your result.
"""
import argparse
import copy
import math
import random
import sys
from pathlib import Path

import torch
import torch.nn as nn
from torch.distributions import Bernoulli, Normal

HERE = Path(__file__).resolve().parent
sys.path.append(str(next(p / "python" for p in HERE.parents if (p / "python" / "flock.py").exists())))
import live  # noqa: E402
from flock import OFFICIAL, Flock, export  # noqa: E402
from opponents import official  # noqa: E402
from practice import Opponents, adapt  # noqa: E402

from model import Model  # noqa: E402
if (HERE / "world.py").exists():
    from world import World  # a world of your own
else:
    World = Flock  # the official one

args = argparse.ArgumentParser()
args.add_argument("--minutes", type=float, default=10, help="inf goes on until you stop it")
args.add_argument("--resume", action="store_true", help="goes on from last.pt, which every training leaves in this folder")
args.add_argument("--games", type=int, help="how many games at once, if not the usual number. More is better on a graphics card")
args.add_argument("--seed", type=int, default=0)
args.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
args = args.parse_args()
args.seed += 1000 * live.rank  # the lab can run several copies of this at once, see live.average()
torch.manual_seed(args.seed)
random.seed(args.seed)
ME, OTHER = "prey", "predator"


# ---- The recipe
def recipe(t, minute, rates):
    """The leaderboard's opponents, each as often as the others."""
    return dict(
        against={name: 1 for name in official(OTHER)},
        reward=dict(catch=1, near=0.1),
        learning_rate=1e-3 * (1 - 0.8 * t),
    )


# What it is given     t: from 0 at the start to 1 at the end. minute: the time so far. rates: how many birds were caught
#                      a minute against each opponent lately, such as {"Boids": 88.1}
# against              who plays, and how much. A built-in rule, a folder of the leaderboard, the path of an .onnx file, all
#                      files that fit old/*.onnx (another one in every round), or whatever you put into `foes` below.
#                      "rival" is a network for the other side that learns at the same time, "rival, earlier" is how it was
# adaptive             True: more games against whoever it does worst against. adapt() in practice.py decides how many
# world                numbers that can change from round to round: "Official", "Fog", "No shelter", or your own, such as
#                      dict(sight=0.3, predatorSpeed=1.3). To change the physics itself, put a world.py into this folder
# reward               anything that reward() reads. learning_rate and gamma go to the method
# rival                the same for the rival, in a dict of its own. For the rival, "rival" is yours


def reward(side, view, caught, want):
    """What each decision was worth: a number for every falcon, or for every bird."""
    how = lambda name, usual: want.get(name, usual)
    if side == "predator":  # birds, being close to one, and every moment of a dive that catches nothing
        near = torch.exp(-view[:, 40:42].norm(dim=1) / 0.2)
        vain = (view[:, 6] > 0).float() * (caught.sum(-1) == 0).float() / 6
        return how("catch", 1) * caught.sum(-1).float() + how("near", 0.1) * near - how("miss", 0) * vain
    # Being caught, being near the falcon, touching an edge, and being close to other birds
    where = view[..., 10:].reshape(*view.shape[:-1], 6, 4)[..., :2].norm(dim=-1)
    friends = (torch.exp(-where / 0.5) * (where > 0).float()).mean(-1)
    return how("friends", 0) * friends - how("catch", 1) * caught.float() - how("near", 0.1) * view[..., 6].sqrt() - how("edge", 0.02) * view[..., 1:3].abs().sum(-1)


# ---- The method
BIRDS, STEPS, LAMBDA = 60, 64, 0.95  # fewer birds in a smaller sky, with as much room for each
GAMES = {"predator": 128, "prey": 64} if live.copies == 1 else {"predator": 42, "prey": 6}
HOW = {"predator": dict(gamma=0.97, spread=0.37, epochs=4, batch=1024, explore=0.002), "prey": dict(gamma=0.98, spread=0.37, epochs=3, batch=16384, explore=0.0)}


def load(net, was):
    """Whoever was the rival last time has the same layers by other names: 0.weight there is layers.0.weight here."""
    bare = lambda name: name.removeprefix("layers.")
    mine = {bare(name): name for name in net.state_dict()}
    net.load_state_dict({mine.get(bare(name), name): v for name, v in was.items()})


class Learner:
    """One side that learns, with PPO. A falcon decides for itself. One network flies all birds, and each bird only cares about itself."""
    def __init__(self, side, net, file, games):
        self.side, self.how, self.steps, self.file = side, HOW[side], [], HERE / file
        whole = {**OFFICIAL, **World.numbers}
        scale = (BIRDS / whole["birds"]) ** 0.5
        self.sky = World(games, dict(birds=BIRDS, width=whole["width"] * scale, height=whole["height"] * scale), args.device, args.seed)
        self.foes, self.rates, self.past = Opponents({"prey": "predator", "predator": "prey"}[side], games, args.device), {}, []
        self.actor, self.critic = net().to(args.device), net(outputs=1).to(args.device)
        self.spread = nn.Parameter(torch.full((2,), math.log(self.how["spread"]), device=args.device))  # how freely it tries things
        if args.resume and self.file.exists():
            was = torch.load(self.file, map_location=args.device)
            load(self.actor, was["actor"])
            load(self.critic, was["critic"])
            with torch.no_grad():
                self.spread.copy_(was["spread"])
        self.weights = [*self.actor.parameters(), *self.critic.parameters(), self.spread]
        live.same(self.weights)
        self.optimizer = torch.optim.Adam(self.weights, 1e-3)

    def policy(self, rows):
        """Where to go is a point with some noise around it. To dive or not is a coin with a learned weight."""
        out = self.actor(rows)
        return Normal(out[:, :2], self.spread.exp()), Bernoulli(logits=out[:, 2]) if self.side == "predator" else None

    def log_prob(self, policy, action):
        move, dive = policy
        sure, tries = move.log_prob(action[:, :2]).sum(-1), move.entropy().sum(-1)
        return (sure + dive.log_prob(action[:, 2]), tries + dive.entropy()) if dive else (sure, tries)

    def act(self, view):
        rows = view.flatten(0, 1) if self.side == "prey" else view
        move, dive = policy = self.policy(rows)
        action = torch.cat([move.sample(), dive.sample()[:, None]], 1) if dive else move.sample()
        self.steps.append([rows, action, self.log_prob(policy, action)[0], self.critic(rows)[:, 0]])
        self.view = view
        # The coin is already thrown: 20 is a sure yes
        return torch.cat([action[:, :2], action[:, 2:] * 40 - 20], 1) if dive else action.reshape(*view.shape[:-1], 2)

    def outcome(self, caught, want):
        """What the last action led to. A caught bird is replaced by a new one, whose luck is not its own."""
        worth = reward(self.side, self.view, caught, want).flatten()
        self.steps[-1] += [worth, caught.float().flatten() if self.side == "prey" else torch.zeros_like(worth)]

    def practise(self, plan):
        """One round: STEPS decisions in every game, and then it learns from them."""
        against = plan["against"]
        self.foes.share(adapt(against, self.rates, self.side) if plan.get("adaptive") else against)
        if "world" in plan:
            self.sky.change(plan["world"])
        with torch.no_grad():
            for _ in range(STEPS):
                prey, predator = self.sky.observe()
                if self.side == "prey":
                    caught = self.sky.step(self.act(prey), self.foes(predator))
                else:
                    caught = self.sky.step(self.foes(prey), self.act(predator))
                self.outcome(caught, plan.get("reward", {}))
                self.foes.count(caught)
                if self is me:
                    live.sky(self.sky, **{self.foes.side: self.foes.names[0]})  # a film of it, for the lab
        numbers = self.learn(self.sky.observe()[self.side != "prey"], plan.get("learning_rate", 1e-3), plan.get("gamma", self.how["gamma"]))
        now = live.average(self.weights, self.foes.rates())  # caught a minute, against each of them
        for name, v in now.items():
            self.rates[name] = self.rates[name] + 0.2 * (v - self.rates[name]) if name in self.rates else v
        return now, numbers

    def learn(self, view, pace, gamma):
        """PPO: prefer what went better than expected, but change only a little at a time. view: what it sees now."""
        rows, actions, before, values, rewards, ends = (torch.stack(v) for v in zip(*self.steps))
        gains, gain, self.steps = [], 0, []
        with torch.no_grad():
            after = self.critic(view.flatten(0, 1) if self.side == "prey" else view)[:, 0]
        for k in reversed(range(len(rewards))):  # how much better each action turned out than expected (GAE)
            on = 1 - ends[k]
            gain = rewards[k] + gamma * after * on - values[k] + gamma * LAMBDA * on * gain
            after = values[k]
            gains.insert(0, gain)
        gains, values, rows, actions, before = torch.stack(gains).flatten(), values.flatten(), rows.flatten(0, 1), actions.flatten(0, 1), before.flatten()
        goals, gains = gains + values, (gains - gains.mean()) / (gains.std() + 1e-8)
        for group in self.optimizer.param_groups:
            group["lr"] = pace
        for _ in range(self.how["epochs"]):
            for i in torch.randperm(len(rows), device=args.device).split(min(self.how["batch"], len(rows) // 4)):
                now, tries = self.log_prob(self.policy(rows[i]), actions[i])
                ratio = (now - before[i]).exp()
                better = torch.min(ratio * gains[i], ratio.clamp(0.8, 1.2) * gains[i]).mean()
                wrong = (self.critic(rows[i])[:, 0] - goals[i]).pow(2).mean()
                loss = -better + 0.5 * wrong - self.how["explore"] * tries.mean()
                self.optimizer.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(self.weights, 0.5)
                self.optimizer.step()
        return dict(reward=rewards.mean().item(), surprise=wrong.item(), tries=self.spread.exp().mean().item())

    def meets(self, other):
        """The other one learns too. As an opponent it does what it thinks is best, now or as it was before."""
        fly = lambda net, view: net(view.flatten(0, -2)).reshape(*view.shape[:-1], -1)
        self.foes["rival"] = lambda view: fly(other.actor, view)
        self.foes["rival, earlier"] = lambda view: fly(other.past[self.foes.turn % len(other.past)], view)

    def save(self):
        """For --resume."""
        torch.save(dict(actor=self.actor.state_dict(), critic=self.critic.state_dict(), spread=self.spread.detach()), self.file)


def small(outputs=3, hidden=(64, 64)):
    """The rival's network. It is not sent in, so it can be anything."""
    return nn.Sequential(nn.Linear(328, hidden[0]), nn.Tanh(), nn.Linear(hidden[0], hidden[1]), nn.Tanh(), nn.Linear(hidden[1], outputs))


# ---- The training
me, rival, behind, playing = Learner(ME, Model, "last.pt", args.games or GAMES[ME]), None, 0, set()
foes = me.foes  # foes["my rule"] = lambda view: ... makes an opponent of your own
shown, length = 0, args.minutes if args.minutes < math.inf else 30
while (minute := live.minutes()) < args.minutes:
    t = min(1, minute / length)
    plan = recipe(t, minute, me.rates)
    race = any(name.startswith("rival") for name in plan["against"])
    if race and rival is None:
        rival = Learner(OTHER, small, "rival.pt", GAMES[OTHER])
        me.meets(rival)
        rival.meets(me)
    for one in (me, rival) if race else ():  # now and then it is remembered how they are
        if len(one.past) <= t * 12:
            one.past.append(copy.deepcopy(one.actor))
    if new := set(plan["against"]) - playing:
        live.note("Against " + ", ".join(sorted(new)))
        playing |= new

    now, numbers = me.practise(plan)
    left = (args.minutes - live.minutes()) * 60 if args.minutes < math.inf else None
    # What the lab shows, while it learns: a line for each opponent, and any numbers of your own
    live.log(**numbers)
    if live.show(me.actor, ME, now, left=left):
        me.save()
    behind += live.minutes() - minute
    while race and behind > 0:  # the rival gets as much time as yours, with a plan of its own
        begun = live.minutes()
        now, _ = rival.practise({"against": {"rival": 2, "rival, earlier": 1}, **{k: plan[k] for k in ("world", "learning_rate") if k in plan}, **plan.get("rival", {})})
        if live.show(rival.actor, OTHER, now, left=left, name="Rival"):
            rival.save()
        behind -= live.minutes() - begun
    behind = behind if race else 0
    if minute * 2 >= shown:
        shown += 1
        print(f"{minute:5.1f} min   " + "   ".join(f"{name}: {me.rates[name]:.0f}" for name in plan["against"] if name in me.rates), flush=True)

me.save()
if rival:
    rival.save()
    live.show(rival.actor, OTHER, name="Rival", every=0)
export(me.actor, HERE / "model.onnx", ME)
live.show(HERE / "model.onnx", ME)
print("Wrote", HERE / "model.onnx")
