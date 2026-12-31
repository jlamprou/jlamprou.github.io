"""A small PyTorch for the browser. The same code runs with the real one, on your own computer."""
import contextlib
import io
import math
import pickle
import sys
import types

import numpy as np

from . import _tensor as _t
try:
    import _lab
    if _lab.limit():
        from . import _gpu
        _t.card = _gpu
except (ImportError, AttributeError):
    pass
from ._tensor import API, F32, Generator, Size, Tensor, device, switch  # noqa: F401

__version__ = "2.0 (the lab's small version)"
float32 = float = float64 = double = float16 = half = bfloat16 = F32
int64, long, int32, int, int16, short, int8, uint8 = (np.dtype(n) for n in ("int64", "int64", "int32", "int32", "int16", "int16", "int8", "uint8"))
bool = bool_ = np.dtype("bool")
dtype, FloatTensor, inf, pi, nan, e = np.dtype, Tensor, math.inf, math.pi, math.nan, math.e
strided, preserve_format, contiguous_format = None, None, None
globals().update(API)


def _new(data, dtype=None, requires_grad=False, device=None):
    data = np.asarray(data)
    if dtype is None and data.dtype.kind in "iu":
        dtype = int64
    data = _t.put(data, F32 if dtype is not None and np.dtype(dtype).kind == "f" else dtype)
    return Tensor(_t.card.shown(data) if _t.card is not None and device is not None and str(device) != "cpu" else data, requires_grad)


def _bare(x):
    return [_bare(v) for v in x] if isinstance(x, (list, tuple)) else x.data if isinstance(x, Tensor) else x


def tensor(data, dtype=None, device=None, requires_grad=False): return _new(np.array(_bare(data)), dtype, requires_grad, device)
def as_tensor(data, dtype=None, device=None): return data.to(dtype=dtype, device=device) if isinstance(data, Tensor) else _new(_bare(data), dtype, False, device)
def from_numpy(x): return Tensor(x)
asarray = as_tensor


def _made(f, kind="f"):
    def run(*s, dtype=None, device=None, requires_grad=False, generator=None, out=None, layout=None, pin_memory=False, size=None):
        return _new(f(_t.sizes(s) if size is None else tuple(size), (generator or _t.chance).dice), dtype or F32, requires_grad, device)
    return run


zeros, ones = _made(lambda s, _: np.zeros(s, F32)), _made(lambda s, _: np.ones(s, F32))
empty = zeros
rand, randn = _made(lambda s, d: d.random(s, F32)), _made(lambda s, d: d.standard_normal(s, F32))
def _like(f): return lambda x, dtype=None, device=None, requires_grad=False, **_: f(*x.shape, dtype=dtype or x.dtype, requires_grad=requires_grad, device=device or x.device)
zeros_like, ones_like, empty_like, rand_like, randn_like = map(_like, (zeros, ones, zeros, rand, randn))
def full(s, v, dtype=None, device=None, requires_grad=False): return _new(np.full(s, v), dtype, requires_grad, device)
def full_like(x, v, dtype=None, device=None): return _new(np.full(x.shape, v), dtype or x.dtype, False, device or x.device)
def arange(*a, dtype=None, device=None): return _new(np.arange(*[_bare(v) for v in a]), dtype, False, device)
def linspace(a, b, steps, dtype=None, device=None): return _new(np.linspace(a, b, steps, dtype=F32), None, False, device)
def logspace(a, b, steps, base=10, dtype=None, device=None): return _new(np.logspace(a, b, steps, base=base, dtype=F32))
def eye(n, m=None, dtype=None, device=None): return _new(np.eye(n, m, dtype=F32), dtype, False, device)
def randperm(n, generator=None, device=None, dtype=None): return _new((generator or _t.chance).dice.permutation(n), int64, False, device)


