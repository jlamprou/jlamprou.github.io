import math
from collections import OrderedDict

import numpy as np

from .._tensor import API, F32, Tensor, chance, device as _device
from . import functional as F, init, utils  # noqa: F401


class Parameter(Tensor):
    __slots__ = ()

    def __new__(cls, data=None, requires_grad=True):
        return object.__new__(cls)

    def __init__(self, data=(), requires_grad=True):
        super().__init__(data, requires_grad)


class Module:
    def __init__(self, *_, **__):
        for k, v in dict(_parameters={}, _buffers={}, _modules={}, training=True).items():
            object.__setattr__(self, k, v)

    def __setattr__(self, name, v):
        if "_modules" not in self.__dict__:
            raise AttributeError("Call super().__init__() first, before anything is put into the module")
        for box, kind in ((self._parameters, Parameter), (self._modules, Module)):
            if isinstance(v, kind):  # it keeps its place among the others, as in PyTorch
                for other in (self._parameters, self._modules, self._buffers, self.__dict__):
                    if other is not box:
                        other.pop(name, None)
                box[name] = v
                return
            box.pop(name, None)
        if name in self._buffers:
            self._buffers[name] = v
        else:
            object.__setattr__(self, name, v)

    def __getattr__(self, name):
        for box in ("_parameters", "_buffers", "_modules"):
            if name in self.__dict__.get(box, ()):
                return self.__dict__[box][name]
        raise AttributeError(f"'{type(self).__name__}' object has no attribute '{name}'")

    def __call__(self, *a, **k): return self.forward(*a, **k)
    def forward(self, *_): raise NotImplementedError(f"{type(self).__name__} needs a forward()")
    def register_buffer(self, name, v, persistent=True): self._buffers[name] = v
    def register_parameter(self, name, v): self._parameters[name] = v
    def add_module(self, name, m): self._modules[name] = m
    register_module = add_module

    def named_modules(self, memo=None, prefix=""):
        memo = set() if memo is None else memo
        if id(self) not in memo:
            memo.add(id(self))
            yield prefix, self
            for n, m in self._modules.items():
                if m is not None:
                    yield from m.named_modules(memo, f"{prefix}.{n}" if prefix else n)

    def modules(self): return (m for _, m in self.named_modules())
    def children(self): return iter(self._modules.values())
    def named_children(self): return iter(self._modules.items())

    def _all(self, box, prefix=""):
        seen = set()
        for where, m in self.named_modules():
            for n, v in getattr(m, box).items():
                if v is not None and id(v) not in seen:
                    seen.add(id(v))
                    yield ".".join(filter(None, (prefix, where, n))), v

    def named_parameters(self, prefix="", recurse=True): return self._all("_parameters", prefix)
    def named_buffers(self, prefix="", recurse=True): return self._all("_buffers", prefix)
    def parameters(self, recurse=True): return (p for _, p in self.named_parameters())
    def buffers(self, recurse=True): return (b for _, b in self.named_buffers())
    def state_dict(self): return OrderedDict((n, v.detach()) for box in ("_parameters", "_buffers") for n, v in self._all(box))

    def load_state_dict(self, state, strict=True, assign=False):
        mine = {n: v for box in ("_parameters", "_buffers") for n, v in self._all(box)}
        if strict and mine.keys() != state.keys():
            raise RuntimeError(f"Error(s) in loading state_dict: missing {sorted(mine.keys() - state.keys())}, unexpected {sorted(state.keys() - mine.keys())}")
        for n, v in state.items():
            if n in mine:
                if mine[n].shape != v.shape:
                    raise RuntimeError(f"Error(s) in loading state_dict: size mismatch for {n}: {tuple(v.shape)} instead of {tuple(mine[n].shape)}")
                mine[n].data[...] = v.data

    def train(self, mode=True):
        for m in self.modules():
            object.__setattr__(m, "training", mode)
        return self

    def eval(self): return self.train(False)
    def to(self, device=None, *_, **__):
        if isinstance(device, (str, _device)):
            for m in self.modules():
                for box in (m._parameters, m._buffers):
                    for v in box.values():
                        if v is not None:
                            v.data = v.detach().moved(device).data
        return self

    def cpu(self): return self.to("cpu")
    def cuda(self, *_): return self.to("cuda")
    def float(self): return self
    double = half = share_memory = float

    def requires_grad_(self, on=True):
        for p in self.parameters():
            p.requires_grad = on
        return self

    def zero_grad(self, set_to_none=True):
        for p in self.parameters():
            p.grad = None

    def apply(self, f):
        for m in self.children():
            m.apply(f)
        f(self)
        return self

    def extra_repr(self): return ""

    def __repr__(self):
        rows = [f"  ({n}): " + repr(m).replace("\n", "\n  ") for n, m in self._modules.items()]
        return f"{type(self).__name__}({self.extra_repr()}" + ("\n" + "\n".join(rows) + "\n" if rows else "") + ")"


