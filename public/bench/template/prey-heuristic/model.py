"""How these birds fly. Nothing here learns: it is a rule, written in PyTorch so that the judge can read it like any other model.

In:   [rows, 34], what a bird sees
Out:  [rows, 2], turn (left is positive) and speed up, both from -1 to 1

Every row is another bird that decides on its own. It always flies towards +x, so y tells left from right.
Right now this is Runaway, one of the rules that everybody meets. A copy gets no place, so change it.
The README explains every number.
"""
import torch
import torch.nn as nn


class Model(nn.Module):
    def forward(self, view):
        edge = view[:, 2]  # pushes away from the edges
        falcon, near = view[:, 4], view[:, 5]  # on which side the falcon is, and how close: 0 is out of sight
        # view[:, 10:].reshape(-1, 6, 4) are the 6 nearest birds: where they are (2 numbers) and how they move (2)
        side = torch.where(falcon < 0, -1.0, 1.0)
        turn = 3 * edge - 3 * side * near  # away from it
        speed = 4 * near
        return torch.stack([turn, speed], 1)
