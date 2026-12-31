"""The sky of the Flock benchmark for training, many games at once. In the browser it is the judge's own engine.

    sky = Flock(games=64)
    prey, predator = sky.observe()                     # [games, birds, 34] and [games, 328]
    caught = sky.step(prey_action, predator_action)    # [games, birds, 2] and [games, 3]; caught: [games, birds]

A world of your own can change any part of physics.py. Then those moves are played in Python, and the engine only looks.
"""
import numpy as np
import torch

import _lab
from physics import OFFICIAL, PREDATOR_OBS, PREY_OBS, WORLDS, Physics
from physics import DT, SUBSTEPS  # noqa: F401

where = lambda a: a.__array_interface__["data"][0]


def wait(answer):
    """Many games are played side by side, and then this waits for them."""
    if answer is not None:
        from pyodide.ffi import run_sync
        run_sync(answer)


def part(name, *shape):
    """Something in the sky. It is only fetched when somebody asks for it, and it can be set."""
    def get(self):
        if name not in self._now:
            out = np.empty((self.games, *(getattr(self, s) if isinstance(s, str) else s for s in shape)), "f4")
            wait(_lab.state(self.sky, name, where(out)))
            self._now[name] = torch.from_numpy(out)
        return self._now[name]

    def put(self, v):
        self._now[name], self._moved = v, True
    return property(get, put)


class Flock(Physics):
    pos, vel, crowd = part("pos", "birds", 2), part("vel", "birds", 2), part("crowd", "birds")
    fpos, fvel, dive, wait = part("fpos", 2), part("fvel", 2), part("dive"), part("wait")

    def __init__(self, games=16, rules=None, device="cpu", seed=None):
        self.r = {**OFFICIAL, **self.numbers, **(rules or {})}
        self.games, self.birds, self.device = games, round(self.r["birds"]), torch.device(device)
        self.dice, self.sky = torch.Generator(), None
        if seed is not None:
            self.dice.manual_seed(seed)
        self.reset()

    def reset(self):
        """Birds start in loose groups of twenty."""
        if self.sky is not None:
            _lab.close(self.sky)
        self.last = np.zeros((self.games, self.birds), "?")
        self.time, self.size = 0.0, torch.tensor([self.r["width"], self.r["height"]])
        self.sky = _lab.sky(self.games, list(self.r), [float(v) for v in self.r.values()], int(torch.randint(1 << 30, (1,), generator=self.dice)))
        self._play()
        return self.observe()

    def __del__(self):
        if getattr(self, "sky", None) is not None:
            _lab.close(self.sky)

    def change(self, world="Official"):
        """Another world from now on, in the middle of the games: its name, or numbers of your own, such as dict(sight=0.3).
        The number of birds stays, and so does the size of the sky, unless you name it: dict(width=1.5, height=1)."""
        stays = [k for k in ("birds", "width", "height") if k == "birds" or isinstance(world, str) or k not in world]
        world = {**WORLDS[world], **self.numbers} if isinstance(world, str) else {**OFFICIAL, **self.numbers, **world}
        rules = {**self.r, **{k: v for k, v in world.items() if k not in stays}}
        if rules != self.r:
            self.r, self.size = rules, torch.tensor([rules["width"], rules["height"]])
            _lab.change(self.sky, list(rules), [float(v) for v in rules.values()])
            self._look()

    def _play(self, *actions):
        self.views, self._now, self._moved = (np.empty((self.games, self.birds, PREY_OBS), "f4"), np.empty((self.games, PREDATOR_OBS), "f4")), {}, False
        wait(_lab.step(self.sky, *(map(where, actions) if actions else (0, 0, 0)), *map(where, self.views)))

    def _look(self):
        """The engine hears where everybody is now, and sees what they see."""
        if self._moved:
            birds = np.ascontiguousarray(torch.cat([self.pos, self.vel], -1).numpy(), "f4")
            falcons = np.ascontiguousarray(torch.cat([self.fpos, self.fvel, self.dive[:, None], self.wait[:, None]], -1).numpy(), "f4")
            _lab.place(self.sky, where(birds), where(falcons))
        self._play()

    def observe(self): return self.prey_view(), self.predator_view()
    def prey_view(self): return torch._lab_put(self.views[0], self.device)
    def predator_view(self): return torch._lab_put(self.views[1], self.device)

    def step(self, prey, predator):
        """A twentieth of a second. prey: turn and thrust from -1 to 1. predator: where to fly from -1 to 1, and how likely it dives, before the sigmoid."""
        a, b = (np.ascontiguousarray(v, "f4") for v in torch._lab_read(prey, predator))
        if a.shape != (self.games, self.birds, 2) or b.shape != (self.games, 3):
            raise ValueError(f"step() needs [{self.games}, {self.birds}, 2] for the birds and [{self.games}, 3] for the falcons, but got {list(a.shape)} and {list(b.shape)}")
        if self.own:
            caught = self._move(torch.from_numpy(a), torch.from_numpy(b))
            self.last = caught.numpy()
            self._look()
            return caught.to(self.device)
        if self._moved:  # somebody set a place or a speed
            self._look()
        caught = np.empty((self.games, self.birds), "?")
        self._play(a, b, caught)
        self.last = caught
        self.time += DT * SUBSTEPS
        return torch._lab_put(caught, self.device)

    def frame(self, game=0):
        """One game as plain numbers, to draw it: place and speed of every bird, the falcon (the same, its dive and its wait), the size of the sky, and who was just caught."""
        out = np.empty(self.birds * 4 + 6, "f4")
        wait(_lab.frame(self.sky, game, where(out)))
        return np.concatenate([out, self.size.numpy(), np.asarray(self.last[game], "f4")])


def export(net, path, side):
    """Writes a network as the ONNX file the leaderboard takes. net: [rows, 34] -> [rows, 2] for prey, [rows, 328] -> [rows, 3] for a predator."""
    data = torch.onnx.write(net, PREY_OBS if side == "prey" else PREDATOR_OBS)
    if hasattr(path, "write"):
        path.write(data)
    else:
        with open(path, "wb") as f:
            f.write(data)
