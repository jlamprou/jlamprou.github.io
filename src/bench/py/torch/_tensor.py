"""A small PyTorch for the browser: tensors that remember how they were made, so that gradients can flow back.
The names and the behaviour are PyTorch's, as far as they go. The numbers live in numpy, and everything is float32."""
import math

import numpy as np

try:
    import _lab as fast  # the lab's own loops, for what takes long
    fast.mul
except (ImportError, AttributeError):
    fast = None

card = None  # numbers on the graphics card, when that was chosen
API, grads_on, F32 = {}, [True], np.dtype("float32")
trace = None  # while a network is written as ONNX: a list of everything that is done


class Size(tuple):
    def numel(self):
        return math.prod(self)


class device:
    def __init__(self, name="cpu", index=None):
        self.type = str(name).split(":")[0]

    def __repr__(self):
        return f"device(type='{self.type}')"

    def __str__(self):
        return self.type

    def __eq__(self, other):
        return str(self) == str(other)

    def __hash__(self):
        return hash(self.type)


class Generator:
    def __init__(self, device=None):
        self.manual_seed(None)

    def manual_seed(self, seed):
        self.dice = np.random.default_rng(seed)
        return self


chance = Generator()


class switch:
    """no_grad and its relatives: for a block, or for a whole function."""
    def __init__(self, on):
        self.on = on

    def __enter__(self):
        self.was, grads_on[0] = grads_on[0], self.on

    def __exit__(self, *_):
        grads_on[0] = self.was

    def __call__(self, f):
        def run(*a, **k):
            with switch(self.on):
                return f(*a, **k)
        return run


def on_card(x):
    return card is not None and isinstance(x, card.Gpu)


def put(x, dtype=None):
    x = x if on_card(x) else np.asarray(x)
    if dtype is not None:
        return x.astype(dtype, copy=False)
    return x.astype(F32) if x.dtype.kind == "f" and x.dtype != F32 else x.astype(np.int64) if x.dtype == np.int32 else x  # numpy counts with 32 bits in the browser


def raw(x):
    return x.data if isinstance(x, Tensor) else x


def make(data, prev=(), kind=None, given=(), **attr):
    out = Tensor.__new__(Tensor)
    out.data, out.grad = put(data), None
    out._prev = [(p, f) for p, f in prev if isinstance(p, Tensor) and p.requires_grad] if grads_on[0] else []
    out.requires_grad, out._leaf = bool(out._prev), not out._prev
    if trace is not None:
        trace.add(kind, given, attr, out)
    return out


def fit(g, shape):
    """A gradient in the shape of what it belongs to, when that was stretched on the way."""
    if g.shape == shape:
        return g
    if g.ndim > len(shape):
        g = g.sum(axis=tuple(range(g.ndim - len(shape))))
    axes = tuple(i for i, (a, b) in enumerate(zip(g.shape, shape)) if b == 1 and a != 1)
    return g.sum(axis=axes, keepdims=True) if axes else g


def api(f):
    API[f.__name__.rstrip("_")] = f
    return f


# ---- Products of matrices
def where_is(x):
    return x.__array_interface__["data"][0]


def filled(x, rows, cols):
    if x.shape[-2:] == (rows, cols):
        return np.ascontiguousarray(x, F32)
    out = np.zeros((*x.shape[:-2], rows, cols), F32)
    out[..., :x.shape[-2], :x.shape[-1]] = x
    return out


