import math
import sys
import types

import numpy as np

from . import _tensor
from ._tensor import F32, Tensor, switch


class Optimizer:
    def __init__(self, params, defaults):
        params = [params] if isinstance(params, Tensor) else list(params)
        if not params:
            raise ValueError("optimizer got an empty parameter list")
        self.param_groups = [{**defaults, **g, "params": [g["params"]] if isinstance(g["params"], Tensor) else list(g["params"])} for g in (params if isinstance(params[0], dict) else [{"params": params}])]
        self.defaults, self.state = defaults, {}

    def add_param_group(self, g): self.param_groups.append({**self.defaults, **g, "params": list(g["params"])})

    def zero_grad(self, set_to_none=True):
        for g in self.param_groups:
            for p in g["params"]:
                p.grad = None

    def step(self, closure=None):
        loss = None
        if closure is not None:
            with switch(True):
                loss = closure()
        for g in self.param_groups:
            for p in g["params"]:
                if p.grad is not None:
                    self._one(p.data, p.grad.data, self.state.setdefault(id(p), {}), g)
        if _tensor.card is not None:
            _tensor.card.step_done()
        return loss

    def state_dict(self): return {"state": self.state, "param_groups": [{k: v for k, v in g.items() if k != "params"} for g in self.param_groups]}

    def load_state_dict(self, d):
        self.state = d["state"]
        for g, h in zip(self.param_groups, d["param_groups"]):
            g.update(h)


class SGD(Optimizer):
    def __init__(self, params, lr=1e-3, momentum=0, dampening=0, weight_decay=0, nesterov=False, maximize=False):
        super().__init__(params, dict(lr=lr, momentum=momentum, dampening=dampening, weight_decay=weight_decay, nesterov=nesterov, maximize=maximize))

    def _one(self, w, d, s, g):
        d = (-d if g["maximize"] else d) + (F32.type(g["weight_decay"]) * w if g["weight_decay"] else 0)
        if g["momentum"]:
            s["m"] = g["momentum"] * s["m"] + (1 - g["dampening"]) * d if "m" in s else d
            d = d + g["momentum"] * s["m"] if g["nesterov"] else s["m"]
        w -= F32.type(g["lr"]) * d


class Adam(Optimizer):
    apart = False  # does the weight decay go around the averages?

    def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=0, amsgrad=False, maximize=False, **_):
        super().__init__(params, dict(lr=lr, betas=betas, eps=eps, weight_decay=weight_decay, maximize=maximize))

    def _one(self, w, d, s, g):
        (a, b), lr, decay = g["betas"], float(g["lr"]), g["weight_decay"]
        if g["maximize"]:
            d = -d
        if decay and self.apart:
            w *= F32.type(1 - lr * decay)
        elif decay:
            d = d + F32.type(decay) * w
        if not s:
            s.update(n=0, m=np.zeros_like(w), v=np.zeros_like(w))
        s["n"] += 1
        m, v = s["m"], s["v"]
        m *= F32.type(a); m += F32.type(1 - a) * d
        v *= F32.type(b); v += F32.type(1 - b) * d * d
        w -= F32.type(lr / (1 - a ** s["n"])) * m / (np.sqrt(v) / F32.type(math.sqrt(1 - b ** s["n"])) + F32.type(g["eps"]))


class AdamW(Adam):
    apart = True

    def __init__(self, params, lr=1e-3, betas=(0.9, 0.999), eps=1e-8, weight_decay=1e-2, **k): super().__init__(params, lr, betas, eps, weight_decay, **k)


class RMSprop(Optimizer):
    def __init__(self, params, lr=1e-2, alpha=0.99, eps=1e-8, weight_decay=0, momentum=0, **_):
        super().__init__(params, dict(lr=lr, alpha=alpha, eps=eps, weight_decay=weight_decay, momentum=momentum))

    def _one(self, w, d, s, g):
        d = d + F32.type(g["weight_decay"]) * w if g["weight_decay"] else d
        s["v"] = g["alpha"] * s.get("v", 0) + (1 - g["alpha"]) * d * d
        d = d / (np.sqrt(s["v"]) + g["eps"])
        if g["momentum"]:
            s["m"] = d = g["momentum"] * s.get("m", 0) + d
        w -= F32.type(g["lr"]) * d


class LRScheduler:
    def __init__(self, optimizer, last_epoch=-1):
        self.optimizer, self.last_epoch, self.base_lrs = optimizer, last_epoch, [g["lr"] for g in optimizer.param_groups]
        self.step()

    def step(self, *_):
        self.last_epoch += 1
        for g, lr in zip(self.optimizer.param_groups, self.base_lrs):
            g["lr"] = lr * self.at(self.last_epoch)

    def get_last_lr(self): return [g["lr"] for g in self.optimizer.param_groups]


class LambdaLR(LRScheduler):
    def __init__(self, optimizer, lr_lambda, last_epoch=-1):
        self.at = lr_lambda
        super().__init__(optimizer, last_epoch)


class LinearLR(LRScheduler):
    def __init__(self, optimizer, start_factor=1 / 3, end_factor=1.0, total_iters=5, last_epoch=-1):
        self.at = lambda n: start_factor + (end_factor - start_factor) * min(n, total_iters) / total_iters
        super().__init__(optimizer, last_epoch)


class CosineAnnealingLR(LRScheduler):
    def __init__(self, optimizer, T_max, eta_min=0.0, last_epoch=-1):
        low = eta_min / optimizer.param_groups[0]["lr"]
        self.at = lambda n: low + (1 - low) * (1 + math.cos(math.pi * n / T_max)) / 2
        super().__init__(optimizer, last_epoch)


class StepLR(LRScheduler):
    def __init__(self, optimizer, step_size, gamma=0.1, last_epoch=-1):
        self.at = lambda n: gamma ** (n // step_size)
        super().__init__(optimizer, last_epoch)


class ExponentialLR(LRScheduler):
    def __init__(self, optimizer, gamma, last_epoch=-1):
        self.at = lambda n: gamma ** n
        super().__init__(optimizer, last_epoch)


lr_scheduler = types.ModuleType("torch.optim.lr_scheduler")
lr_scheduler.__dict__.update({c.__name__: c for c in (LRScheduler, LambdaLR, LinearLR, CosineAnnealingLR, StepLR, ExponentialLR)})
sys.modules["torch.optim.lr_scheduler"] = lr_scheduler
