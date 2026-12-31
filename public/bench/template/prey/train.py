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
import time
from pathlib import Path

import torch
import torch.nn as nn
from torch.distributions import Bernoulli, Normal

HERE = Path(__file__).resolve().parent
sys.path.append(str(next(p / "python" for p in HERE.parents if (p / "python" / "flock.py").exists())))
import live  # noqa: E402
from flock import OFFICIAL, Flock, export  # noqa: E402
from opponents import official  # noqa: E402
from practice import Opponents, adapt  # noqa: E402,F401

from model import Model  # noqa: E402
if (HERE / "world.py").exists():
    from world import World  # a world of your own
else:
    World = Flock  # the official one

args = argparse.ArgumentParser()
args.add_argument("--minutes", type=float, default=10, help="inf goes on until you stop it")
args.add_argument("--games", type=int, default=64, help="how many games at once. More is better on a graphics card")
args.add_argument("--seed", type=int, default=0)
args.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
args = args.parse_args()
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
# against              who plays, and how much. A built-in rule, a folder of the leaderboard, the path of an .onnx file, or
#                      whatever you put into `foes` below. "rival" is a network for the other side that learns at the same
#                      time, and "rival, earlier" is how it was before
# world                numbers that can change from round to round: "Official", "Fog", "No shelter", or your own, such as
#                      dict(sight=0.3, predatorSpeed=1.3). To change the physics itself, put a world.py into this folder
# reward               anything that reward() reads. rival_reward is the same for the rival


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


# ---- The practice: fewer birds in a smaller sky, with as much room for each
BIRDS, STEPS, whole = 60, 64, {**OFFICIAL, **World.numbers}
scale = (BIRDS / whole["birds"]) ** 0.5
sky = World(args.games, dict(birds=BIRDS, width=whole["width"] * scale, height=whole["height"] * scale), args.device, args.seed)
foes = Opponents(OTHER, args.games, args.device)  # foes["my rule"] = lambda view: ... makes one of your own


# ---- The method
LAMBDA, MOST = 0.95, 65536  # MOST: a rival learns from this many decisions at most
HOW = {"predator": dict(gamma=0.97, epochs=4, batch=1024, explore=0.002), "prey": dict(gamma=0.98, epochs=3, batch=16384, explore=0.0)}


class Learner:
    """One side that learns, with PPO. A falcon decides for itself. One network flies all birds, and each bird only cares about itself."""
    def __init__(self, side, net):
        self.side, self.how, self.steps = side, HOW[side], []
        self.actor, self.critic = net().to(args.device), net(outputs=1).to(args.device)
        self.spread = nn.Parameter(torch.full((2,), -1.0, device=args.device))  # how freely it tries things
        self.weights = [*self.actor.parameters(), *self.critic.parameters(), self.spread]
        self.optimizer = torch.optim.Adam(self.weights, 1e-3)

    def policy(self, rows):
        """Where to go is a point with some noise around it. To dive or not is a coin with a learned weight."""
        out = self.actor(rows)
        return Normal(out[:, :2], self.spread.exp()), Bernoulli(logits=out[:, 2]) if self.side == "predator" else None

    def log_prob(self, rows, action):
        move, dive = self.policy(rows)
        sure, tries = move.log_prob(action[:, :2]).sum(-1), move.entropy().sum(-1)
        return (sure + dive.log_prob(action[:, 2]), tries + dive.entropy()) if dive else (sure, tries)

    def act(self, view):
        rows = view.flatten(0, 1) if self.side == "prey" else view
        move, dive = self.policy(rows)
        action = torch.cat([move.sample(), dive.sample()[:, None]], 1) if dive else move.sample()
        self.steps.append([rows, action, self.log_prob(rows, action)[0], self.critic(rows)[:, 0]])
        self.view = view
        # The coin is already thrown: 20 is a sure yes
        return torch.cat([action[:, :2], action[:, 2:] * 40 - 20], 1) if dive else action.reshape(*view.shape[:-1], 2)

    def outcome(self, caught, want):
        """What the last action led to. A caught bird is replaced by a new one, whose luck is not its own."""
        worth = reward(self.side, self.view, caught, want).flatten()
        self.steps[-1] += [worth, caught.float().flatten() if self.side == "prey" else torch.zeros_like(worth)]

    def learn(self, view, pace):
        """PPO: prefer what went better than expected, but change only a little at a time. view: what it sees now."""
        rows, actions, before, values, rewards, ends = (torch.stack(v) for v in zip(*self.steps))
        gains, gain, gamma, self.steps = [], 0, self.how["gamma"], []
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
        most = MOST if self is rival else len(rows)
        for _ in range(self.how["epochs"]):
            for i in torch.randperm(len(rows), device=args.device)[:most].split(self.how["batch"]):
                now, tries = self.log_prob(rows[i], actions[i])
                ratio = (now - before[i]).exp()
                better = torch.min(ratio * gains[i], ratio.clamp(0.8, 1.2) * gains[i]).mean()
                wrong = (self.critic(rows[i])[:, 0] - goals[i]).pow(2).mean()
                loss = -better + 0.5 * wrong - self.how["explore"] * tries.mean()
                self.optimizer.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(self.weights, 0.5)
                self.optimizer.step()
        return dict(reward=rewards.mean().item(), surprise=wrong.item(), tries=self.spread.exp().mean().item())


