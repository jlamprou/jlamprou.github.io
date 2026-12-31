"""Numbers on the graphics card. They behave like numpy's, so everything else here works with both.

Nothing is calculated right away: what is asked for is noted down, joined into a few programs for the card, and only runs
when a value is needed or a step of learning is over. The programs are kept, because training does the same again and again."""
import json
import math

import numpy as np

import _lab

F32, I64, BOOL = np.dtype("f4"), np.dtype("i8"), np.dtype("?")
DTYPES, STORED, WGSL = {"f": F32, "i": I64, "b": BOOL}, {"f": "f4", "i": "i4", "b": "u4"}, {"f": "f32", "i": "i32", "b": "bool"}
VIEWS, HEAVY = {"perm", "expand", "reshape", "slice"}, {"fold", "arg", "matmul", "cat"}
SMALL = 1 << 16  # this many numbers are quicker where they are, if none of them is on the card yet
waiting, trash, plans, begun = {}, [], {}, [0]


class Node:
    __slots__ = ("op", "args", "shape", "kind", "more", "buf", "host", "held")

    def __init__(self, op, args, shape, kind, more=None, host=None):
        self.op, self.args, self.shape, self.kind, self.more, self.buf, self.host, self.held = op, args, shape, kind, more, None, host, 0

    def __del__(self):
        if self.buf is not None:
            trash.append(self.buf)


def leaf(x):
    x = np.asarray(x)
    kind = "f" if x.dtype.kind == "f" else "b" if x.dtype.kind == "b" else "i"
    if x.size == 1 and x.ndim == 0:
        return Node("const", (), (), kind, None, x.astype(DTYPES[kind]))
    return Node("leaf", (), x.shape, kind, None, x.astype(DTYPES[kind], copy=False))


def node_of(x):
    return x.node if isinstance(x, Gpu) else leaf(x)


def shape_of(args):
    s = ()
    for a in args:
        if a.shape != s and a.shape:
            if s:
                return np.broadcast_shapes(*(a.shape for a in args))
            s = a.shape
    return s


def new(op, args, shape, kind, more=None):
    return Gpu(Node(op, tuple(args), tuple(shape), kind, more))


# ---- What the card can do number by number: how it is written there, what goes in, and what comes out
def same(args):
    kinds = {a.kind for a in args}
    return "f" if "f" in kinds else "i" if "i" in kinds else "b"


number = lambda a: "i" if (k := same(a)) == "b" else k
always = lambda k: lambda a: k
MAPS = {
    "add": ("({0}+{1})", number, None), "subtract": ("({0}-{1})", number, None), "multiply": ("({0}*{1})", number, None), "true_divide": ("({0}/{1})", always("f"), None),
    "maximum": ("max({0},{1})", number, None), "minimum": ("min({0},{1})", number, None), "arctan2": ("atan2({0},{1})", always("f"), None),
    "fmod": ("({0}-trunc({0}/{1})*{1})", always("f"), None), "remainder": ("({0}-floor({0}/{1})*{1})", always("f"), None), "floor_divide": ("floor({0}/{1})", always("f"), None),
    "logaddexp": ("(max({0},{1})+log(1f+exp(-abs({0}-{1}))))", always("f"), None), "hypot": ("sqrt({0}*{0}+{1}*{1})", always("f"), None),
    "equal": ("({0}=={1})", number, "b"), "not_equal": ("({0}!={1})", number, "b"), "less": ("({0}<{1})", number, "b"), "less_equal": ("({0}<={1})", number, "b"), "greater": ("({0}>{1})", number, "b"), "greater_equal": ("({0}>={1})", number, "b"),
    "logical_and": ("({0}&&{1})", always("b"), None), "logical_or": ("({0}||{1})", always("b"), None), "logical_xor": ("({0}!={1})", always("b"), None), "logical_not": ("!{0}", always("b"), None),
    "negative": ("(-{0})", number, None), "absolute": ("abs({0})", number, None), "sign": ("sign({0})", number, None), "square": ("({0}*{0})", number, None),
    "power": ("(pow(abs({0}),{1})*select(1f,-1f,{0}<0f&&abs({1}%2f)==1f))", always("f"), None), "where": ("select({2},{1},{0})", None, None),
    "tanh": ("tanh(clamp({0},-30f,30f))", always("f"), None), "arctanh": ("atanh({0})", always("f"), None), "tan": ("tan({0})", always("f"), None),
    "log1p": ("select(log(1f+{0}),{0}-0.5f*{0}*{0},abs({0})<1e-3f)", always("f"), None), "expm1": ("select(exp({0})-1f,{0}+0.5f*{0}*{0},abs({0})<1e-3f)", always("f"), None),
    "isnan": ("((bitcast<u32>({0})&0x7fffffffu)>0x7f800000u)", always("f"), "b"), "isinf": ("((bitcast<u32>({0})&0x7fffffffu)==0x7f800000u)", always("f"), "b"), "isfinite": ("((bitcast<u32>({0})&0x7fffffffu)<0x7f800000u)", always("f"), "b"),
    "clip": ("clamp({0},{1},{2})", number, None), "cast_f": ("{0}", always("f"), None), "cast_i": ("{0}", always("i"), None), "cast_b": ("{0}", always("b"), None),
    **{n: (f"{w}({{0}})", always("f"), None) for n, w in dict(exp="exp", log="log", sqrt="sqrt", sin="sin", cos="cos", arctan="atan", arcsin="asin", arccos="acos", floor="floor", ceil="ceil", trunc="trunc", rint="round").items()},
}
MAPS["bitwise_and"], MAPS["bitwise_or"], MAPS["bitwise_xor"], MAPS["invert"], MAPS["mod"] = MAPS["logical_and"], MAPS["logical_or"], MAPS["logical_xor"], MAPS["logical_not"], MAPS["remainder"]


