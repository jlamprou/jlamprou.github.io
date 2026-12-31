"""The official physics, line by line. Change anything.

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
    numbers = dict(sight=0.5, alarm=1.0, preySpeed=0.78, agility=7.0, predatorSpeed=1.12, diveSpeed=1.9, diveWait=1.8, reach=0.065, shelter=0.35)

    def start_dive(self, wish):
        """wish: [games], how likely each falcon dives, before the sigmoid. It has to wait after a dive."""
        start = (self._rand(self.games) < wish.sigmoid()) & (self.wait <= 0)
        self.dive, self.wait = torch.where(start, DIVE_TIME, self.dive), torch.where(start, self.r["diveWait"], self.wait)

    def move_falcon(self, way):
        """A 60th of a second. way: [games, 2], where it wants to fly, from -1 to 1. It pulls towards that speed."""
        fast = (self.dive > 0)[:, None]
        top, pull = torch.where(fast, self.r["diveSpeed"], self.r["predatorSpeed"]), torch.where(fast, DIVE_PULL, PULL)
        want = way * 2.1
        want = want * (top / want.norm(dim=-1, keepdim=True).clamp_min(1e-6)).clamp(max=1) - self.fvel
        self.fvel = self.fvel + want * (pull * DT / want.norm(dim=-1, keepdim=True).clamp_min(1e-6)).clamp(max=1)
        self.fpos = self.inside(self.fpos + self.fvel * DT)
        self.dive, self.wait = self.dive - DT, self.wait - DT

    def move_birds(self, turn, thrust):
        """A 60th of a second. turn and thrust: [games, birds, 1], from -1 to 1."""
        speed = self.vel.norm(dim=-1, keepdim=True).clamp_min(1e-6)
        ahead = self.vel / speed
        side = torch.stack([-ahead[..., 1], ahead[..., 0]], -1)
        v = self.vel + (ahead * thrust * THRUST + side * turn * self.r["agility"] * speed) * DT
        speed = v.norm(dim=-1, keepdim=True).clamp_min(1e-6)
        v = v * (speed.clamp(min(SLOWEST, self.r["preySpeed"]), self.r["preySpeed"]) / speed)
        p = self.pos + v * DT
        self.pos, self.vel = self.edge(p, v)

    def edge(self, p, v):
        """What the edges do to a bird at p with speed v: it bounces off."""
        return self.inside(p), torch.where(p.abs() > self.size, -p.sign() * v.abs() * 0.6, v)

    def catch(self):
        """Which birds the falcon has now: [games, birds]. Close neighbours make its claws reach less far."""
        return (self.pos - self.fpos[:, None]).norm(dim=-1) < self.r["reach"] / (1 + self.r["shelter"] * self.crowd)

    def arrive(self, caught):
        """New birds take the place of the caught ones. They come from the side that is further from the falcon."""
        side = torch.where(self.fpos[:, :1] > 0, -1.0, 1.0).expand(-1, self.birds)
        new = self.inside(torch.stack([side * self.size[0] * 0.98, (self._rand(self.games, self.birds) * 1.6 - 0.8) * self.size[1]], -1) + self._loose(self.games, self.birds))
        self.pos = torch.where(caught[..., None], new, self.pos)
        self.vel = torch.where(caught[..., None], torch.stack([-side, torch.zeros_like(side)], -1) * PACE, self.vel)

    def inside(self, p):
        """Nobody leaves the sky."""
        return torch.maximum(torch.minimum(p, self.size), -self.size)


if __name__ == "__main__":
    from practice import watch
    watch(World)
