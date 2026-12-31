"""Shows your training on this page while it runs: your model flying, its learning curve, and where it would stand.

    import live
    live.show(net, "predator", catches_a_minute)    # as often as you like, it costs almost nothing
    live.show(net, "predator", {"Boids": 120, "champion": 45})   # or against each opponent: the lab draws a line for each
    live.log(loss=0.31, entropy=1.2)                # any numbers of your own, each with its own small chart
    live.note("Now against Champion")               # marks this moment on the chart
    live.sky(sky)                                   # films the practice: after every step
    live.average(weights)                           # lets the lab use every core of the processor: after every round

net is a PyTorch network, or an .onnx file (its path, or its bytes).
"""
import json
import sys
import time
from pathlib import Path

import numpy as np

import _lab

MOST = 400
models, began = {}, time.time()


class Line:
    """A curve of at most MOST points. When there are more, neighbours are joined."""
    def __init__(self): self.points, self.join, self.part = [], 1, []

    def add(self, t, v):
        self.part.append(float(v))
        if len(self.part) >= self.join:
            self.points.append([t, float(f"{sum(self.part) / len(self.part):.4g}")])
            self.part = []
        if len(self.points) > MOST:
            self.points = [[b[0], (a[1] + b[1]) / 2] for a, b in zip(self.points[::2], self.points[1::2])]
            self.join *= 2


lines, notes, shares = {}, [], {}  # lines: (side or "", name) -> Line. shares: how much each opponent plays, from practice.py


def draw(t, group, values):
    """The newest numbers, each at the end of its line. Gives all lines of this group."""
    for name, v in values.items():
        if v == v and abs(v) != float("inf"):  # a number that is none has no place on a chart
            lines.setdefault((group, str(name)[:40]), Line()).add(t, v)
    return {name: list(l.points) for (g, name), l in lines.items() if g == group and name and l.points}


def log(**numbers):
    """Any numbers of your own, each with its own small chart: live.log(loss=0.31, entropy=1.2). They go out with the next show()."""
    draw(round(time.time() - began, 1), "", numbers)


def note(text):
    """Marks this moment on the chart: live.note("Now against Champion")."""
    notes.append([round(time.time() - began, 1), str(text)[:60]])
    del notes[:-40]


# On the processor there can be several copies of one training, each on a core of its own. rank: which one this is. Only the first one talks
rank, copies, clock = _lab.rank(), _lab.copies(), 0.0


def minutes():
    """Since it began. Several copies share one clock, which moves on whenever they agree. So they all decide the same."""
    return clock if copies > 1 else (time.time() - began) / 60


def _agree(weights, first, numbers):
    global clock
    if copies == 1:
        return numbers or {}
    from pyodide.ffi import run_sync
    all_ = [w.data for w in weights]
    flat = np.concatenate([np.asarray(a, "f4").ravel() for a in all_])
    got, at = json.loads(run_sync(_lab.agree(first, flat.__array_interface__["data"][0], flat.size, json.dumps(numbers or {})))), 0
    for a in all_:
        a[...] = flat[at:at + a.size].reshape(a.shape)
        at += a.size
    clock = got["minutes"]
    return got["numbers"]


def same(weights):
    """Every copy begins with the weights of the first one."""
    _agree(weights, True, None)


def average(weights, numbers=None):
    """A training that calls this runs on several cores at once. Every copy plays games of its own, and here they agree on the
    average of what they have learned. numbers: such as the rates. They are averaged too, and given back."""
    return _agree(weights, False, numbers)


def mixed(side, wanted):
    """The buttons on the page can change the shares while it trains."""
    from flock import wait
    wait(_lab.breathe())
    now = json.loads(_lab.mixed(side))
    return {name: now[name] for name in wanted if now.get(name)} if now.keys() >= wanted.keys() else wanted


film = {"frames": [], "who": None, "next": 0, "version": 0}


def sky(flock, game=0, seconds=3, wait=True, prey=None, predator=None):
    """Shows what is going on: call it after every step. It films one game for a moment, and begins again when that was seen.
    prey, predator: who plays in it, if you want the lab to look inside its head as well."""
    if rank or not film["frames"] and wait and time.time() < film["next"]:
        return
    now, who = flock.frame(game), (prey, predator)
    if film["frames"] and (film["who"] != who or len(film["frames"][0]) != len(now)):
        film["frames"] = []  # somebody else plays now, or another number of birds: that is another film
    film["frames"].append(now)
    film["who"] = who
    if len(film["frames"]) * 0.05 < seconds:
        return
    from flock import Flock
    data, film["frames"], film["next"], film["version"] = np.stack(film["frames"]).astype("f4"), [], time.time() + seconds * 0.7, film["version"] + 1
    about = dict(version=film["version"], frames=len(data), birds=flock.birds, prey=prey, predator=predator, rules={k: float(v) for k, v in flock.r.items()}, own=flock.own or type(flock).step is not Flock.step,
                 shapes=[[s[0], *map(float, s[1:])] for s in flock.shapes])
    _lab.film(json.dumps(about), data.__array_interface__["data"][0], data.size)


def show(net, side, catches=None, left=None, name=None, every=2):
    """net: None only hands over your numbers and notes. side: "prey" or "predator". catches: a minute, in your practice, or a dict with one number for each opponent. left: seconds until the end, if you know it.
    A new model is only prepared every few seconds, so this can be called in every round. Tells whether it was this time."""
    if rank:
        return False
    if net is None:
        return _lab.show("", json.dumps({"numbers": draw(0, "", {}), "notes": notes, "seconds": round(time.time() - began, 1)}), 0, 0)
    now = time.time()
    m = models.setdefault(side, {"version": 0, "at": 0})
    m["name"] = name or Path(sys.argv[0]).resolve().parent.name
    m["seconds"], m["left"] = round(now - began, 1), left
    if isinstance(catches, dict):  # against each opponent. The thick line is their average, as on the leaderboard
        m["each"] = draw(m["seconds"], side, catches)
        catches = sum(catches.values()) / len(catches) if catches else None
    if catches is not None:
        draw(m["seconds"], side, {"": catches})
    m["points"] = list(lines[side, ""].points) if (side, "") in lines else []
    m["numbers"], m["notes"], m["shares"] = draw(0, "", {}), list(notes), shares.get(side)
    data = np.empty(0, "u1")
    if new := now - m["at"] > every or isinstance(net, (str, Path, bytes, bytearray)):
        if isinstance(net, (str, Path)):
            data = Path(net).read_bytes()
        elif isinstance(net, (bytes, bytearray)):
            data = bytes(net)
        else:
            import torch
            data = torch.onnx.write(net, 34 if side == "prey" else 328)
        data = np.frombuffer(data, "u1").copy()
        m["version"], m["at"] = m["version"] + 1, time.time()
    _lab.show(side, json.dumps({k: m[k] for k in ("name", "version", "points", "each", "numbers", "notes", "shares", "seconds", "left") if k in m}), data.__array_interface__["data"][0], data.size)
    return new