def randint(*a, size=None, generator=None, device=None, dtype=None):
    if size is None:
        *a, size = a
    return _new((generator or _t.chance).dice.integers(*([0, a[0]] if len(a) == 1 else a), size=tuple(size)), int64, False, device)


def normal(mean=0.0, std=1.0, size=None, generator=None):
    size = size or np.broadcast_shapes(np.shape(_bare(mean)), np.shape(_bare(std)))
    return Tensor(_bare(mean) + _bare(std) * (generator or _t.chance).dice.standard_normal(size, F32))


def bernoulli(p, generator=None): return Tensor(((generator or _t.chance).dice.random(p.shape, F32) < p.data).astype(F32))


def multinomial(p, num_samples, replacement=False, generator=None):
    p, dice = np.asarray(p.data), (generator or _t.chance).dice
    if replacement or num_samples == 1:
        total = np.cumsum(p, -1)
        return _new((total[..., None, :] < dice.random((*p.shape[:-1], num_samples, 1)) * total[..., -1:, None]).sum(-1).clip(0, p.shape[-1] - 1), int64)
    with np.errstate(divide="ignore"):
        return _new(np.argsort(-(np.log(p) + dice.gumbel(size=p.shape)), -1)[..., :num_samples], int64)


def meshgrid(*all_, indexing="ij"): return tuple(Tensor(v.copy()) for v in np.meshgrid(*[_bare(v) for v in all_], indexing=indexing))
def equal(x, y): return x.shape == y.shape and builtins_bool((x.data == y.data).all())
def allclose(x, y, rtol=1e-5, atol=1e-8): return builtins_bool(np.allclose(x.data, y.data, rtol, atol))
def isclose(x, y, rtol=1e-5, atol=1e-8): return Tensor(np.isclose(x.data, y.data, rtol, atol))
def bucketize(x, edges, right=False): return _new(np.searchsorted(_bare(edges), x.data, "right" if right else "left"), int64)
searchsorted = lambda edges, x, right=False: bucketize(x, edges, right)
def is_tensor(x): return isinstance(x, Tensor)
def numel(x): return x.numel()
def broadcast_shapes(*s): return Size(np.broadcast_shapes(*s))
def broadcast_to(x, s): return x.expand(*s)
builtins_bool = type(True)

no_grad, inference_mode, enable_grad = (lambda f=None: switch(False)(f) if callable(f) else switch(False)), (lambda *_: switch(False)), (lambda: switch(True))
set_grad_enabled = switch
def is_grad_enabled(): return _t.grads_on[0]


def manual_seed(seed):
    _t.chance.manual_seed(seed)
    return _t.chance


seed = lambda: manual_seed(None)
def set_num_threads(n): pass
def get_num_threads(): return 1
def set_default_dtype(d): pass
def set_default_device(d): pass
def set_float32_matmul_precision(p): pass
def use_deterministic_algorithms(*_, **__): pass
def compile(f=None, **_): return f if f is not None else (lambda g: g)
def result_type(*a): return np.result_type(*[_bare(v) for v in a])


def save(what, path):
    with (contextlib.nullcontext(path) if hasattr(path, "write") else open(path, "wb")) as f:
        pickle.dump(what, f)
    if not hasattr(path, "write"):
        _lab.saved(str(path))  # the page keeps last.pt, so that a training can go on another day


def load(path, map_location=None, weights_only=True):
    with (contextlib.nullcontext(path) if hasattr(path, "read") else open(path, "rb")) as f:
        data = f.read()
    if data[:2] != b"PK":
        return pickle.loads(data)
    out = {}  # from an earlier version of Flock Lab: actor/layers.0.weight, ...
    for name, v in np.load(io.BytesIO(data)).items():
        box, _, rest = name.partition("/")
        (out.setdefault(box, {}) if rest else out)[rest or box] = Tensor(v)
    return out


def _pack(t): return _unpack, (np.asarray(t.data), t.requires_grad, type(t))  # always on the processor
def _unpack(data, grad, kind):
    t = kind.__new__(kind)
    Tensor.__init__(t, data, grad)
    return t
