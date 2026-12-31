"""The network. Any network will do: only what goes in and what comes out is fixed.

In:   [rows, 328], what a falcon sees
Out:  [rows, 3], where to fly (x and y from -1 to 1), and how likely it dives, before the sigmoid

It may have 1,000,000 weights and take 60 ms to decide for everybody. It has no memory between decisions.
The README explains every number.
"""
import torch
import torch.nn as nn


class Model(nn.Module):
    def __init__(self, outputs=3, hidden=(128, 64)):
        super().__init__()
        self.layers = nn.Sequential(nn.Linear(328, hidden[0]), nn.Tanh(), nn.Linear(hidden[0], hidden[1]), nn.Tanh(), nn.Linear(hidden[1], outputs))
        with torch.no_grad():
            self.layers[-1].weight *= 0.01  # it starts without a preference

    def forward(self, view):
        return self.layers(view)
