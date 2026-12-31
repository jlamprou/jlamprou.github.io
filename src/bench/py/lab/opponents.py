"""Whom to train against: a simple rule, or any model on the leaderboard, for many games at once.

    from opponents import opponent
    birds = opponent("prey", "solitary", device)        # a folder in models/prey, "Boids", or the path of an .onnx file
    action = birds(prey_view)                           # [games, birds, 34] -> [games, birds, 2]
    falcon = opponent("predator", "Ambusher", device)   # [games, 328] -> [games, 3]
    official("prey")                                    # the birds that every falcon on the leaderboard meets now

practice.py puts several of them into the games of one training.
"""
from pathlib import Path

import numpy as np
import torch

import _lab
from flock import wait

where = lambda a: a.__array_interface__["data"][0]


def official(side):
    """Whom the leaderboard uses on this side right now: the two built-in rules, and its leaders."""
    return _lab.official(side).split()


def opponent(side, name, device="cpu"):
    """side: "prey" or "predator". name: a simple rule, a folder of the leaderboard, or the path of an .onnx file."""
    file = np.frombuffer(Path(name).read_bytes(), "u1").copy() if str(name).endswith(".onnx") else np.empty(0, "u1")
    who, outs = _lab.pilot(side, str(name), where(file), file.size), 2 if side == "prey" else 3
    if isinstance(who, str):
        raise ValueError(who)

    def act(view):
        x = np.ascontiguousarray(view.detach().cpu().numpy(), "f4")
        out = np.empty((*x.shape[:-1], outs), "f4")
        wait(_lab.act(who, where(x), x.size // x.shape[-1], where(out)))
        return torch.from_numpy(out).to(view.device)
    return act
