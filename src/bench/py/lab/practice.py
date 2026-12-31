"""Several opponents in the games of one training. Who plays, and how much, can change after every round.

    birds = Opponents("prey", games=256, device=device)
    birds["my rule"] = lambda view: ...                       # whatever answers views with actions can be an opponent
    birds.share({"Boids": 2, "solitary": 1, "my rule": 1})    # half of the games are against Boids
    birds.share({"old/*.onnx": 1})                            # several models under one name: another one in every round
    caught = sky.step(birds(prey_view), my_action)
    birds.count(caught)
    birds.rates()                                             # {"Boids": 131.0, ...}: caught a minute, since share()
"""
import glob
import random
import time

import torch

import live
from opponents import official, opponent


class Opponents(dict):
    """name -> how it flies. A name that is not here yet is looked up: a built-in rule, somebody on the leaderboard, or an .onnx file."""
    def __init__(self, side, games, device="cpu"):
        super().__init__()
        self.side, self.games, self.device, self.who, self.names, self.turn = side, games, device, {}, [None] * games, 0

    def __missing__(self, name):
        files = sorted(glob.glob(name)) if "*" in name else [name]
        if not files:
            raise ValueError(f"There is no file like {name}")
        all_ = [opponent(self.side, f, self.device) for f in files]
        self[name] = all_[0] if len(all_) == 1 else lambda view: all_[self.turn % len(all_)](view)
        return self[name]

    def share(self, shares):
        """Deals out the games. The shares can be any numbers, only their proportions count. With many games everybody gets one
        at least. With few it is left to chance, so that everybody gets the right share after some rounds."""
        shares = {name: s for name, s in live.mixed(self.side, shares).items() if s > 0}
        if not shares:
            raise ValueError("There is nobody to play against")
        total, many = sum(shares.values()), {}
        shares = {name: s / total for name, s in shares.items()}
        live.shares["prey" if self.side == "predator" else "predator"], self.turn = shares, random.randrange(1000)
        if self.games >= 8 * len(shares):
            want = {name: s * (self.games - len(shares)) for name, s in shares.items()}
            many = {name: 1 + int(w) for name, w in want.items()}
            for name in sorted(want, key=lambda n: int(want[n]) - want[n])[:self.games - sum(many.values())]:
                many[name] += 1
        else:
            at = random.random()
            for name, s in shares.items():
                many[name], at = int(at + s * self.games) - int(at), at + s * self.games
            many[name] += self.games - sum(many.values())  # what rounding has lost
            many = {name: n for name, n in many.items() if n > 0}
        games, start, order, self.who = random.sample(range(self.games), self.games), 0, [], {}
        for name, n in many.items():
            mine = sorted(games[start:start + n])
            for g in mine:
                self.names[g] = name  # who plays in which game
            order, start, self.who[name] = order + mine, start + n, torch.tensor(mine, device=self.device)
        self.back = torch.tensor(sorted(range(self.games), key=order.__getitem__), device=self.device)
        self.caught, self.steps = torch.zeros(self.games, device=self.device), 0

    def __call__(self, view):
        return torch.cat([self[name](view[rows]) for name, rows in self.who.items()])[self.back]

    def count(self, caught):
        self.caught, self.steps = self.caught + caught.sum(-1), self.steps + 1

    def rates(self):
        """Birds caught a minute against each of them. Everybody decides 20 times a second."""
        all_ = self.caught.tolist()
        return {name: sum(all_[k] for k in rows.tolist()) / len(rows) / max(1, self.steps) * 1200 for name, rows in self.who.items()}


def watch(World, prey=None, predator=None, minutes=float("inf")):
    """A look at a world without training anybody: one game with the leaderboard's best, or with whom you name, as fast as it really is."""
    prey, predator = prey or official("prey")[-1], predator or official("predator")[-1]
    sky, birds, falcon = World(1), opponent("prey", prey), opponent("predator", predator)
    print(f"{prey} against {predator}", flush=True)
    start, step, caught = time.time(), 0, 0
    while step < minutes * 1200:
        view, hunt = sky.observe()
        caught, step = caught + sky.step(birds(view), falcon(hunt)).sum().item(), step + 1
        live.sky(sky, wait=False, prey=prey, predator=predator)
        if step % 60 == 0:
            live.log(caught_a_minute=caught / step * 1200, in_tight_groups=(sky.crowd >= 3).float().mean().item() * 100)
            live.show(None, "")
            time.sleep(max(0, step / 20 - 4 - (time.time() - start)))  # it is played faster than it is seen


def adapt(shares, rates, side):
    """More games against whoever it does worst against, up to two and a half times as many. side: which one learns."""
    if len(shares) < 2 or any(name not in rates for name in shares):
        return shares
    hard = {name: max(rates[name], 3) if side == "prey" else 1 / max(rates[name], 3) for name in shares}
    usual = sum(hard.values()) / len(hard)
    return {name: s * min(2.5, max(0.4, hard[name] / usual)) for name, s in shares.items()}
