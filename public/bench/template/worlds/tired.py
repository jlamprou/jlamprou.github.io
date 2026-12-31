"""Birds get tired. Flying fast costs strength, and flying slowly brings it back.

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
    def move_birds(self, turn, thrust):
        if not hasattr(self, "strength"):
            self.strength = torch.ones_like(self.pos[..., :1])  # [games, birds, 1], from 0 to 1
        super().move_birds(turn, thrust * self.strength)
        speed = self.vel.norm(dim=-1, keepdim=True)
        self.strength = (self.strength + (0.55 - speed) * DT).clamp(0, 1)
        self.vel = self.vel * (1 - 0.6 * (1 - self.strength) * DT * 4)

    def arrive(self, caught):
        super().arrive(caught)
        self.strength = torch.where(caught[..., None], 1.0, self.strength)  # the new ones are rested


if __name__ == "__main__":
    from practice import watch
    watch(World)
