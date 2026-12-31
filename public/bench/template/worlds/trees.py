"""Trees. Nobody can fly through them, and they hide nothing.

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
    trees = [(-0.45, 0.3, 0.16), (0.1, -0.45, 0.22), (0.5, 0.4, 0.13)]  # x and y from -1 to 1 across the sky, and the radius

    @property
    def shapes(self):
        """For the lab: where they are."""
        w, h = self.size.tolist()
        return [("circle", x * w, y * h, r) for x, y, r in self.trees]

    def around(self, p, v):
        """Whoever is inside a tree is put back to its edge, and slides along it."""
        for x, y, r in self.trees:
            away = p - self.size * torch.tensor([x, y], device=p.device)
            d = away.norm(dim=-1, keepdim=True).clamp_min(1e-6)
            out, hit = away / d, d < r
            p = torch.where(hit, p + out * (r - d), p)
            v = torch.where(hit, v - out * (v * out).sum(-1, keepdim=True).clamp(max=0), v)
        return p, v

    def move_birds(self, turn, thrust):
        super().move_birds(turn, thrust)
        self.pos, self.vel = self.around(self.pos, self.vel)

    def move_falcon(self, way):
        super().move_falcon(way)
        self.fpos, self.fvel = self.around(self.fpos, self.fvel)


if __name__ == "__main__":
    from practice import watch
    watch(World)