def up4(n):
    return -(-n // 4) * 4


def product(a, b):
    """a @ b"""
    if card is not None and (on_card(a) or on_card(b)):
        return card.product(a, b)
    if fast is None or a.ndim < 2 or b.ndim < 2 or a.dtype != F32 or b.dtype != F32 or a.size * b.shape[-1] < 2000:
        return a @ b
    if b.ndim == 2 and a.ndim > 2:
        return product(a.reshape(-1, a.shape[-1]), b).reshape(*a.shape[:-1], b.shape[-1])
    m, k, n = a.shape[-2], a.shape[-1], b.shape[-1]
    if k != b.shape[-2]:
        raise RuntimeError(f"mat1 and mat2 shapes cannot be multiplied ({m}x{k} and {b.shape[-2]}x{n})")
    many = np.broadcast_shapes(a.shape[:-2], b.shape[:-2])
    if many:
        a, b = np.broadcast_to(a, (*many, m, k)), np.broadcast_to(b, (*many, k, n))
    k4, n4 = up4(k), up4(n)
    a, b, c = filled(a, m, k4), filled(b, k4, n4), np.zeros((*many, m, n4), F32)
    fast.mul(where_is(c), where_is(b), where_is(a), m, k4, n4, math.prod(many))
    return c if n4 == n else c[..., :n].copy()


def outer(a, d):
    """a.T @ d, for two tall matrices"""
    if card is not None and (on_card(a) or on_card(d)):
        return product(a.T, d)
    if fast is None or a.dtype != F32 or d.dtype != F32 or a.size * d.shape[1] < 2000:
        return a.T @ d
    m, k, n = up4(a.shape[0]), a.shape[1], d.shape[1]
    n4 = up4(n)
    a, d, g = filled(a, m, k), filled(d, m, n4), np.zeros((k, n4), F32)
    fast.outer(where_is(g), where_is(a), where_is(d), m, k, n4)
    return g if n4 == n else g[:, :n].copy()


@api
def matmul(x, y):
    a, b = raw(x), raw(y)
    if a.ndim == 1 or b.ndim == 1:
        if a.ndim == b.ndim:
            return sum_(x * y)
        return squeeze(matmul(unsqueeze(x, 0), y), -2) if a.ndim == 1 else squeeze(matmul(x, unsqueeze(y, -1)), -1)
    if a.shape[-1] != b.shape[-2]:
        raise RuntimeError(f"mat1 and mat2 shapes cannot be multiplied ({a.shape[-2]}x{a.shape[-1]} and {b.shape[-2]}x{b.shape[-1]})")

    def to_b(g):
        if b.ndim == 2:
            return outer(a.reshape(-1, a.shape[-1]), g.reshape(-1, g.shape[-1]))
        return fit(product(a.swapaxes(-1, -2), g), b.shape)
    return make(product(a, b), [(x, lambda g: fit(product(g, b.swapaxes(-1, -2)), a.shape)), (y, to_b)], "MatMul", (x, y))


@api
def linear(x, weight, bias=None):
    a, w = x.data, weight.data
    if a.shape[-1] != w.shape[1]:
        raise RuntimeError(f"mat1 and mat2 shapes cannot be multiplied ({math.prod(a.shape[:-1])}x{a.shape[-1]} and {w.shape[1]}x{w.shape[0]})")
    flat = a.reshape(-1, a.shape[-1])
    out = product(flat, w.T).reshape(*a.shape[:-1], w.shape[0])
    if bias is not None:
        out = out + bias.data
    return make(out, [(x, lambda g: product(g.reshape(-1, g.shape[-1]), w).reshape(a.shape)), (weight, lambda g: outer(g.reshape(-1, g.shape[-1]), flat)), (bias, lambda g: g.reshape(-1, g.shape[-1]).sum(0))], "linear", (x, weight, bias))


# ---- Number by number
def two(name, kind, f, da, db):
    def run(x, y, **_):
        a, b = raw(x), raw(y)
        out = f(a, b)
        return make(out, [(x, lambda g: fit(da(g, a, b, out), np.shape(a))), (y, lambda g: fit(db(g, a, b, out), np.shape(b)))], kind, (x, y))
    run.__name__ = name
    API[name] = run
    return run


def one(name, kind, f, d):
    def run(x):
        a = x.data
        out = put(f(a))
        return make(out, [(x, lambda g: d(g, a, out))], kind, (x,))
    run.__name__ = name
    API[name] = run
    return run


add = two("add", "Add", lambda a, b: a + b if not (is_bool(a) and is_bool(b)) else a | b, lambda g, a, b, o: g, lambda g, a, b, o: g)
sub = two("sub", "Sub", lambda a, b: a - b, lambda g, a, b, o: g, lambda g, a, b, o: -g)
mul = two("mul", "Mul", lambda a, b: a * b, lambda g, a, b, o: g * b, lambda g, a, b, o: g * a)
div = two("div", "Div", lambda a, b: np.true_divide(a, b), lambda g, a, b, o: g / b, lambda g, a, b, o: -g * o / b)
pow_ = two("pow", "Pow", lambda a, b: a ** b, lambda g, a, b, o: g * b * a ** (b - 1), lambda g, a, b, o: g * o * np.log(np.where(a > 0, a, 1)))
maximum = two("maximum", "Max", np.maximum, lambda g, a, b, o: g * ((a > b) + 0.5 * (a == b)), lambda g, a, b, o: g * ((a < b) + 0.5 * (a == b)))
minimum = two("minimum", "Min", np.minimum, lambda g, a, b, o: g * ((a < b) + 0.5 * (a == b)), lambda g, a, b, o: g * ((a > b) + 0.5 * (a == b)))
fmod = two("fmod", None, np.fmod, lambda g, a, b, o: g, lambda g, a, b, o: -g * np.trunc(a / b))
remainder = two("remainder", "Mod", np.mod, lambda g, a, b, o: g, lambda g, a, b, o: -g * np.floor(a / b))
floor_divide = two("floor_divide", None, np.floor_divide, lambda g, a, b, o: g * 0, lambda g, a, b, o: g * 0)
atan2 = two("atan2", None, np.arctan2, lambda g, a, b, o: g * b / (a * a + b * b), lambda g, a, b, o: -g * a / (a * a + b * b))
for name, kind, f in (("eq", "Equal", np.equal), ("ne", "ne", np.not_equal), ("lt", "Less", np.less), ("le", "LessOrEqual", np.less_equal), ("gt", "Greater", np.greater), ("ge", "GreaterOrEqual", np.greater_equal), ("logical_and", "And", np.logical_and), ("logical_or", "Or", np.logical_or), ("logical_xor", None, np.logical_xor)):
    two(name, kind, f, None, None)
    API[name] = (lambda run: lambda x, y: without(run, x, y))(API[name])


def without(run, *a):
    with switch(False):
        return run(*a)


def is_bool(a):
    return getattr(a, "dtype", None) == np.bool_ or isinstance(a, bool)


def tanh_of(a):
    if fast is None or a.size < 64 or on_card(a):
        return np.tanh(a)
    a, out = np.ascontiguousarray(a, F32), np.empty(a.shape, F32)
    fast.tanh(where_is(out), where_is(a), a.size)
    return out


def tanh_back(g, o):
    if fast is None or o.size < 64 or g.dtype != F32 or on_card(g) or on_card(o):
        return g * (1 - o * o)
    g, out = np.ascontiguousarray(g), np.empty(o.shape, F32)
    fast.slope(where_is(out), where_is(g), where_is(o), o.size)
    return out


def sigmoid_of(a):
    return 1 / (1 + np.exp(-np.clip(a, -88, 88)))


def erf_of(x):
    """Good to seven digits, as float32 is."""
    z = np.abs(x)
    t = 1 / (1 + 0.5 * z)
    r = t * np.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))))
    return np.where(x >= 0, 1 - r, r - 1)


