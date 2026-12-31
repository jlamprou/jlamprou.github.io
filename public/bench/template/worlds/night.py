"""Day and night. In the dark, birds see the falcon late and each other hardly.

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
    def step(self, prey, predator):
        light = 0.6 + 0.4 * torch.tensor(self.time * 0.2).cos().item()  # from 1 at noon to 0.2 at midnight, every 31 seconds
        self.change(dict(sight=0.5 * light, alarm=1.0 * light))
        return super().step(prey, predator)


if __name__ == "__main__":
    from practice import watch
    watch(World)
