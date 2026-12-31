import math

import numpy as np

from .. import _tensor
from .._tensor import Tensor, cat


def _all(ps): return [ps] if isinstance(ps, Tensor) else list(ps)


def clip_grad_norm_(parameters, max_norm, norm_type=2.0, error_if_nonfinite=False, foreach=None):
    grads = [p.grad.data for p in _all(parameters) if p.grad is not None]
    if norm_type == 2 and any(_tensor.on_card(g) for g in grads):  # without waiting for the card
        total = np.sqrt(sum((g * g).sum() for g in grads))
        less = np.minimum(max_norm / (total + 1e-6), 1)
        for g in grads:
            g *= less
        return Tensor(total)
    total = math.sqrt(sum(float(np.vdot(g, g)) for g in grads)) if norm_type == 2 else max((float(np.abs(g).max()) for g in grads), default=0.0)
    if total > max_norm:
        for g in grads:
            g *= np.float32(max_norm / (total + 1e-6))
    return Tensor(np.float32(total))


def clip_grad_value_(parameters, clip_value, foreach=None):
    for p in _all(parameters):
        if p.grad is not None:
            np.clip(p.grad.data, -clip_value, clip_value, out=p.grad.data)


def parameters_to_vector(parameters): return cat([p.reshape(-1) for p in parameters])


def vector_to_parameters(vec, parameters):
    at = 0
    for p in parameters:
        n = p.numel()
        p.data[...] = vec.data[at:at + n].reshape(p.shape)
        at += n