neg = one("neg", "Neg", lambda a: -a, lambda g, a, o: -g)
exp = one("exp", "Exp", np.exp, lambda g, a, o: g * o)
log = one("log", "Log", np.log, lambda g, a, o: g / a)
sqrt = one("sqrt", "Sqrt", np.sqrt, lambda g, a, o: g / (2 * o))
abs_ = one("abs", "Abs", np.abs, lambda g, a, o: g * np.sign(a))
sign = one("sign", "Sign", np.sign, lambda g, a, o: g * 0)
floor = one("floor", "Floor", np.floor, lambda g, a, o: g * 0)
ceil = one("ceil", "Ceil", np.ceil, lambda g, a, o: g * 0)
round_ = one("round", None, np.round, lambda g, a, o: g * 0)
trunc = one("trunc", None, np.trunc, lambda g, a, o: g * 0)
tanh = one("tanh", "Tanh", tanh_of, lambda g, a, o: tanh_back(g, o))
sigmoid = one("sigmoid", "Sigmoid", sigmoid_of, lambda g, a, o: g * o * (1 - o))
relu = one("relu", "Relu", lambda a: np.maximum(a, 0), lambda g, a, o: g * (a > 0))
softplus = one("softplus", "Softplus", lambda a: np.logaddexp(0, a), lambda g, a, o: g * sigmoid_of(a))
sin = one("sin", "Sin", np.sin, lambda g, a, o: g * np.cos(a))
cos = one("cos", "Cos", np.cos, lambda g, a, o: -g * np.sin(a))
tan = one("tan", None, np.tan, lambda g, a, o: g * (1 + o * o))
atan = one("atan", "Atan", np.arctan, lambda g, a, o: g / (1 + a * a))
asin = one("asin", None, np.arcsin, lambda g, a, o: g / np.sqrt(1 - a * a))
acos = one("acos", None, np.arccos, lambda g, a, o: -g / np.sqrt(1 - a * a))
atanh = one("atanh", None, np.arctanh, lambda g, a, o: g / (1 - a * a))
erf = one("erf", "Erf", erf_of, lambda g, a, o: g * 2 / math.sqrt(math.pi) * np.exp(-a * a))
expm1 = one("expm1", None, np.expm1, lambda g, a, o: g * (o + 1))
log1p = one("log1p", None, np.log1p, lambda g, a, o: g / (1 + a))
reciprocal = one("reciprocal", "Reciprocal", lambda a: 1 / a, lambda g, a, o: -g * o * o)
logical_not = one("logical_not", "Not", np.logical_not, None)
API["isnan"] = lambda x: make(np.isnan(x.data)); API["isfinite"] = lambda x: make(np.isfinite(x.data)); API["isinf"] = lambda x: make(np.isinf(x.data))


@api
def square(x): return x * x


@api
def log2(x): return log(x) / math.log(2)


@api
def log10(x): return log(x) / math.log(10)


@api
def hypot(x, y): return sqrt(x * x + y * y)


@api
def leaky_relu(x, negative_slope=0.01, inplace=False):
    a = x.data
    return make(np.where(a < 0, a * negative_slope, a), [(x, lambda g: g * np.where(a < 0, F32.type(negative_slope), F32.type(1)))], "LeakyRelu", (x,), alpha=float(negative_slope))


@api
def elu(x, alpha=1.0, inplace=False):
    a = x.data
    out = np.where(a < 0, alpha * np.expm1(np.minimum(a, 0)), a)
    return make(out, [(x, lambda g: g * np.where(a < 0, out + alpha, 1).astype(F32))], "Elu", (x,), alpha=float(alpha))


@api
def clamp(x, min=None, max=None):
    if isinstance(min, Tensor) or isinstance(max, Tensor):
        x = x if min is None else maximum(x, min)
        return x if max is None else minimum(x, max)
    a = x.data
    return make(np.clip(a, min, max), [(x, lambda g: g * ((a >= (-np.inf if min is None else min)) & (a <= (np.inf if max is None else max))))], "clip", (x,), low=min, high=max)


