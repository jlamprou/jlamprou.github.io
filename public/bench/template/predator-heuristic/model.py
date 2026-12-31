"""How this falcon flies. Nothing here learns: it is a rule, written in PyTorch so that the judge can read it like any other model.

In:   [rows, 328], what a falcon sees
Out:  [rows, 3], where to fly (x and y from -1 to 1), and how likely it dives, before the sigmoid

Right now this is Chaser, one of the rules that everybody meets. A copy gets no place, so change it.
The README explains every number.
"""
import torch
import torch.nn as nn

DIVE = 0.25  # how close a bird must be


class Model(nn.Module):
    def forward(self, view):
        easiest = view[:, 40:52]  # the easiest bird. The next ones follow, 24 in all, 12 numbers each
        x, y = easiest[:, 0], easiest[:, 1]  # where it is, seen from the falcon
        # easiest[:, 5:7] is how fast it flies. Where will it be when you get there?
        far = torch.sqrt(x * x + y * y).clamp(min=1e-6)
        dive = torch.where(far < DIVE, 9.0, -9.0)  # 9 is a sure yes
        return torch.stack([x / far, y / far, dive], 1)