class Sequential(Module):
    def __init__(self, *all_):
        super().__init__()
        for n, m in (all_[0].items() if len(all_) == 1 and isinstance(all_[0], dict) else enumerate(all_)):
            self._modules[str(n)] = m

    def forward(self, x):
        for m in self._modules.values():
            x = m(x)
        return x

    def append(self, m):
        self._modules[str(len(self._modules))] = m
        return self

    def __getitem__(self, i): return Sequential(*list(self._modules.values())[i]) if isinstance(i, slice) else list(self._modules.values())[i]
    def __len__(self): return len(self._modules)
    def __iter__(self): return iter(self._modules.values())


class ModuleList(Sequential):
    def __init__(self, all_=()): super().__init__(*all_)
    def __getitem__(self, i): return ModuleList(list(self._modules.values())[i]) if isinstance(i, slice) else list(self._modules.values())[i]

    def extend(self, all_):
        for m in all_:
            self.append(m)
        return self


class ModuleDict(Module):
    def __init__(self, all_=()):
        super().__init__()
        self._modules.update(all_)

    def __getitem__(self, k): return self._modules[k]
    def __setitem__(self, k, m): self._modules[k] = m
    def __contains__(self, k): return k in self._modules
    def __iter__(self): return iter(self._modules)
    def keys(self): return self._modules.keys()
    def values(self): return self._modules.values()
    def items(self): return self._modules.items()


class ParameterList(Module):
    def __init__(self, all_=()):
        super().__init__()
        for k, p in enumerate(all_):
            self._parameters[str(k)] = p

    def append(self, p): self._parameters[str(len(self._parameters))] = p
    def __getitem__(self, i): return list(self._parameters.values())[i]
    def __len__(self): return len(self._parameters)
    def __iter__(self): return iter(self._parameters.values())


class Linear(Module):
    def __init__(self, in_features, out_features, bias=True, device=None, dtype=None):
        super().__init__()
        self.in_features, self.out_features = in_features, out_features
        edge = 1 / math.sqrt(in_features)
        self.weight = Parameter(chance.dice.uniform(-edge, edge, (out_features, in_features)))
        self.bias = Parameter(chance.dice.uniform(-edge, edge, out_features)) if bias else None

    def forward(self, x): return API["linear"](x, self.weight, self.bias)
    def extra_repr(self): return f"in_features={self.in_features}, out_features={self.out_features}, bias={self.bias is not None}"


class Embedding(Module):
    def __init__(self, num_embeddings, embedding_dim, **_):
        super().__init__()
        self.weight = Parameter(chance.dice.standard_normal((num_embeddings, embedding_dim)))

    def forward(self, i): return self.weight[i]


class LayerNorm(Module):
    def __init__(self, normalized_shape, eps=1e-5, elementwise_affine=True, bias=True, **_):
        super().__init__()
        self.normalized_shape, self.eps = tuple(normalized_shape) if isinstance(normalized_shape, (tuple, list)) else (normalized_shape,), eps
        self.weight = Parameter(np.ones(self.normalized_shape, F32)) if elementwise_affine else None
        self.bias = Parameter(np.zeros(self.normalized_shape, F32)) if elementwise_affine and bias else None

    def forward(self, x): return F.layer_norm(x, self.normalized_shape, self.weight, self.bias, self.eps)
    def extra_repr(self): return f"{self.normalized_shape}, eps={self.eps}"


