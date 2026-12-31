import math

import numpy as np

from .._tensor import F32, chance


def _put(t, data):
    t.data[...] = data
    return t


def calculate_gain(kind, a=None): return {"tanh": 5 / 3, "relu": math.sqrt(2), "leaky_relu": math.sqrt(2 / (1 + (a or 0.01) ** 2)), "selu": 3 / 4}.get(kind, 1.0)
def zeros_(t): return _put(t, 0)
def ones_(t): return _put(t, 1)
def constant_(t, val): return _put(t, val)
def uniform_(t, a=0.0, b=1.0, generator=None): return _put(t, chance.dice.uniform(a, b, t.shape))
def normal_(t, mean=0.0, std=1.0, generator=None): return _put(t, mean + std * chance.dice.standard_normal(t.shape, F32))
def trunc_normal_(t, mean=0.0, std=1.0, a=-2.0, b=2.0, generator=None): return _put(t, np.clip(mean + std * chance.dice.standard_normal(t.shape, F32), a, b))
def xavier_uniform_(t, gain=1.0, generator=None): return uniform_(t, -(e := gain * math.sqrt(6 / sum(t.shape))), e)
def xavier_normal_(t, gain=1.0, generator=None): return normal_(t, 0, gain * math.sqrt(2 / sum(t.shape)))
def _fan(t, mode): return t.shape[1] if mode == "fan_in" else t.shape[0]
def kaiming_uniform_(t, a=0, mode="fan_in", nonlinearity="leaky_relu", generator=None): return uniform_(t, -(e := calculate_gain(nonlinearity, a or 1e-9) * math.sqrt(3 / _fan(t, mode))), e)
def kaiming_normal_(t, a=0, mode="fan_in", nonlinearity="leaky_relu", generator=None): return normal_(t, 0, calculate_gain(nonlinearity, a or 1e-9) / math.sqrt(_fan(t, mode)))


def orthogonal_(t, gain=1.0, generator=None):
    rows, cols = t.shape[0], math.prod(t.shape[1:])
    q, r = np.linalg.qr(chance.dice.standard_normal((max(rows, cols), min(rows, cols))))
    q = q * np.sign(np.diag(r))
    return _put(t, gain * (q if rows >= cols else q.T).reshape(t.shape))
