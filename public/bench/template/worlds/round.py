"""A sky without edges. Birds that leave on one side come back on the other.

train.py practises in this world as soon as this file is in its folder. python world.py only shows it, without training
anybody. It can change every part of python/physics.py, where you find what everything is called. What it does not change
stays official. The leaderboard always plays in the official world.
"""
import sys
from pathlib import Path

import torch

sys.path.append(str(next(p / "python" for p in Path(__file__).resolve().parents if (p / "python" / "flock.py").exists())))
from flock import Flock  # noqa: E402
from physics import DIVE_PULL, DIVE_TIME, DT, PACE, PULL, SLOWEST, THRUST  # noqa: E402,F401


class World(Flock):
    def edge(self, p, v):
        return torch.where(p.abs() > self.size, p - p.sign() * 2 * self.size, p), v


if __name__ == "__main__":
    from practice import watch
    watch(World)
