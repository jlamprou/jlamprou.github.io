"""Wind that turns slowly, and pushes everybody.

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
    def wind(self):
        """Its direction and strength now. It goes once around in 40 seconds."""
        a = torch.tensor(self.time * 0.157)
        return torch.stack([a.cos(), a.sin()]).to(self.pos.device) * 0.9

    def move_birds(self, turn, thrust):
        super().move_birds(turn, thrust)
        self.vel = self.vel + self.wind() * DT

    def move_falcon(self, way):
        super().move_falcon(way)
        self.fvel = self.fvel + self.wind() * DT * 0.5  # it is heavier

    @property
    def shapes(self):
        """Something to see: a line that shows where it blows."""
        x, y = (self.wind() * 0.4).tolist()
        return [("circle", 0, 0, 0.03), ("line", 0, 0, x, y)]


if __name__ == "__main__":
    from practice import watch
    watch(World)