def small(outputs=3):
    """The rival's network. It is not sent in, so it can be anything."""
    return nn.Sequential(nn.Linear(328, 64), nn.Tanh(), nn.Linear(64, 64), nn.Tanh(), nn.Linear(64, outputs))


me, rival, earlier, rates, playing = Learner(ME, Model), None, [], {}, set()
start, shown, length = time.time(), 0, args.minutes if args.minutes < math.inf else 30
while (minute := (time.time() - start) / 60) < args.minutes:
    t = min(1, minute / length)
    plan = recipe(t, minute, rates)
    against, want, pace = plan["against"], plan.get("reward", {}), plan.get("learning_rate", 1e-3)
    if rival is None and any(name.startswith("rival") for name in against):
        rival = Learner(OTHER, small)
        foes["rival"] = rival.act
    if rival:  # now and then it is remembered how the rival is
        if len(earlier) <= minute / length * 12:
            earlier.append(copy.deepcopy(rival.actor))
        foes["rival, earlier"] = lambda view, old=random.choice(earlier): old(view.flatten(0, -2)).reshape(*view.shape[:-1], -1)
    if new := set(against) - playing:
        live.note("Against " + ", ".join(sorted(new)))
        playing |= new
    foes.share(against)
    if "world" in plan:
        sky.change(plan["world"])

    with torch.no_grad():
        for _ in range(STEPS):
            view = dict(zip(("prey", "predator"), sky.observe()))
            action = {ME: me.act(view[ME]), OTHER: foes(view[OTHER])}
            caught = sky.step(action["prey"], action["predator"])
            me.outcome(caught, want)
            if "rival" in against:
                rival.outcome(caught[foes.who["rival"]], plan.get("rival_reward", {}))
            foes.count(caught)
            live.sky(sky, **{OTHER: foes.names[0]})  # a film of it, for the lab
    view = dict(zip(("prey", "predator"), sky.observe()))
    numbers = me.learn(view[ME], pace)
    if "rival" in against:
        rival.learn(view[OTHER][foes.who["rival"]], pace)

    # What the lab shows, while it learns: a line for each opponent, and any numbers of your own
    now = foes.rates()
    for name, v in now.items():
        rates[name] = rates[name] + 0.2 * (v - rates[name]) if name in rates else v
    live.log(**numbers)
    live.show(me.actor, ME, now, left=(args.minutes - minute) * 60 if args.minutes < math.inf else None)
    if "rival" in against:
        live.show(rival.actor, OTHER, now["rival"], name="Rival")
    if minute * 2 >= shown:
        shown += 1
        print(f"{minute:5.1f} min   " + "   ".join(f"{name}: {rates[name]:.0f}" for name in against), flush=True)

export(me.actor, HERE / "model.onnx", ME)
live.show(HERE / "model.onnx", ME)
print("Wrote", HERE / "model.onnx")
