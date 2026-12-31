"""How everything moves in the official world, for many games at once. A world of your own starts from it and changes any part:

    from flock import DT, Flock

    class World(Flock):
        def move_birds(self, turn, thrust):
            super().move_birds(turn, thrust)
            self.vel = self.vel + torch.tensor([0.5, 0.0]) * DT    # wind from the left

What everything is: pos and vel [games, birds, 2] for the birds, fpos and fvel [games, 2] for the falcons, dive and wait
[games] in seconds (how much of the dive is left, and how long until the next one), crowd [games, birds] close neighbours,
size [2] from the middle of the sky to its edges, r the numbers of this world, and time in seconds.
"""
import torch

OFFICIAL = dict(birds=240, width=2.4, height=1.5, sight=0.5, alarm=1.0, preySpeed=0.78, agility=7.0, predatorSpeed=1.12,
               diveSpeed=1.9, diveWait=1.8, reach=0.065, shelter=0.35)
WORLDS = {"Official": OFFICIAL, "Fog": {**OFFICIAL, "sight": 0.25, "alarm": 0.5}, "No shelter": {**OFFICIAL, "shelter": 0.0}}
DT, SUBSTEPS, NEAR, WATCHED, WAYS = 1 / 60, 3, 6, 24, 16
PREY_OBS, PREDATOR_OBS = 10 + 4 * NEAR, 8 + 2 * WAYS + 12 * WATCHED
PACE, SLOWEST, THRUST, WALL, CLOSE, PULL, DIVE_PULL, DIVE_TIME = 0.4, 0.28, 2.0, 0.35, 0.13, 5.5, 14.0, 0.28


class Physics:
    numbers = {}  # what is different from OFFICIAL: dict(sight=0.3, predatorSpeed=1.3)
    shapes = ()  # what else there is to see: ("circle", x, y, radius) or ("line", x, y, x, y). The lab draws them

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

    @property
    def own(self):
        """Does this world change more than its numbers?"""
        return any(getattr(type(self), p) is not getattr(Physics, p) for p in PARTS)

    def _rand(self, *shape): return torch.rand(*shape, generator=self.dice, device=self.pos.device)
    def _loose(self, *s): return (self._rand(*s, 2) + self._rand(*s, 2) - 1) * 0.5

    @torch.no_grad()
    def _move(self, prey, predator):
        turn, thrust = prey.clamp(-1, 1).split(1, -1)
        way = predator[:, :2].clamp(-1, 1)
        self.start_dive(predator[:, 2])
        caught = torch.zeros(self.games, self.birds, dtype=torch.bool, device=self.pos.device)
        for _ in range(SUBSTEPS):
            self.move_falcon(way)
            self.move_birds(turn, thrust)
            caught = caught | self.catch()
        self.arrive(caught)
        self.time += DT * SUBSTEPS
        return caught


PARTS = "start_dive", "move_falcon", "move_birds", "edge", "catch", "arrive", "inside"