def mapped(name, *xs):
    args = [node_of(x) for x in xs]
    _, take, out = MAPS[name]
    kind = same(args[1:]) if name == "where" else take(args)
    if name in ("floor_divide", "remainder", "mod", "fmod") and same(args) != "f":
        return new("map", args, shape_of(args), "f", name).astype(I64)
    return new("map", args, shape_of(args), out or kind, name)


def power(a, b):
    if not isinstance(b, Gpu) and np.ndim(b) == 0:
        b = float(b)
        short = {1: lambda: a, 2: lambda: a * a, 3: lambda: a * a * a, 0.5: lambda: np.sqrt(a), -1: lambda: 1 / a, -2: lambda: 1 / (a * a), -0.5: lambda: 1 / np.sqrt(a)}.get(b)
        if short:
            return short()
    return mapped("power", a, b)


# ---- The array
class Gpu(np.lib.mixins.NDArrayOperatorsMixin):
    __slots__ = ("node",)

    def __init__(self, node):
        self.node = node
        node.held += 1
        if node.buf is None and node.host is None:
            waiting[id(node)] = node

    def __del__(self):
        n = self.node
        n.held -= 1
        if not n.held:
            waiting.pop(id(n), None)

    def become(self, other):
        """Other numbers in the same place: everybody who holds this array sees them."""
        other = other if isinstance(other, Gpu) else Gpu(leaf(other))
        if other.node.kind != self.node.kind:
            other = other.astype(self.dtype)
        if other.shape != self.shape:
            other = other.stretched(self.shape)
        old, self.node = self.node, other.node
        self.node.held += 1
        old.held -= 1
        if not old.held:
            waiting.pop(id(old), None)
        return self

    # A node never changes, so a copy can hold the same one: whoever is changed later gets another node
    def __copy__(self): return Gpu(self.node)
    def __deepcopy__(self, memo): return Gpu(self.node)
    def __reduce__(self): return np.array, (np.asarray(self),)

    shape = property(lambda s: s.node.shape)
    ndim = property(lambda s: len(s.node.shape))
    size = property(lambda s: math.prod(s.node.shape))
    dtype = property(lambda s: DTYPES[s.node.kind])
    T = property(lambda s: s.transpose())
    def __len__(self): return self.shape[0]
    def __repr__(self): return repr(np.asarray(self))

    def __array__(self, dtype=None, copy=None):
        x = fetch(self)[0]
        return x if dtype is None else x.astype(dtype)

    def item(self): return np.asarray(self).item()
    def tolist(self): return np.asarray(self).tolist()
    def __float__(self): return float(self.item())
    def __int__(self): return int(self.item())
    def __bool__(self): return bool(self.item())

    def __array_ufunc__(self, f, method, *xs, out=None, **k):
        name = f.__name__
        if method != "__call__" or k.keys() - {"dtype"}:
            y = getattr(f, method)(*[np.asarray(x) if isinstance(x, Gpu) else x for x in xs], **k)
        elif here(xs):
            y = shown(f(*[x.node.host if isinstance(x, Gpu) else x for x in xs]))
        elif name == "matmul":
            y = product(*xs)
        elif name == "power":
            y = power(*xs)
        elif name in MAPS:
            y = mapped(name, *xs)
        else:
            y = shown(f(*[np.asarray(x) if isinstance(x, Gpu) else x for x in xs], **k))
        return y if out is None else out[0].become(y)

    def __array_function__(self, f, types, xs, k):
        g = FUNCTIONS.get(f)
        if g and not (f in (np.where, np.concatenate, np.argmax, np.clip) and here(xs[0] if f is np.concatenate else xs)):
            return g(*xs, **k)
        plain = lambda v: np.asarray(v) if isinstance(v, Gpu) else type(v)(plain(w) for w in v) if isinstance(v, (list, tuple)) else v
        y = f(*plain(xs), **{a: plain(b) for a, b in k.items()})
        return shown(y) if isinstance(y, (np.ndarray, np.generic)) else y

    # Other ways to look at the same numbers
    def view(self, op, shape, more, plain):
        if self.node.host is not None and plain:
            return shown(plain(self.node.host))
        return new(op, (self.node,), shape, self.node.kind, more)

    def reshape(self, *shape):
        shape = tuple(int(n) for n in (shape[0] if len(shape) == 1 and isinstance(shape[0], (tuple, list)) else shape))
        if -1 in shape:
            rest = -math.prod(shape)
            shape = tuple(self.size // max(rest, 1) if n == -1 else n for n in shape)
        if math.prod(shape) != self.size:
            raise ValueError(f"shape '{list(shape)}' is invalid for input of size {self.size}")
        return self if shape == self.shape else self.view("reshape", shape, None, lambda x: x.reshape(shape))

    def transpose(self, *order):
        order = tuple(int(d) % self.ndim for d in (order[0] if len(order) == 1 and not isinstance(order[0], int) else order)) or tuple(range(self.ndim))[::-1]
        return self if order == tuple(range(self.ndim)) else self.view("perm", tuple(self.shape[d] for d in order), order, lambda x: x.transpose(order))

    def swapaxes(self, a, b):
        order = list(range(self.ndim))
        order[a], order[b] = order[b], order[a]
        return self.transpose(tuple(order))

    def stretched(self, shape):
        shape = tuple(shape)
        return self if shape == self.shape else self.view("expand", shape, None, lambda x: np.broadcast_to(x, shape))

    def squeeze(self, axis=None):
        axis = tuple(d for d, n in enumerate(self.shape) if n == 1) if axis is None else (axis,) if isinstance(axis, int) else axis
        axis = {d % self.ndim for d in axis}
        return self.reshape(tuple(n for d, n in enumerate(self.shape) if d not in axis))

    def ravel(self): return self.reshape(-1)
    def copy(self): return Gpu(self.node)

    def astype(self, dtype, copy=True):
        kind = {"f": "f", "b": "b"}.get(np.dtype(dtype).kind, "i")
        if kind == self.node.kind:
            return self
        return shown(self.node.host.astype(DTYPES[kind])) if self.node.host is not None else mapped(f"cast_{kind}", self)

    def __getitem__(self, i):
        i = i if isinstance(i, tuple) else (i,)
        if self.node.host is not None and not any(isinstance(k, Gpu) and k.node.host is None for k in i):
            return shown(self.node.host[tuple(np.asarray(k) if isinstance(k, Gpu) else k for k in i)])
        lists = [k for k in i if isinstance(k, (np.ndarray, Gpu)) and k.ndim]
        if len(lists) > 1 or any(k.dtype == BOOL for k in lists):
            return shown(np.asarray(self)[tuple(np.asarray(k) if isinstance(k, Gpu) else k for k in i)])
        starts, shape, at, into = cut(i, self.shape)
        x = self if starts is None else self.view("slice", shape, starts, None)
        for d, k in at:
            n = x.shape[d]
            k = np.where(k < 0, k + n, k) if isinstance(k, np.ndarray) else k
            x = new("take", (x.node, node_of(k)), (*x.shape[:d], *k.shape, *x.shape[d + 1:]), x.node.kind, d)
        return x.reshape(into(x.shape))

    def __setitem__(self, i, v):
        i = i if isinstance(i, tuple) else (i,)
        if i == (Ellipsis,):
            self.become(v)
        elif all(isinstance(k, (int, slice, type(Ellipsis), np.integer)) for k in i):
            self.become(put_in(self, i, v))
        else:
            x = np.array(self)
            x[tuple(np.asarray(k) if isinstance(k, Gpu) else k for k in i)] = np.asarray(v)
            self.become(x)

    def fold(self, how, axis, keepdims):
        n, axes = self.node, tuple(range(self.ndim)) if axis is None else tuple(sorted(d % self.ndim for d in ((axis,) if isinstance(axis, (int, np.integer)) else axis)))
        keep = tuple(1 if d in axes else m for d, m in enumerate(n.shape))
        if n.host is not None and self.size <= SMALL:
            return shown(getattr(np, how)(n.host, axis=axes, keepdims=keepdims, **({"dtype": F32} if how == "sum" and n.kind == "f" else {})))
        kind = "i" if n.kind == "b" else n.kind
        x = self if all(self.shape[d] == 1 for d in axes) else new("fold", (n,), keep, kind, (how, axes))
        return x if keepdims else x.reshape(tuple(m for d, m in enumerate(n.shape) if d not in axes))

    def sum(self, axis=None, keepdims=False, dtype=None): return self.fold("sum", axis, keepdims)
    def max(self, axis=None, keepdims=False): return self.fold("max", axis, keepdims)
    def min(self, axis=None, keepdims=False): return self.fold("min", axis, keepdims)
    def prod(self, axis=None, keepdims=False): return self.fold("prod", axis, keepdims)
    def any(self, axis=None, keepdims=False): return self.astype(BOOL).fold("max", axis, keepdims).astype(BOOL)
    def all(self, axis=None, keepdims=False): return self.astype(BOOL).fold("min", axis, keepdims).astype(BOOL)

    def mean(self, axis=None, keepdims=False, dtype=None):
        s = self.astype(F32).fold("sum", axis, keepdims)
        return s / F32.type(self.size / max(s.size, 1))


def shown(x):
    """Numbers that are not on the card yet. They go there when something there needs them."""
    x = np.asarray(x)
    return Gpu(Node("leaf", (), x.shape, "f" if x.dtype.kind == "f" else "b" if x.dtype.kind == "b" else "i", None, x if x.dtype in (F32, I64, BOOL) else x.astype(F32 if x.dtype.kind == "f" else I64)))


def here(xs):
    """Is all of it small, and none of it on the card? Then it is quicker to do it right away."""
    n = 0
    for x in xs:
        if isinstance(x, Gpu):
            if x.node.host is None or x.node.buf is not None:
                return False
            n += x.node.host.size
    return n <= SMALL


def cut(i, shape):
    """Splits an index into slices, lists, and what is done with the dimensions afterwards."""
    i, n = list(i), len(shape)
    used = sum(k is not None and k is not Ellipsis for k in i)
    at = next((j for j, k in enumerate(i) if k is Ellipsis), None)
    i = i + [slice(None)] * (n - used) if at is None else i[:at] + [slice(None)] * (n - used) + i[at + 1:]
    starts, out, lists, plan, d = [], [], [], [], 0
    for k in i:
        if k is None:
            plan.append(None)
            continue
        size = shape[d]
        if isinstance(k, slice):
            a, b, s = k.indices(size)
            starts.append((a, s)); out.append(max(0, -(-(b - a) // s) if s > 0 else -(-(a - b) // -s))); plan.append(1)
        elif isinstance(k, (np.ndarray, Gpu, list)) and np.ndim(k):
            k = np.asarray(k) if isinstance(k, list) else k
            starts.append((0, 1)); out.append(size); lists.append((d, k)); plan.append(k.ndim)
        else:
            k = int(k)
            if not -size <= k < size:
                raise IndexError(f"index {k} is out of bounds for dimension {d} with size {size}")
            starts.append((k % size, 1)); out.append(1); plan.append(0)
        d += 1

    def into(s):
        r, j = [], 0
        for p in plan:
            if p is None:
                r.append(1)
            elif p == 0:
                j += 1
            else:
                r += s[j:j + p]
                j += p
        return tuple(r)
    whole = all(a == 0 and s == 1 for a, s in starts) and tuple(out) == tuple(shape)
    return None if whole else tuple(starts), tuple(out), lists, into


def put_in(x, i, v):
    """x with v in some of its places."""
    starts, shape, _, into = cut(i, x.shape)
    v = v if isinstance(v, Gpu) else shown(np.asarray(v, x.dtype))
    v = v.astype(x.dtype).stretched(into(shape)).reshape(shape)
    return new("put", (x.node, v.node), x.shape, x.node.kind, (starts or ((0, 1),) * x.ndim, shape))


def placed(g, i, shape):
    """What flows back through x[i]: zeros, with g in some places."""
    g = g if isinstance(g, Gpu) else shown(g)
    return put_in(new("expand", (leaf(F32.type(0)),), shape, "f"), i if isinstance(i, tuple) else (i,), g)


def product(a, b):
    a, b = (x if isinstance(x, Gpu) else shown(x) for x in (a, b))
    if a.shape[-1] != b.shape[-2]:
        raise RuntimeError(f"mat1 and mat2 shapes cannot be multiplied ({a.shape[-2]}x{a.shape[-1]} and {b.shape[-2]}x{b.shape[-1]})")
    a, b = a.astype(F32), b.astype(F32)
    many = np.broadcast_shapes(a.shape[:-2], b.shape[:-2])
    a, b = a.stretched((*many, *a.shape[-2:])), b.stretched((*many, *b.shape[-2:]))
    return new("matmul", (a.node, b.node), (*many, a.shape[-2], b.shape[-1]), "f")


def picked(x, dim, index):
    """torch.gather"""
    x, index = (v if isinstance(v, Gpu) else shown(v) for v in (x, index))
    return new("pick", (x.node, index.node), index.shape, x.node.kind, dim % x.ndim)


def unpicked(g, dim, index, shape):
    """What flows back through torch.gather: every place gets the sum of what was taken from it."""
    g, index, dim = (g if isinstance(g, Gpu) else shown(g)), (index if isinstance(index, Gpu) else shown(index)), dim % len(shape)
    if index.shape[:dim] + index.shape[dim + 1:] != tuple(shape[:dim]) + tuple(shape[dim + 1:]):
        return None
    g, index = (v.transpose(*[d for d in range(v.ndim) if d != dim], dim) for v in (g, index))
    hit = index.reshape(*index.shape[:-1], 1, index.shape[-1]) == np.arange(shape[dim])[:, None]
    out = np.where(hit, g.reshape(*g.shape[:-1], 1, g.shape[-1]), F32.type(0)).sum(-1)
    order = list(range(len(shape) - 1))
    order.insert(dim, len(shape) - 1)
    return out.transpose(tuple(order))


def joined(xs, axis=0, **_):
    xs = [x if isinstance(x, Gpu) else shown(x) for x in xs]
    if len(xs) == 1:
        return xs[0]
    axis, kind = axis % xs[0].ndim, same([x.node for x in xs])
    shape = list(xs[0].shape)
    shape[axis] = sum(x.shape[axis] for x in xs)
    return new("cat", [x.astype(DTYPES[kind]).node for x in xs], shape, kind, axis)


def highest(x, axis=None, keepdims=False, **_):
    if axis is None:
        x, axis = x.reshape(-1), 0
    axis = axis % x.ndim
    y = new("arg", (x.node,), tuple(1 if d == axis else n for d, n in enumerate(x.shape)), "i", ("max", (axis,)))
    return y if keepdims else y.squeeze(axis)


def clipped(x, low=None, high=None, out=None, **_):
    y = mapped("maximum", x, F32.type(low)) if high is None else mapped("minimum", x, F32.type(high)) if low is None else mapped("clip", x, F32.type(low), F32.type(high))
    return y if out is None else out.become(y)


def summed(how, *xs, **_):
    """einsum, as one sum over a product."""
    into, out = how.split("->")
    names = "".join(dict.fromkeys(out + into.replace(",", "")))
    size = {c: n for part, x in zip(into.split(","), xs) for c, n in zip(part, x.shape)}
    y = None
    for part, x in zip(into.split(","), xs):
        x = x if isinstance(x, Gpu) else shown(x)
        x = x.transpose(tuple(part.index(c) for c in names if c in part)).reshape(tuple(size[c] if c in part else 1 for c in names))
        y = x if y is None else y * x
    y = y.stretched(tuple(size[c] for c in names))
    return y.sum(tuple(range(len(out), len(names)))) if len(names) > len(out) else y


FUNCTIONS = {np.where: lambda c, a, b: mapped("where", *[c.astype(BOOL) if isinstance(c, Gpu) else np.asarray(c, bool), a, b]), np.concatenate: joined, np.argmax: highest, np.clip: clipped, np.einsum: summed,
             np.expand_dims: lambda x, d: x.reshape((*x.shape[:d % (x.ndim + 1)], 1, *x.shape[d % (x.ndim + 1):])), np.broadcast_to: lambda x, s, **_: x.stretched(s if isinstance(s, tuple) else (s,)),
             np.zeros_like: lambda x, **_: new("expand", (leaf(DTYPES[x.node.kind].type(0)),), x.shape, x.node.kind), np.ones_like: lambda x, **_: new("expand", (leaf(DTYPES[x.node.kind].type(1)),), x.shape, x.node.kind),
             np.shape: lambda x: x.shape, np.ndim: lambda x: x.ndim, np.size: lambda x: x.size, np.round: lambda x, *_, **__: mapped("rint", x), np.transpose: lambda x, o=None: x.transpose(*(o or ())),
             np.swapaxes: lambda x, a, b: x.swapaxes(a, b), np.sum: lambda x, axis=None, keepdims=False, dtype=None, **_: x.sum(axis, keepdims), np.max: lambda x, axis=None, keepdims=False, **_: x.max(axis, keepdims),
             np.min: lambda x, axis=None, keepdims=False, **_: x.min(axis, keepdims), np.copy: lambda x, **_: x.copy(), np.squeeze: lambda x, axis=None: x.squeeze(axis), np.reshape: lambda x, *s, **_: x.reshape(*s)}
FUNCTIONS[np.amax], FUNCTIONS[np.amin] = FUNCTIONS[np.max], FUNCTIONS[np.min]
MAPS["conjugate"], MAPS["positive"], MAPS["fabs"], MAPS["divide"], MAPS["reciprocal"] = ("{0}", number, None), ("{0}", number, None), MAPS["absolute"], MAPS["true_divide"], ("(1f/{0})", always("f"), None)


# ---- Writing the programs
class At:
    """A place in an array: one number, or one for each dimension. Whatever is missing is worked out when it is needed."""
    def __init__(self, k, shape, one=None, each=None):
        self.k, self.shape, self._one, self._each = k, shape, one, each
        self.key = one if one is not None else each

    def one(self):
        if self._one is None:
            step, parts = 1, []
            for n, c in zip(self.shape[::-1], self._each[::-1]):
                if n != 1 and c != "0u":
                    parts.append(c if step == 1 else f"{c}*{step}u")
                step *= n
            self._one = self.k.var("+".join(parts)) if parts else "0u"
        return self._one

    def each(self):
        if self._each is None:
            out, left = [], math.prod(self.shape)
            for d, n in enumerate(self.shape):
                left //= max(n, 1)
                first = all(m == 1 for m in self.shape[:d])
                out.append("0u" if n == 1 else self.k.var((self._one if left == 1 else f"{self._one}/{left}u") if first else f"{self._one}%{n}u" if left == 1 else f"({self._one}/{left}u)%{n}u"))
            self._each = tuple(out)
        return self._each

    def to(self, shape):
        """The same place in something that was stretched to this shape."""
        if shape == self.shape:
            return self
        if math.prod(shape) == 1:
            return At(self.k, shape, "0u")
        each = self.each()[len(self.shape) - len(shape):]
        return At(self.k, shape, None, tuple("0u" if n == 1 else c for n, c in zip(shape, each)))


def cast(e, a, b):
    return e if a == b else f"select(0{'f' if b == 'f' else 'i'},1{'f' if b == 'f' else 'i'},{e})" if a == "b" else f"({e}!=0{'f' if a == 'f' else 'i'})" if b == "b" else f"{WGSL[b]}({e})"


class Kernel:
    def __init__(self, slots):
        self.slots, self.lines, self.reads, self.few, self.memo, self.n = slots, [], [], [], {}, 0

    def var(self, e):
        if e.isalnum():
            return e
        self.n += 1
        self.lines.append(f"let v{self.n}={e};")
        return f"v{self.n}"

    def load(self, slot, kind, at):
        # Named in the order of use, so that kernels that do the same look the same, and share one program
        names = [s for s, _ in self.reads]
        if slot not in names:
            self.reads.append((slot, {"f": "f32", "i": "i32", "b": "u32"}[kind]))
            names.append(slot)
        e = f"b{names.index(slot)}[{at}]"
        return f"({e}!=0u)" if kind == "b" else e

    def value(self, n, at, top=False):
        if not top and (slot := self.slots.get(id(n))) is not None:
            if n.op == "const":
                if slot not in self.few:
                    self.few.append(slot)
                return cast(f"P[{self.few.index(slot)}]", "f", n.kind)
            key = (id(n), at.key)
            if key not in self.memo:
                self.memo[key] = self.var(self.load(slot, n.kind, at.one()))
            return self.memo[key]
        key = (id(n), at.key)
        if key not in self.memo:
            self.memo[key] = self.var(getattr(self, n.op)(n, at))
        return self.memo[key]

    def map(self, n, at):
        text, take, _ = MAPS[n.more]
        kinds = ["b", n.kind, n.kind] if n.more == "where" else [take(n.args)] * len(n.args)
        return text.format(*(cast(self.value(a, at.to(a.shape)), a.kind, k) for a, k in zip(n.args, kinds)))

    def expand(self, n, at): return self.value(n.args[0], at.to(n.args[0].shape))  # the smaller one repeats itself
    def reshape(self, n, at): return self.value(n.args[0], At(self, n.args[0].shape, at.one()))

    def perm(self, n, at):
        each, back = at.each(), [0] * len(n.more)
        for k, d in enumerate(n.more):
            back[d] = each[k]
        return self.value(n.args[0], At(self, n.args[0].shape, None, tuple(back)))

    def slice(self, n, at): return self.value(n.args[0], At(self, n.args[0].shape, None, tuple(sliced(c, a, s) for c, (a, s) in zip(at.each(), n.more))))

    def take(self, n, at):
        (x, i), d, each = n.args, n.more, at.each()
        k = self.var(f"u32({self.value(i, At(self, i.shape, None, each[d:d + len(i.shape)]))})")
        return self.value(x, At(self, x.shape, None, (*each[:d], k, *each[d + len(i.shape):])))

    def pick(self, n, at):
        (x, i), d, each = n.args, n.more, at.each()
        k = self.var(f"u32({self.value(i, at)})")
        return self.value(x, At(self, x.shape, None, (*each[:d], k, *each[d + 1:])))

    def put(self, n, at):
        (x, v), (starts, shape), each = n.args, n.more, at.each()
        sure, into = [], []
        for c, (a, s), m, size in zip(each, starts, shape, n.shape):
            if (a, s, m) == (0, 1, size):
                into.append(c)
                continue
            if s < 0:
                raise NotImplementedError("a step backwards")
            sure += [f"{c}>={a}u"] * (a > 0) + [f"{c}<{a + s * m}u"] * (a + s * m < size) + [f"({c}-{a}u)%{s}u==0u"] * (s > 1)
            into.append(self.var(f"({c}-{a}u)/{s}u" if s > 1 else f"{c}-{a}u") if m > 1 else "0u")
        there = self.value(v, At(self, v.shape, None, tuple(into)))
        return f"select({self.value(x, at)},{there},{'&&'.join(sure)})" if sure else there

    def text(self, slot, kind, size, group, before=""):
        head = "@group(0)@binding(0) var<storage,read> P:array<f32>;\n" + "".join(f"@group(0)@binding({k + 2}) var<storage,read> b{k}:array<{t}>;\n" for k, (_, t) in enumerate(self.reads))
        return f"{head}@group(0)@binding(1) var<storage,read_write> o:array<{size}>;\n{before}@compute @workgroup_size({group}) fn main(@builtin(global_invocation_id) g:vec3u,@builtin(local_invocation_id) l:vec3u,@builtin(workgroup_id) w:vec3u){{\n" + "\n".join(self.lines) + "\n}"


def sliced(c, a, s):
    c = c if s == 1 else f"{c}*{s}u" if s > 0 else f"{c}*{-s}u"
    return c if a == 0 and s > 0 else f"{a}u" if c == "0u" else f"({a}u-{c})" if s < 0 else f"({c}+{a}u)"


STORE = {"f": "{0}", "i": "{0}", "b": "select(0u,1u,{0})"}
OUT = {"f": "f32", "i": "i32", "b": "u32"}


def groups(n):
    n = max(1, -(-n // 64))
    return [n, 1, 1] if n <= 65535 else [65535, -(-n // 65535), 1]


def each_one(n, slot, slots, source=None, place=None):
    """One number after the other. place: where it goes, if that is not simply the same place."""
    k, n_ = Kernel(slots), source or n
    size = math.prod(n_.shape)
    k.lines.append(f"let i=g.x+g.y*{65535 * 64}u;\nif(i>={size}u){{return;}}")
    at = At(k, n_.shape, "i")
    v = k.value(n_, at, top=source is None)
    k.lines.append(f"o[{place(k, at) if place else 'i'}]={STORE[n.kind].format(v)};")
    return dict(code=k.text(slot, n.kind, OUT[n.kind], 64), reads=[s for s, _ in k.reads], few=k.few, write=slot, groups=groups(size))


def folded(n, slot, slots):
    """Sums and the like. Long ones are shared by 256 that work side by side."""
    k, x, (how, axes) = Kernel(slots), n.args[0], n.more
    over, count, size = [x.shape[d] for d in axes], math.prod(x.shape[d] for d in axes), math.prod(n.shape)
    t, arg = WGSL["i" if x.kind == "b" else x.kind], n.op == "arg"
    low = ("-3.4028234e38f" if t == "f32" else "-2147483647i")
    first = {"sum": f"{t}(0)", "prod": f"{t}(1)", "max": low, "min": low[1:]}[how]
    join = {"sum": "{0}+{1}", "prod": "{0}*{1}", "max": "max({0},{1})", "min": "min({0},{1})"}[how]
    wide = count >= 512 and size <= 65535 and not arg
    k.lines.append("let i=w.x;" if wide else f"let i=g.x+g.y*{65535 * 64}u;\nif(i>={size}u){{return;}}")
    out = At(k, n.shape, "i").each()
    k.lines.append(f"var s={first};{'var best=0u;' if arg else ''}\nfor(var j={'l.x' if wide else '0u'};j<{count}u;j+={'256u' if wide else '1u'}){{")
    inner, each = At(k, tuple(over), "j").each(), list(out)
    for d, c in zip(axes, inner):
        each[d] = c
    v = cast(k.value(x, At(k, x.shape, None, tuple(each))), x.kind, "i" if x.kind == "b" else x.kind)
    k.lines.append(f"if({v}>s){{s={v};best=j;}}\n}}" if arg else f"s={join.format('s', v)};\n}}")
    if wide:
        k.lines.append(f"part[l.x]=s;\nworkgroupBarrier();\nif(l.x==0u){{var a={first};for(var j=0u;j<256u;j++){{a={join.format('a', 'part[j]')};}}\no[i]=a;}}")
    else:
        k.lines.append("o[i]=i32(best);" if arg else "o[i]=s;")
    return dict(code=k.text(slot, n.kind, OUT[n.kind], 256 if wide else 64, f"var<workgroup> part:array<{t},256>;\n" if wide else ""), reads=[s for s, _ in k.reads], few=k.few, write=slot, groups=[size, 1, 1] if wide else groups(size))


def strides(shape):
    out, step = [], 1
    for n in shape[::-1]:
        out.append(step)
        step *= n
    return out[::-1]


def steps(n, slots):
    """How far apart the numbers of a view are in memory: what it is made of, where it starts, and a step for each dimension."""
    if id(n) in slots and n.op != "const":
        return n, 0, strides(n.shape)
    if n.op not in VIEWS:
        return None
    got = steps(n.args[0], slots)
    if got is None:
        return None
    x, start, by = got
    if n.op == "perm":
        return x, start, [by[d] for d in n.more]
    if n.op == "expand":
        inner = n.args[0].shape
        return x, start, [0] * (len(n.shape) - len(inner)) + [0 if a == 1 and b != 1 else s for a, b, s in zip(inner, n.shape[len(n.shape) - len(inner):], by)]
    if n.op == "slice":
        return (x, start + sum(a * b for (a, _), b in zip(n.more, by)), [s * b for (_, s), b in zip(n.more, by)]) if all(s > 0 for _, s in n.more) else None
    return (x, start, strides(n.shape)) if start == 0 and n.args[0].shape == x.shape and by == strides(x.shape) else None


def multiplied(n, slot, slots):
    (a, b), (*many, rows, cols), inner = n.args, n.shape, n.args[0].shape[-1]
    (xa, a0, sa), (xb, b0, sb), batch = steps(a, slots), steps(b, slots), math.prod(many)
    ia, ib = slots[id(xa)], slots[id(xb)]
    four = lambda by, last: all(s % 4 == 0 for s in by[:-2]) and last % 4 == 0
    across = cols % 4 == 0 and sb[-1] == 1 and four(sb, sb[-2]) and b0 % 4 == 0  # four columns at a time
    along = not across and inner % 4 == 0 and sa[-1] == 1 and sb[-2] == 1 and four(sa, sa[-2]) and four(sb, sb[-1]) and a0 % 4 == 0 and b0 % 4 == 0  # four steps of the sum at a time
    c4 = 4 if across else 1
    wide = cols // c4
    # Many small ones, or very long ones: one number after the other. Otherwise in blocks of 8 by 8
    row = (batch > 1 and rows * wide < 256) or max(batch, rows // 8, wide // 8) >= 65535
    if row:
        lines = [f"let i=g.x+g.y*{65535 * 64}u;if(i>={batch * rows * wide}u){{return;}}\nlet z=i/{rows * wide}u;let r=(i/{wide}u)%{rows}u;let c=i%{wide}u;"]
    else:
        lines = [f"let z=g.z;let r=g.y;let c=g.x;if(r>={rows}u||c>={wide}u){{return;}}"]
    for d, s in enumerate(strides(many)):
        lines.append(f"let q{d}=(z/{s}u)%{many[d]}u;")
    base = lambda start, by, f: "+".join([f"{start // f}u"] + [f"q{d}*{by[d] // f}u" for d in range(len(many)) if by[d]])
    t = "vec4f" if across else "f32"
    if along:
        lines.append(f"var x={base(a0, sa, 4)}+r*{sa[-2] // 4}u;var y={base(b0, sb, 4)}+c*{sb[-1] // 4}u;var s=0f;\nfor(var k=0u;k<{inner // 4}u;k++){{s+=dot(A[x],B[y]);x++;y++;}}")
    else:
        f = 4 if across else 1
        lines.append(f"var x={base(a0, sa, 1)}+r*{sa[-2]}u;var y={base(b0, sb, f)}+c*{sb[-1]}u;var s={t}(0);\nfor(var k=0u;k<{inner}u;k++){{s+=A[x]*B[y];x+={sa[-1]}u;y+={sb[-2] // f}u;}}")
    lines.append(f"o[(z*{rows}u+r)*{wide}u+c]=s;")
    code = f"@group(0)@binding(0) var<storage,read> P:array<f32>;\n@group(0)@binding(1) var<storage,read_write> o:array<{t}>;\n@group(0)@binding(2) var<storage,read> A:array<{'vec4f' if along else 'f32'}>;\n@group(0)@binding(3) var<storage,read> B:array<{'vec4f' if along or across else 'f32'}>;\n" \
        f"@compute @workgroup_size({'64' if row else '8,8'}) fn main(@builtin(global_invocation_id) g:vec3u){{\n" + "\n".join(lines) + "\n}"
    return dict(code=code, reads=[ia, ib], few=[], write=slot, groups=groups(batch * rows * wide) if row else [-(-wide // 8), -(-rows // 8), batch])


def plan(order, held):
    """Decides which numbers get a place of their own in memory, and writes a program for each of them."""
    free = lambda n: n.op in ("leaf", "const") or n.buf is not None
    own, uses = {}, {}
    for n in order:
        if not free(n) and (n.op in HEAVY or id(n) in held):
            own[id(n)] = n
        if n.op == "matmul":  # it reads each number many times, so they have to be ready
            for a in n.args:
                while a.op in VIEWS and a.op != "reshape" and not free(a):
                    a = a.args[0]
                while a.op == "reshape" and not free(a) and a.args[0].op not in VIEWS:
                    a = a.args[0]
                if not free(a):
                    own[id(a)] = a
            ready = {id(m) for m in order if m.op != "const" and free(m)} | own.keys()
            own.update({id(a): a for a in n.args if steps(a, ready) is None})
        if n.op == "cat" and in_a_row(n):
            own.update({id(a): a for a in n.args if not free(a)})
    for n in order[::-1]:
        for a in () if free(n) else n.args:
            uses[id(a)] = uses.get(id(a), 0) + (uses.get(id(n), 1) if n.op in VIEWS and id(n) not in own else 1)
    for n in order:
        if not free(n) and n.op not in VIEWS and uses.get(id(n), 0) > 1:
            own[id(n)] = n
    needs, work, most = {}, {}, _lab.limit() - 2
    for n in order:
        if free(n):
            needs[id(n)], work[id(n)] = set() if n.op == "const" else {id(n)}, 0
            continue
        inside = [a for a in n.args if id(a) not in own]
        got = lambda: set().union(*({id(a)} if id(a) in own else needs[id(a)] for a in n.args))
        if n.op != "cat":
            for a in sorted(inside, key=lambda a: -len(needs[id(a)])):
                if len(got()) <= most and sum(work[id(b)] for b in n.args if id(b) not in own) <= 80:
                    break
                if not free(a):
                    own[id(a)] = a
        needs[id(n)], work[id(n)] = got(), 1 + sum(work[id(a)] for a in n.args if id(a) not in own)
    slots, leaves, consts, kernels, made = {}, [], [], [], []
    for k, n in enumerate(order):
        if n.op == "const":
            slots[id(n)] = len(consts)
            consts.append(k)
        elif free(n):
            slots[id(n)] = len(leaves)
            leaves.append(k)
    for k, n in enumerate(order):
        if id(n) in own:
            slots[id(n)] = len(leaves) + len(made)
            made.append(k)
    for k in made:
        n, slot = order[k], slots[id(order[k])]
        if n.op == "matmul":
            kernels.append(multiplied(n, slot, slots))
        elif n.op in ("fold", "arg"):
            kernels.append(folded(n, slot, slots))
        elif n.op == "cat":
            at, d, step = 0, n.more, strides(n.shape)
            for a in n.args:
                if in_a_row(n) and a.op != "const":  # nothing to calculate
                    kernels.append(dict(code="", reads=[slots[id(a)]], few=[], write=slot, groups=[4 * at * step[d], 4 * math.prod(a.shape), 0]))
                    at += a.shape[d]
                    continue
                put = lambda kk, here, at=at: "+".join([f"{at * step[d]}u"] + [f"{c}*{s}u" for c, s in zip(here.each(), step)])
                kernels.append(each_one(n, slot, slots, a, put))
                at += a.shape[d]
        else:
            kernels.append(each_one(n, slot, slots))
    last = {}
    for j, kernel in enumerate(kernels):
        for s in [*kernel["reads"], kernel["write"]]:
            last[s] = j
    keep = {slots[i] for i in held if i in own}
    for j, kernel in enumerate(kernels):
        kernel["free"] = [s for s in dict.fromkeys([*kernel["reads"], kernel["write"]]) if last[s] == j and s >= len(leaves) and s not in keep]
        kernel["groups"] = [int(v) for v in kernel["groups"]]
    sizes = [4 * max(1, math.prod(order[k].shape)) for k in made]
    kept = [k for k in made if id(order[k]) in held]
    # Each kernel has its single numbers in a row of 64
    rows, few = {}, []
    for kernel in kernels:
        f = tuple(kernel.pop("few"))
        if f not in rows:
            rows[f] = len(few)
            few += list(f) + [0] * (-len(f) % 64 or (64 if not f else 0))
        kernel["at"] = 4 * rows[f]
    number = _lab.plan(json.dumps(dict(leaves=len(leaves), sizes=sizes, kernels=kernels, keep=[slots[id(order[k])] for k in kept])))
    return number, leaves, consts, kept, np.array(few or [0])


def in_a_row(n): return math.prod(n.shape[:n.more]) == 1


where = lambda a: a.__array_interface__["data"][0]


def flush(*wanted):
    """Lets the card do what was noted down so far."""
    if not waiting and not wanted:
        return
    cheap = {}

    def is_cheap(n):  # only another way to look at numbers that are there, or will be
        if id(n) not in cheap:
            a = n.args[0] if n.op in VIEWS else None
            cheap[id(n)] = a is not None and (a.buf is not None or a.op == "leaf" or (a.op in VIEWS and is_cheap(a)) or (a.held > 0 and a.op not in VIEWS))
        return cheap[id(n)]
    want = {id(n) for n in wanted}
    roots = [n for n in waiting.values() if id(n) not in want and not is_cheap(n)] + list(wanted)
    order, place, key, todo = [], {}, [], [(n, False) for n in reversed(roots)]
    held = {id(n) for n in roots}
    while todo:
        n, ready = todo.pop()
        i = id(n)
        if i in place:
            continue
        if n.buf is not None or n.op == "leaf":
            place[i] = len(order); order.append(n); key.append((n.shape, n.kind))
        elif n.op == "const":
            place[i] = len(order); order.append(n); key.append(n.kind)
        elif ready:
            place[i] = len(order); order.append(n)
            key.append((n.op, n.more, n.shape, n.kind, i in held, *[place[id(a)] for a in n.args]))
        else:
            todo.append((n, True))
            todo.extend((a, False) for a in reversed(n.args) if id(a) not in place)
    key = tuple(key)
    got = plans.get(key)
    if got is None:
        if len(plans) > 2000:
            plans.clear()
        got = plans[key] = plan(order, held)
    number, leaves, consts, kept, few = got
    for k in leaves:
        n = order[k]
        if n.buf is None:
            x = np.ascontiguousarray(n.host, STORED[n.kind])
            n.buf = _lab.up(where(x), x.nbytes)
    if trash:
        gone = np.array(trash, "i4")
        trash.clear()
        _lab.free(where(gone), gone.size)
    a, b, c = np.array([order[k].buf for k in leaves] or [0], "i4"), np.array([order[k].host for k in consts] or [0], "f4")[few], np.empty(max(1, len(kept)), "i4")
    _lab.run(number, where(a), where(b), b.size, where(c))
    for k, buf in zip(kept, c.tolist()):
        n = order[k]
        n.buf, n.args, n.op, n.more = buf, (), "leaf", None
        waiting.pop(id(n), None)
    begun[0] += 1
    if begun[0] % 100 == 0:
        waited(_lab.idle())  # so that it does not fall behind too far


def waited(answer):
    from pyodide.ffi import JsException, run_sync
    try:
        return run_sync(answer)
    except JsException as e:
        why = f"The graphics card could not do this. Try smaller batches, or the CPU. It said: {e.message}"
    raise RuntimeError(why)


def fetch(*xs):
    """The numbers themselves. This waits for the card, so asking for several at once is quicker."""
    ns = [x.node for x in xs if isinstance(x, Gpu) and x.node.host is None]
    if ns:
        flush(*{id(n): n for n in ns if n.buf is None}.values())
        out = [np.empty(max(1, math.prod(n.shape)), STORED[n.kind]) for n in ns]
        ask = np.array([v for n, x in zip(ns, out) for v in (n.buf, where(x), x.nbytes)], "u4")
        waited(_lab.read(where(ask), len(ns)))
        for n, x in zip(ns, out):
            n.host = x[:math.prod(n.shape)].reshape(n.shape).astype(DTYPES[n.kind], copy=False)
    return [x.node.host if isinstance(x, Gpu) else np.asarray(x) for x in xs]


def step_done():
    """The end of a step of learning: a good moment to start the card."""
    if waiting:
        flush()
