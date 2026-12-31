"""Tries these birds and writes model.onnx next to this file:

    python train.py --minutes 3

This is a heuristic: how they fly is written in model.py, and nothing is learned. So this file only plays it against
whoever the leaderboard uses now, shows it in Flock Lab, and writes it down for the judge.
"""
import argparse
import sys
from pathlib import Path

import torch

HERE = Path(__file__).resolve().parent
sys.path.append(str(next(p / "python" for p in HERE.parents if (p / "python" / "flock.py").exists())))
import live  # noqa: E402
from flock import Flock, export  # noqa: E402
from opponents import official  # noqa: E402
from practice import Opponents  # noqa: E402

from model import Model  # noqa: E402
if (HERE / "world.py").exists():
    from world import World  # a world of your own
else:
    World = Flock  # the official one

args = argparse.ArgumentParser()
args.add_argument("--minutes", type=float, default=3, help="how long every game is. Longer tells you more")
args.add_argument("--games", type=int, default=8, help="how many games at once")
args = args.parse_args()

foes = Opponents("predator", args.games)
foes.share({name: 1 for name in official("predator")})  # or {"Chaser": 1, "my rule": 2}, see practice.py
sky, rule, steps = World(args.games, seed=0), Model(), round(args.minutes * 60 * 20)  # everybody decides 20 times a second

with torch.no_grad():
    for step in range(1, steps + 1):
        birds, falcon = sky.observe()
        caught = sky.step(rule(birds.flatten(0, 1)).reshape(args.games, -1, 2), foes(falcon))
        foes.count(caught)
        live.sky(sky, predator=foes.names[0])  # a film of it, for the lab
        if step % 200 == 0 or step == steps:
            live.show(rule, "prey", foes.rates())
            if step % 1200 == 0 or step == steps:
                print(f"{step / 1200:5.1f} min  ", "   ".join(f"{name}: {r:4.0f}" for name, r in foes.rates().items()), flush=True)

export(rule, HERE / "model.onnx", "prey")
live.show(HERE / "model.onnx", "prey")
print("Wrote", HERE / "model.onnx")