@api
def where(c, x=None, y=None):
    c_ = raw(c)
    if x is None:
        return tuple(make(k) for k in np.nonzero(c_))
    a, b = raw(x), raw(y)
    return make(np.where(c_, a, b), [(x, lambda g: fit(np.where(c_, g, 0), np.shape(a)).astype(F32)), (y, lambda g: fit(np.where(c_, 0, g), np.shape(b)).astype(F32))], "Where", (c, x, y))


@api
def masked_fill(x, mask, value): return where(mask, value, x)


@api
def lerp(x, y, weight): return x + (y - x) * weight


# ---- Over some of the dimensions
def dims(dim, n):
    if dim is None or (isinstance(dim, (tuple, list)) and not len(dim)):
        return tuple(range(n))
    return tuple(d % max(n, 1) for d in (dim if isinstance(dim, (tuple, list)) else (dim,)))


def spread(g, shape, axes, keep):
    if not keep:
        for d in sorted(axes):
            g = np.expand_dims(g, d)
    return np.broadcast_to(g, shape)


@api
def sum_(x, dim=None, keepdim=False, dtype=None):
    a, ax = x.data, dims(dim, x.data.ndim)
    return make(a.sum(axis=ax, keepdims=keepdim), [(x, lambda g: spread(g, a.shape, ax, keepdim))], "ReduceSum", (x,), axes=ax, keep=keepdim)


@api
def mean(x, dim=None, keepdim=False, dtype=None):
    a, ax = x.data, dims(dim, x.data.ndim)
    n = math.prod(a.shape[d] for d in ax)
    return make(a.mean(axis=ax, keepdims=keepdim, dtype=F32), [(x, lambda g: spread(g, a.shape, ax, keepdim) / F32.type(n))], "ReduceMean", (x,), axes=ax, keep=keepdim)


@api
def var(x, dim=None, unbiased=True, keepdim=False, correction=None):
    n, less = math.prod(x.shape[d] for d in dims(dim, x.ndim)), (1 if unbiased else 0) if correction is None else correction
    return sum_(square(x - mean(x, dim, True)), dim, keepdim) / (n - less)


@api
def std(x, dim=None, unbiased=True, keepdim=False, correction=None): return sqrt(var(x, dim, unbiased, keepdim, correction))


def extreme(name, kind, f):
    def run(x, dim=None, keepdim=False):
        a, ax = x.data, dims(dim, x.data.ndim)
        out = f(a, axis=ax, keepdims=True)

        def back(g):
            hit = a == out
            return spread(g, a.shape, ax, keepdim) * (hit / hit.sum(axis=ax, keepdims=True)).astype(F32)
        return make(out if keepdim else out.squeeze(ax), [(x, back)], kind, (x,), axes=ax, keep=keepdim)
    API[name] = run
    return run


amax, amin = extreme("amax", "ReduceMax", np.max), extreme("amin", "ReduceMin", np.min)


class Pair(tuple):
    values, indices = property(lambda s: s[0]), property(lambda s: s[1])


def best(name, whole, pair, arg):
    def run(x, dim=None, keepdim=False):
        if dim is None:
            return whole(x)
        if isinstance(dim, Tensor):
            return pair(x, dim)
        i = arg(x.data, axis=dim)
        k = np.expand_dims(i, dim)
        out = gather(x, dim, make(k))
        return Pair((out if keepdim else squeeze(out, dim), make(k if keepdim else i)))
    API[name] = run
    return run


@api
def argmax(x, dim=None, keepdim=False):
    if dim is None:
        return make(np.argmax(x.data))
    return make(np.argmax(x.data, axis=dim, keepdims=keepdim), (), "ArgMax", (x,), axis=dim, keep=keepdim)


@api
def argmin(x, dim=None, keepdim=False): return argmax(-x, dim, keepdim)


@api
def prod(x, dim=None, keepdim=False):
    a, ax = x.data, dims(dim, x.data.ndim)
    out = a.prod(axis=ax, keepdims=True)
    return make(out if keepdim else out.squeeze(ax), [(x, lambda g: spread(g, a.shape, ax, keepdim) * out / a)])


@api
def cumsum(x, dim):
    return make(np.cumsum(x.data, axis=dim, dtype=x.data.dtype), [(x, lambda g: np.flip(np.cumsum(np.flip(g, dim), axis=dim), dim))])


@api
def norm(x, p=2, dim=None, keepdim=False):
    if p in (1, float("inf")):
        return sum_(abs_(x), dim, keepdim) if p == 1 else amax(abs_(x), dim, keepdim)
    a, ax = x.data, dims(dim, x.data.ndim)
    out = np.sqrt((a * a).sum(axis=ax, keepdims=True))
    return make(out if keepdim else out.squeeze(ax), [(x, lambda g: spread(g, a.shape, ax, keepdim) * a / np.where(out == 0, 1, out).astype(F32))], "ReduceL2", (x,), axes=ax, keep=keepdim)


@api
def all_(x, dim=None, keepdim=False): return make(x.data.astype(bool).all(axis=dim, keepdims=keepdim))


@api
def any_(x, dim=None, keepdim=False): return make(x.data.astype(bool).any(axis=dim, keepdims=keepdim))


@api
def logsumexp(x, dim, keepdim=False):
    top = make(amax(x, dim, True).data)
    out = log(sum_(exp(x - top), dim, True)) + top
    return out if keepdim else squeeze(out, dim)