class RMSNorm(Module):
    def __init__(self, normalized_shape, eps=1e-6, **_):
        super().__init__()
        self.eps, self.weight = eps, Parameter(np.ones(normalized_shape, F32))

    def forward(self, x): return x / ((x * x).mean(-1, keepdim=True) + self.eps).sqrt() * self.weight


class Dropout(Module):
    def __init__(self, p=0.5, inplace=False):
        super().__init__()
        self.p = p

    def forward(self, x): return F.dropout(x, self.p, self.training)


class Flatten(Module):
    def __init__(self, start_dim=1, end_dim=-1):
        super().__init__()
        self.between = start_dim, end_dim

    def forward(self, x): return x.flatten(*self.between)


class Unflatten(Module):
    def __init__(self, dim, unflattened_size):
        super().__init__()
        self.how = dim, unflattened_size

    def forward(self, x): return x.unflatten(*self.how)


class MultiheadAttention(Module):
    def __init__(self, embed_dim, num_heads, dropout=0.0, bias=True, batch_first=False, **_):
        super().__init__()
        self.embed_dim, self.num_heads, self.batch_first = embed_dim, num_heads, batch_first
        self.q, self.k, self.v, self.out_proj = (Linear(embed_dim, embed_dim, bias) for _ in range(4))

    def forward(self, query, key, value, key_padding_mask=None, need_weights=True, attn_mask=None, **_):
        if not self.batch_first:
            query, key, value = (t.transpose(0, 1) for t in (query, key, value))
        q, k, v = (f(t).unflatten(-1, (self.num_heads, -1)).transpose(1, 2) for f, t in ((self.q, query), (self.k, key), (self.v, value)))
        w = q @ k.transpose(-1, -2) / math.sqrt(q.shape[-1])
        if attn_mask is not None:
            w = w.masked_fill(attn_mask, -1e9) if attn_mask.dtype == np.bool_ else w + attn_mask
        if key_padding_mask is not None:
            w = w.masked_fill(key_padding_mask[:, None, None], -1e9)
        w = w.softmax(-1)
        out = self.out_proj((w @ v).transpose(1, 2).flatten(2))
        return out if self.batch_first else out.transpose(0, 1), w.mean(1) if need_weights else None


def _simple(name, f, *names):
    def start(self, *a, inplace=False, reduction="mean", **k):
        Module.__init__(self)
        self.how = {**dict(zip(names, a)), **k}
        if name.endswith("Loss"):
            self.how["reduction"] = reduction

    def forward(self, *x): return f(*x, **self.how)
    globals()[name] = type(name, (Module,), {"__init__": start, "forward": forward, "extra_repr": lambda self: ", ".join(f"{a}={b}" for a, b in self.how.items())})


for _n, _f, *_a in (("Tanh", F.tanh), ("ReLU", F.relu), ("Sigmoid", F.sigmoid), ("GELU", F.gelu, "approximate"), ("SiLU", F.silu), ("ELU", F.elu, "alpha"), ("LeakyReLU", F.leaky_relu, "negative_slope"), ("Softplus", F.softplus),
                    ("Softmax", F.softmax, "dim"), ("LogSoftmax", F.log_softmax, "dim"), ("Hardswish", F.hardswish), ("Hardtanh", F.hardtanh, "min_val", "max_val"), ("ReLU6", F.relu6), ("Softsign", F.softsign), ("Mish", F.mish), ("LogSigmoid", F.logsigmoid), ("Identity", lambda x, **_: x),
                    ("MSELoss", F.mse_loss), ("L1Loss", F.l1_loss), ("SmoothL1Loss", F.smooth_l1_loss), ("HuberLoss", F.huber_loss), ("CrossEntropyLoss", F.cross_entropy), ("NLLLoss", F.nll_loss), ("BCELoss", F.binary_cross_entropy), ("BCEWithLogitsLoss", F.binary_cross_entropy_with_logits)):
    _simple(_n, _f, *_a)