Tensor.__reduce__ = _pack


def _module(name, **what):
    m = types.ModuleType(f"torch.{name}")
    m.__dict__.update(what)
    sys.modules[m.__name__] = m
    return m


def _grad(outputs, inputs, grad_outputs=None, retain_graph=None, create_graph=False, allow_unused=False):
    if create_graph:
        raise NotImplementedError("Gradients of gradients are not in the browser's small PyTorch. Run the same file with the real one")
    outs, ins = ([v] if isinstance(v, Tensor) else list(v) for v in (outputs, inputs))
    gs = [grad_outputs] if isinstance(grad_outputs, Tensor) else grad_outputs or [None] * len(outs)
    found = _t.flow({id(o): np.ones(o.shape, F32) if g is None else g.data for o, g in zip(outs, gs)}, outs, builtins_bool(retain_graph), {id(i) for i in ins})
    return tuple(Tensor(found[id(i)]) if id(i) in found else None for i in ins)


_off = dict(is_available=lambda: False, device_count=lambda: 0, manual_seed=lambda s: None, manual_seed_all=lambda s: None, empty_cache=lambda: None, synchronize=lambda: None)
cuda, xpu, mps = (_module(n, **_off) for n in ("cuda", "xpu", "mps"))
if _t.card is not None:  # the graphics card, whoever made it
    cuda.is_available, cuda.device_count, cuda.current_device, cuda.get_device_name = (lambda: True), (lambda: 1), (lambda: 0), (lambda *_: _lab.name())
    cuda.synchronize = lambda *_: _t.card.run_sync(_lab.idle())
backends = _module("backends", mps=mps, cudnn=types.SimpleNamespace(deterministic=False, benchmark=False))
accelerator = _module("accelerator", is_available=lambda: False, current_accelerator=lambda check_available=False: None)
autograd = _module("autograd", grad=_grad, set_detect_anomaly=lambda on: None, no_grad=no_grad)
special = _module("special", expit=API["sigmoid"], erf=API["erf"], logsumexp=API["logsumexp"], log_softmax=API["log_softmax"], softmax=API["softmax"])
linalg = _module("linalg", norm=lambda x, ord=2, dim=None, keepdim=False: API["norm"](x, ord or 2, dim, keepdim), vector_norm=lambda x, ord=2, dim=None, keepdim=False: API["norm"](x, ord, dim, keepdim),
                 inv=lambda x: Tensor(np.linalg.inv(x.data)), solve=lambda a, b: Tensor(np.linalg.solve(a.data, b.data)), qr=lambda x: tuple(Tensor(v) for v in np.linalg.qr(x.data)), eigh=lambda x: tuple(Tensor(v) for v in np.linalg.eigh(x.data)))

from . import nn, optim, distributions, onnx  # noqa: E402,F401
Parameter = nn.Parameter


def _lab_read(*xs): return _t.card.fetch(*[x.data for x in xs]) if _t.card is not None else [x.data for x in xs]
def _lab_put(x, device): return _new(x, None, False, device)


def _missing(where):
    def get(name):
        if name.startswith("__"):
            raise AttributeError(name)
        raise AttributeError(f"{where}.{name} is not in the browser's small PyTorch. Write it in another way, or run the same file with the real PyTorch on your own computer")
    return get


__getattr__ = _missing("torch")
nn.__getattr__, nn.functional.__getattr__, optim.__getattr__, distributions.__getattr__ = map(_missing, ("torch.nn", "torch.nn.functional", "torch.optim", "torch.distributions"))
def _no(self, name):
    if name.startswith("__"):
        raise AttributeError(name)
    raise AttributeError(f"Tensor.{name} is not in the browser's small PyTorch. Write it in another way, or run the same file with the real PyTorch on your own computer")
Tensor.__getattr__ = _no