def soft(a, dim):
    e = np.exp(a - a.max(axis=dim, keepdims=True))
    return e / e.sum(axis=dim, keepdims=True)


@api
def softmax(x, dim=-1, dtype=None):
    out = soft(x.data, dim)
    return make(out, [(x, lambda g: out * (g - (g * out).sum(axis=dim, keepdims=True)))], "Softmax", (x,), axis=dim)


@api
def log_softmax(x, dim=-1, dtype=None):
    a = x.data - x.data.max(axis=dim, keepdims=True)
    e = np.exp(a)
    total = e.sum(axis=dim, keepdims=True)
    return make(a - np.log(total), [(x, lambda g: g - e / total * g.sum(axis=dim, keepdims=True))], "LogSoftmax", (x,), axis=dim)


@api
def topk(x, k, dim=-1, largest=True, sorted=True):
    a = np.asarray(-x.data if largest else x.data)
    i = np.argsort(a, axis=dim, kind="stable").take(range(k), axis=dim)
    return Pair((gather(x, dim, make(i)), make(i)))


@api
def sort(x, dim=-1, descending=False, stable=False):
    i = make(np.argsort(np.asarray(-x.data if descending else x.data), axis=dim, kind="stable"))
    return Pair((gather(x, dim, i), i))


@api
def argsort(x, dim=-1, descending=False, stable=False): return sort(x, dim, descending)[1]


@api
def gather(x, dim, index):
    a, i = x.data, raw(index)
    if on_card(a) or on_card(i):
        def back(g):
            y = card.unpicked(g, dim, i, a.shape)
            return y if y is not None else card.shown(back_here(np.asarray(g)))
        i_, shape = i, a.shape

        def back_here(g):
            out, i = np.zeros(shape, F32), np.asarray(i_)
            at = list(np.ogrid[tuple(slice(n) for n in i.shape)])
            at[dim] = i
            np.add.at(out, tuple(at), g)
            return out
        return make(card.picked(a, dim, i), [(x, back)])

    def back(g):
        out = np.zeros(a.shape, F32)
        at = list(np.ogrid[tuple(slice(n) for n in i.shape)])
        at[dim] = i
        np.add.at(out, tuple(at), g)
        return out
    where_ = list(np.ogrid[tuple(slice(n) for n in i.shape)])
    where_[dim] = i
    return make(a[tuple(where_)], [(x, back)])


# ---- Shapes
def sizes(s):
    return tuple(int(v) for v in (s[0] if len(s) == 1 and isinstance(s[0], (tuple, list)) else s))


@api
def reshape(x, *shape):
    a = x.data
    out = a.reshape(sizes(shape))
    return make(out, [(x, lambda g: g.reshape(a.shape))], "reshape", (x,), shape=out.shape)


@api
def flatten(x, start_dim=0, end_dim=-1):
    s, n = x.shape, max(x.ndim, 1)
    a, b = start_dim % n, end_dim % n
    return reshape(x, *s[:a], math.prod(s[a:b + 1]), *s[b + 1:])


@api
def unflatten(x, dim, sizes_):
    d, s = dim % x.ndim, x.shape
    want = list(sizes_)
    if -1 in want:
        want[want.index(-1)] = s[d] // -math.prod(want)
    return reshape(x, *s[:d], *want, *s[d + 1:])


@api
def permute(x, *order):
    order = tuple(d % x.ndim for d in sizes(order))
    return make(x.data.transpose(order), [(x, lambda g: g.transpose(np.argsort(order)))], "Transpose", (x,), perm=order)


@api
def transpose(x, a, b):
    order = list(range(x.ndim))
    order[a], order[b] = order[b], order[a]
    return permute(x, *order)


@api
def unsqueeze(x, dim):
    d = dim % (x.ndim + 1)
    return make(np.expand_dims(x.data, d), [(x, lambda g: g.squeeze(d))], "Unsqueeze", (x,), axes=(d,))


@api
def squeeze(x, dim=None):
    ax = tuple(d for d in dims(dim, x.ndim) if x.shape[d] == 1)
    a = x.data
    return make(a.squeeze(ax), [(x, lambda g: g.reshape(a.shape))], "Squeeze", (x,), axes=ax) if ax else x


@api
def expand(x, *shape):
    a, s = x.data, sizes(shape)
    s = tuple(a.shape[k - len(s) + a.ndim] if v == -1 else v for k, v in enumerate(s))
    return make(np.broadcast_to(a, s), [(x, lambda g: fit(g, a.shape))], "expand", (x,), shape=s)


@api
def repeat(x, *times):
    t = sizes(times)
    x = reshape(x, *(1,) * (len(t) - x.ndim), *x.shape)
    wide, tall = [v for n, s in zip(t, x.shape) for v in (n, s)], [v for s in x.shape for v in (1, s)]
    return reshape(expand(reshape(x, *tall), *wide), *(n * s for n, s in zip(t, x.shape)))


@api
def repeat_interleave(x, times, dim=None):
    if dim is None:
        x, dim = flatten(x), 0
    d = dim % x.ndim
    s = x.shape
    return reshape(expand(unsqueeze(x, d + 1), *s[:d + 1], times, *s[d + 1:]), *s[:d], s[d] * times, *s[d + 1:])


