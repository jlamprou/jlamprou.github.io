"""A sky that shrinks. Every half minute it goes from its full size down to half of it, and back.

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
    def reset(self):
        self.full = self.r["width"], self.r["height"]
        return super().reset()

    def step(self, prey, predator):
        part = 0.75 + 0.25 * torch.tensor(self.time * 0.21).cos().item()
        self.change(dict(self.r, width=self.full[0] * part, height=self.full[1] * part))
        return super().step(prey, predator)


if __name__ == "__main__":
    from practice import watch
    watch(World)