@api
def cat(all_, dim=0):
    all_ = [t for t in all_ if t.data.shape != (0,)]
    at = np.cumsum([0] + [t.shape[dim] for t in all_])

    def part(k):
        def back(g):
            i = [slice(None)] * g.ndim
            i[dim] = slice(at[k], at[k + 1])
            return g[tuple(i)]
        return back
    return make(np.concatenate([t.data for t in all_], axis=dim), [(t, part(k)) for k, t in enumerate(all_)], "Concat", tuple(all_), axis=dim)


API["concat"] = API["concatenate"] = cat


@api
def stack(all_, dim=0): return cat([unsqueeze(t, dim) for t in all_], dim if dim >= 0 else dim)


@api
def split(x, by, dim=0):
    n = x.shape[dim]
    by = list(by) if isinstance(by, (list, tuple)) else [min(by, n - k) for k in range(0, max(n, 1), by)]
    out, at, d = [], 0, dim % x.ndim
    for b in by:
        out.append(x[(slice(None),) * d + (slice(at, at + b),)])
        at += b
    return tuple(out)


@api
def chunk(x, n, dim=0): return split(x, max(1, -(-x.shape[dim] // n)), dim)


@api
def unbind(x, dim=0): return tuple(x[(slice(None),) * (dim % x.ndim) + (k,)] for k in range(x.shape[dim]))


@api
def flip(x, *dims_):
    dims_ = sizes(dims_)
    return make(np.flip(x.data, dims_), [(x, lambda g: np.flip(g, dims_))])


@api
def roll(x, shifts, dims=None): return make(np.roll(x.data, shifts, dims), [(x, lambda g: np.roll(g, -shifts if isinstance(shifts, int) else [-s for s in shifts], dims))])


@api
def tril(x, diagonal=0): return make(np.tril(x.data, diagonal), [(x, lambda g: np.tril(g, diagonal))])


@api
def triu(x, diagonal=0): return make(np.triu(x.data, diagonal), [(x, lambda g: np.triu(g, diagonal))])


@api
def index_select(x, dim, index): return x[(slice(None),) * (dim % x.ndim) + (index,)]


@api
def einsum(how, *all_):
    all_ = all_[0] if len(all_) == 1 and isinstance(all_[0], (list, tuple)) else all_
    how = how.replace(" ", "")
    into, _, out = how.partition("->")
    parts = into.split(",")
    if "." in how or not _:
        raise NotImplementedError("Write einsum with ->, and without dots")

    def back(k):
        def run(g):
            rest = [(p, t.data) for j, (p, t) in enumerate(zip(parts, all_)) if j != k]
            have = set(out).union(*[set(p) for p, _ in rest])
            mine, shape = parts[k], all_[k].shape
            got = np.einsum(",".join([out, *[p for p, _ in rest]]) + "->" + "".join(c for c in mine if c in have), g, *[d for _, d in rest], optimize=True)
            for j, c in enumerate(mine):
                if c not in have:
                    got = np.expand_dims(got, j)
            return np.broadcast_to(got, shape).astype(F32)
        return run
    return make(np.einsum(how, *[t.data for t in all_], optimize=True), [(t, back(k)) for k, t in enumerate(all_)])


@api
def cdist(x, y): return norm(unsqueeze(x, -2) - unsqueeze(y, -3), dim=-1)


def plain(i):
    return isinstance(i, (int, slice, type(None), type(Ellipsis), np.integer))


def indexed(x, i):
    i = tuple(raw(k) if isinstance(k, Tensor) else np.asarray(k) if isinstance(k, list) else k for k in (i if isinstance(i, tuple) else (i,)))
    a, simple = x.data, all(plain(k) for k in i)

    def back(g):
        if on_card(g) and simple:
            return card.placed(g, i, a.shape)
        there, g = on_card(g), np.asarray(g)
        out = np.zeros(a.shape, F32)
        if there:
            return card.shown(scattered(out, g))
        return scattered(out, g)

    def scattered(out, g):
        if simple or all(plain(k) or k.dtype == bool for k in i):
            out[i] = g
        else:
            np.add.at(out, i, g)
        return out
    return make(a[i], [(x, back)], "index", (x,), at=i)


class Tensor:
    __slots__ = ("data", "grad", "requires_grad", "_prev", "_leaf", "__weakref__")
    __array_priority__ = 1000

    def __init__(self, data=(), requires_grad=False):
        self.data, self.grad, self.requires_grad, self._prev, self._leaf = put(raw(data)), None, requires_grad, [], True

    shape = property(lambda s: Size(s.data.shape))
    ndim = property(lambda s: s.data.ndim)
    dtype = property(lambda s: s.data.dtype)
    device = property(lambda s: device("cuda" if on_card(s.data) else "cpu"))
    is_leaf = property(lambda s: s._leaf)
    T = property(lambda s: permute(s, *range(s.ndim)[::-1]))
    mT = property(lambda s: transpose(s, -1, -2))

    def size(self, dim=None): return self.shape if dim is None else self.shape[dim]
    def dim(self): return self.ndim
    def numel(self): return self.data.size
    nelement = numel
    def __iter__(self): return iter(unbind(self))
    def __hash__(self): return id(self)

    def seen(self):
        if trace is not None and trace.follows(self):
            raise RuntimeError("Inside the network, values may not leave the tensors (with .item(), .numpy(), if or for): the ONNX file could not repeat it")
        return np.asarray(self.data)

    def item(self):
        return self.seen().item()

    def tolist(self): return self.seen().tolist()
    def numpy(self, force=False): return self.seen()
    def __array__(self, dtype=None, copy=None): return self.seen() if dtype is None else self.seen().astype(dtype)
    def __float__(self): return float(self.item())
    def __int__(self): return int(self.item())
    def __index__(self): return int(self.item())
    def __bool__(self): return bool(self.item())
    def __format__(self, how): return format(self.item() if self.ndim == 0 else str(self), how)

    def __repr__(self):
        text = np.array2string(np.asarray(self.data), separator=", ", precision=4, suppress_small=True, threshold=200, prefix="tensor(")
        return f"tensor({text}{', requires_grad=True' if self.requires_grad else ''})"

    def detach(self): return without(lambda: make(self.data, (), "Identity", (self,)))
    def clone(self): return make(self.data.copy(), [(self, lambda g: g)], "Identity", (self,))
    def contiguous(self): return self
    def cpu(self): return self.moved("cpu")
    def cuda(self, *_): return self.moved("cuda")

    def moved(self, to):
        if card is None or on_card(self.data) == (str(to) != "cpu"):
            return self
        way = (lambda x: card.shown(np.array(x))) if str(to) != "cpu" else np.array
        return make(way(self.data), [(self, lambda g: np.asarray(g) if str(to) != "cpu" else card.shown(g))], "Identity", (self,))

    def type(self, dtype): return self.to(dtype)
    def float(self): return self.to(F32)
    double = half = float
    def long(self): return self.to(np.int64)
    int = long
    def bool(self): return self.to(np.bool_)

    def to(self, *how, dtype=None, device=None, **_):
        for h in how:
            device = h.device if isinstance(h, Tensor) else h if isinstance(h, str) or type(h).__name__ == "device" else device
            dtype = h.dtype if isinstance(h, Tensor) else h if isinstance(h, (np.dtype, type)) else dtype
        if device is not None:
            self = self.moved(device)
        if dtype is None or np.dtype(dtype) == self.dtype:
            return self
        dtype = F32 if np.dtype(dtype).kind == "f" else np.dtype(dtype)
        if dtype == self.dtype:
            return self
        return make(self.data.astype(dtype), [(self, lambda g: g)] if dtype == F32 else (), "cast", (self,), to=dtype)

    def requires_grad_(self, on=True):
        self.requires_grad = on
        return self

    def backward(self, gradient=None, retain_graph=False, **_):
        if not self.requires_grad:
            raise RuntimeError("element 0 of tensors does not require grad and does not have a grad_fn")
        if gradient is None and self.data.size != 1:
            raise RuntimeError("grad can be implicitly created only for scalar outputs")
        flow({id(self): np.ones(self.shape, F32) if gradient is None else raw(gradient)}, [self], retain_graph)

    # Changing the numbers themselves. Gradients do not flow through this
    def _set(self, data):
        if grads_on[0] and self.requires_grad:
            raise RuntimeError("a leaf Variable that requires grad is being used in an in-place operation." if self._leaf else "Changing a tensor in place would lose its gradient here. Write x = x + ... instead")
        self.data[...] = raw(data)
        return self

    def zero_(self): return self._set(0)
    def fill_(self, v): return self._set(v)
    def copy_(self, v, non_blocking=False): return self._set(v)
    def add_(self, v, alpha=1): return self._set(self.data + alpha * raw(v))
    def sub_(self, v, alpha=1): return self._set(self.data - alpha * raw(v))
    def mul_(self, v): return self._set(self.data * raw(v))
    def div_(self, v): return self._set(self.data / raw(v))
    def clamp_(self, min=None, max=None): return self._set(np.clip(self.data, min, max))
    def lerp_(self, end, weight): return self._set(self.data + weight * (raw(end) - self.data))
    def normal_(self, mean=0, std=1, generator=None): return self._set(mean + std * (generator or chance).dice.standard_normal(self.shape, F32))
    def uniform_(self, a=0, b=1, generator=None): return self._set(a + (b - a) * (generator or chance).dice.random(self.shape, F32))

    def __getitem__(self, i): return indexed(self, i)
    def __len__(self): return self.data.shape[0]

    def __setitem__(self, i, v):
        i = tuple(raw(k) for k in i) if isinstance(i, tuple) else raw(i)
        if not (grads_on[0] and (self.requires_grad or getattr(v, "requires_grad", False))) and trace is None:
            self.data[i] = raw(v)
            return
        if self._leaf and self.requires_grad:
            raise RuntimeError("a leaf Variable that requires grad is being used in an in-place operation.")
        was, data = Tensor.__new__(Tensor), self.data.copy()
        for k in ("data", "grad", "requires_grad", "_prev", "_leaf"):
            setattr(was, k, getattr(self, k))
        data[i] = raw(v)

        def rest(g):
            g = g.copy()
            g[i] = 0
            return g
        new = make(data, [(was, rest), (v, lambda g: fit(g[i], np.shape(raw(v))))])
        self.data, self._prev, self.requires_grad, self._leaf = new.data, new._prev, new.requires_grad, new._leaf
        if trace is not None:
            trace.lost(self)

    def new_tensor(self, data): return Tensor(data)
    def new_zeros(self, *s): return Tensor(np.zeros(sizes(s), self.dtype))
    def new_ones(self, *s): return Tensor(np.ones(sizes(s), self.dtype))
    def new_full(self, s, v): return Tensor(np.full(s, v, self.dtype))
    def expand_as(self, o): return expand(self, *o.shape)
    def view_as(self, o): return reshape(self, *o.shape)
    def t(self): return self.T


def flow(grads, order_from, keep=False, only=None):
    """Sends gradients back along the way that the numbers came."""
    order, done, todo = [], set(), [(t, False) for t in order_from]
    while todo:
        t, ready = todo.pop()
        if ready:
            order.append(t)
        elif id(t) not in done:
            done.add(id(t))
            todo.append((t, True))
            todo.extend((p, False) for p, _ in t._prev if id(p) not in done)
    found = {}
    for t in reversed(order):
        g = grads.pop(id(t), None)
        if g is None:
            continue
        if only is not None and id(t) in only:
            found[id(t)] = g
        if t._leaf:
            if only is None:
                t.grad = Tensor(g.astype(F32).copy() if on_card(g) else np.array(g, F32)) if t.grad is None else Tensor(t.grad.data + g)
            continue
        if not t._prev:
            raise RuntimeError("Trying to backward through the graph a second time. Use retain_graph=True the first time")
        for p, f in t._prev:
            h, had = f(g), grads.get(id(p))
            if h.dtype != F32:  # numpy likes to go on in double precision, which is slow
                h = h.astype(F32)
            grads[id(p)] = h if had is None else had + h
        if not keep:
            t._prev = []
    return found


API["max"], API["min"] = best("max", amax, maximum, np.argmax), best("min", amin, minimum, np.argmin)
API.update(mm=matmul, bmm=matmul, multiply=mul, subtract=sub, divide=div, true_divide=div, clip=clamp, negative=neg, absolute=abs_, arctan2=atan2, less=API["lt"], greater=API["gt"], movedim=lambda x, a, b: make(np.moveaxis(x.data, a, b), [(x, lambda g: np.moveaxis(g, b, a))]))
API["outer"] = lambda x, y: unsqueeze(x, 1) * unsqueeze(y, 0)
API["dot"] = lambda x, y: sum_(x * y)
for name in """add sub mul div pow matmul mm bmm neg exp log log2 log10 log1p expm1 sqrt square abs sign floor ceil round trunc tanh sigmoid relu sin cos tan atan atan2 asin acos atanh erf reciprocal
        clamp clip where masked_fill lerp sum mean var std amax amin max min argmax argmin prod cumsum norm all any logsumexp softmax log_softmax topk sort argsort gather reshape flatten unflatten permute
        transpose unsqueeze squeeze expand repeat repeat_interleave split chunk unbind flip roll tril triu index_select eq ne lt le gt ge logical_and logical_or logical_not logical_xor isnan isfinite isinf
        maximum minimum fmod remainder dot outer movedim hypot""".split():
    setattr(Tensor, name, API[name])
Tensor.view = API["reshape"]
Tensor.where = lambda x, c, y: where(c, x, y)
Tensor.clamp_min, Tensor.clamp_max = lambda x, v: clamp(x, min=v), lambda x, v: clamp(x, max=v)
Tensor.swapaxes = Tensor.transpose
for name, f in dict(add=add, sub=sub, mul=mul, truediv=div, pow=pow_, matmul=matmul, mod=remainder, floordiv=floor_divide).items():
    setattr(Tensor, f"__{name}__", f)
    setattr(Tensor, f"__r{name}__", (lambda f: lambda x, y: f(y if isinstance(y, Tensor) else Tensor(y) if f is matmul else y, x))(f))
for name, f in dict(iadd=Tensor.add_, isub=Tensor.sub_, imul=Tensor.mul_, itruediv=Tensor.div_).items():
    plain_, change = getattr(Tensor, f"__{name[1:]}__"), f
    setattr(Tensor, f"__{name}__", (lambda new, change: lambda x, y: new(x, y) if trace is not None or grads_on[0] and (x.requires_grad or getattr(y, "requires_grad", False)) or x.dtype.kind != "f" else change(x, y))(plain_, change))
for name, f in dict(eq="eq", ne="ne", lt="lt", le="le", gt="gt", ge="ge").items():
    setattr(Tensor, f"__{name}__", API[f])
Tensor.__neg__, Tensor.__abs__ = neg, abs_
Tensor.__invert__ = lambda x: without(logical_not, x)
Tensor.__and__ = Tensor.__rand__ = API["logical_and"]
Tensor.__or__ = Tensor.__ror__ = API["logical_or"]
Tensor.__xor__ = API["logical_xor"]
