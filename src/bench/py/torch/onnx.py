"""Writes a network as an ONNX file: it runs once, and everything that happens to the numbers is written down."""
import struct

import numpy as np

from . import _tensor as T
from ._tensor import F32, Tensor

ROWS = 97  # a number of rows that hardly anybody uses for something else, so that it is recognised in the shapes
KINDS = {np.dtype("float32"): 1, np.dtype("int64"): 7, np.dtype("bool"): 9}
WIDE = {"Add", "Sub", "Mul", "Div", "Pow", "Max", "Min", "Mod", "Equal", "Less", "LessOrEqual", "Greater", "GreaterOrEqual"}


def varint(n):
    n &= (1 << 64) - 1
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return bytes(out)


def field(k, v):
    if isinstance(v, int):
        return varint(k << 3) + varint(v)
    v = v.encode() if isinstance(v, str) else v
    return varint(k << 3 | 2) + varint(len(v)) + v


def packed(name, a):
    a = np.asarray(a)
    a = a.astype(F32) if a.dtype.kind == "f" else a.astype(np.int64) if a.dtype.kind in "iu" else a
    return b"".join(field(1, int(n)) for n in a.shape) + field(2, KINDS[a.dtype]) + field(8, name) + field(9, np.ascontiguousarray(a).tobytes())


class Written:
    """What happened, in order."""
    def __init__(self, x):
        self.names, self.kept, self.nodes, self.fixed, self.input, self.broken = {id(x): "obs"}, [x], [], {}, x, {}

    def follows(self, t): return id(t) in self.names

    def lost(self, t):
        if self.names.pop(id(t), None):
            self.broken[id(t)] = "changing a tensor in place"

    def node(self, op, given, out=None, **attr):
        out = out or f"v{len(self.nodes)}"
        a = b""
        for k, v in attr.items():
            if v is not None:
                a += field(5, field(1, k) + (varint(2 << 3 | 5) + struct.pack("<f", v) + field(20, 1) if isinstance(v, float) else field(3, int(v)) + field(20, 2) if isinstance(v, (int, bool)) else b"".join(field(8, int(n)) for n in v) + field(20, 7)))
        self.nodes.append(b"".join(field(1, n) for n in given) + field(2, out) + field(4, op) + a)
        return out

    def const(self, a):
        a = np.asarray(a)
        a = a.astype(F32) if a.dtype.kind == "f" else a.astype(np.int64) if a.dtype.kind in "iu" else a
        key = (a.dtype.str, a.shape, a.tobytes())
        if key not in self.fixed:
            self.fixed[key] = f"c{len(self.fixed)}"
        return self.fixed[key]

    def size(self, s):
        """A shape. Where it has the number of rows, that is looked up when the network runs."""
        if not any(n and n % ROWS == 0 for n in s):
            return self.const(np.array(s, np.int64))
        rows = self.node("Gather", [self.node("Shape", ["obs"]), self.const(np.array([0]))], axis=0)
        return self.node("Concat", [(rows if n == ROWS else self.node("Mul", [rows, self.const(np.array([n // ROWS]))])) if n and n % ROWS == 0 else self.const(np.array([n])) for n in s], axis=0)

    def name(self, x, dtype=None):
        """What a value is called: something the network made, or a number that never changes."""
        if isinstance(x, Tensor) and id(x) in self.names:
            n = self.names[id(x)]
            return self.node("Cast", [n], to=KINDS[dtype]) if dtype is not None and x.dtype != dtype else n
        if isinstance(x, Tensor) and id(x) in self.broken:
            raise NotImplementedError(f"This network uses {self.broken[id(x)]}, which an ONNX file cannot do here. Write it in another way")
        a = np.asarray(T.raw(x))
        a = a if dtype is None else a.astype(dtype)
        tall = [d for d, n in enumerate(a.shape) if n and n % ROWS == 0]
        if not tall:
            return self.const(a)
        # Something with one part for each row, such as torch.zeros(len(x), 4)
        small = a[tuple(slice(0, 1) if d in tall else slice(None) for d in range(a.ndim))]
        if not (a == small).all():
            raise NotImplementedError("The network uses numbers that are different for each row, but do not come from what it sees")
        return self.node("Expand", [self.const(small), self.size(a.shape)])

    def add(self, kind, given, attr, out):
        self.kept.append(out)
        if not any(isinstance(x, Tensor) and (id(x) in self.names or id(x) in self.broken) for x in given) and kind is not None:
            return  # it only depends on numbers that never change
        if kind is None:
            self.broken[id(out)] = "an operation"
            return
        f = getattr(self, f"do_{kind}", None)
        self.names[id(out)] = f(given, attr, out) if f else self.plain(kind, given, attr, out)

    def plain(self, kind, given, attr, out):
        if kind in WIDE:
            types = [T.raw(x).dtype for x in given if isinstance(x, Tensor)]
            t = np.result_type(*types) if types else F32
            if kind == "Div" or any(isinstance(x, float) or getattr(x, "dtype", F32).kind == "f" for x in given):
                t = F32
            t = F32 if t.kind == "f" or (t.kind == "b" and kind not in ("Equal",)) else np.dtype("int64") if t.kind in "iu" else t
            return self.node(kind, [self.name(x, t) for x in given])
        if kind in ("And", "Or", "Not"):
            return self.node(kind, [self.name(x, np.dtype("bool")) for x in given])
        return self.node(kind, [self.name(x) for x in given], **attr)

    def do_ne(self, given, attr, out): return self.node("Not", [self.plain("Equal", given, attr, out)])
    def do_Where(self, given, attr, out): return self.node("Where", [self.name(given[0], np.dtype("bool")), *(self.name(x, out.dtype) for x in given[1:])])

    def do_linear(self, given, attr, out):
        x, w, b = given
        if x.ndim == 2:
            return self.node("Gemm", [self.name(v) for v in given if v is not None], transB=1)
        y = self.node("MatMul", [self.name(x), self.const(w.data.T)])
        return y if b is None else self.node("Add", [y, self.name(b)])

    def do_clip(self, given, attr, out): return self.node("Clip", [self.name(given[0]), *(["" if attr["low"] is None else self.const(F32.type(attr["low"]))]), *([] if attr["high"] is None else [self.const(F32.type(attr["high"]))])])
    def do_cast(self, given, attr, out): return self.node("Cast", [self.name(given[0])], to=KINDS.get(attr["to"], 7))
    def do_ReduceSum(self, given, attr, out): return self.node("ReduceSum", [self.name(given[0], F32), self.const(np.array(attr["axes"], np.int64))], keepdims=attr["keep"])

    def over(self, kind, given, attr): return self.node(kind, [self.name(given[0], F32)], axes=attr["axes"], keepdims=attr["keep"])
    def do_ReduceMean(self, g, a, o): return self.over("ReduceMean", g, a)
    def do_ReduceMax(self, g, a, o): return self.over("ReduceMax", g, a)
    def do_ReduceMin(self, g, a, o): return self.over("ReduceMin", g, a)
    def do_ReduceL2(self, g, a, o): return self.over("ReduceL2", g, a)
    def do_ArgMax(self, g, a, o): return self.node("ArgMax", [self.name(g[0])], axis=a["axis"], keepdims=a["keep"])
    def do_Unsqueeze(self, g, a, o): return self.node("Unsqueeze", [self.name(g[0]), self.const(np.array(a["axes"], np.int64))])
    def do_Squeeze(self, g, a, o): return self.node("Squeeze", [self.name(g[0]), self.const(np.array(a["axes"], np.int64))])

    def do_reshape(self, given, attr, out):
        tall = [n for n in attr["shape"] if n and n % ROWS == 0]
        to = self.const(np.array([-1 if n in tall else n for n in attr["shape"]], np.int64)) if len(tall) == 1 else self.size(attr["shape"])
        return self.node("Reshape", [self.name(given[0]), to])

    def do_expand(self, given, attr, out):
        has = (1,) * (len(attr["shape"]) - given[0].ndim) + tuple(given[0].shape)
        return self.node("Expand", [self.name(given[0]), self.size([1 if n == m else n for n, m in zip(attr["shape"], has)])])

    def do_index(self, given, attr, out):
        x, at = given[0], list(attr["at"])
        if any(isinstance(k, np.ndarray) and k.dtype == bool for k in at):
            raise NotImplementedError("Choosing with True and False gives a different number of values each time. Use torch.where in the network")
        if Ellipsis in [k for k in at if not isinstance(k, np.ndarray)]:
            j = next(j for j, k in enumerate(at) if k is Ellipsis)
            at[j:j + 1] = [slice(None)] * (x.ndim - sum(k is not None and k is not Ellipsis for k in at))
        if sum(isinstance(k, np.ndarray) and k.ndim > 0 for k in at) > 1:
            raise NotImplementedError("Only one list of places at a time can be written as ONNX")
        n, d, new = self.name(x), 0, []
        axis = 0  # in the result
        for k in at:
            if k is None:
                new.append(axis)
                axis += 1
                continue
            if isinstance(k, slice):
                size = x.shape[d]
                if k != slice(None):
                    if size % ROWS == 0 and size:
                        raise NotImplementedError("A network may not choose among its rows: each is another moment")
                    a, b, s = k.indices(size)
                    n = self.node("Slice", [n, *(self.const(np.array([v], np.int64)) for v in (a, b if b >= 0 else -(1 << 40), axis - len(new), s))])
                axis += 1
            else:
                k = np.asarray(k)
                n = self.node("Gather", [n, self.const(k)], axis=axis - len(new))
                axis += k.ndim
            d += 1
        return self.node("Unsqueeze", [n, self.const(np.array(new, np.int64))]) if new else n


def write(net, wide):
    """The ONNX file of a network that sees `wide` numbers in each row."""
    mine = [t for box in (net.parameters(), net.buffers()) for t in box] if hasattr(net, "buffers") else []
    datas = [t.data for t in mine]
    if T.card is not None:  # the file is written from the processor
        for t, d in zip(mine, T.card.fetch(*datas)):
            t.data = d
    try:
        return written(net, wide)
    finally:
        for t, d in zip(mine, datas):
            t.data = d


def written(net, wide):
    x = Tensor(np.random.default_rng(0).standard_normal((ROWS, wide), F32) * F32.type(0.5))
    was = getattr(net, "training", None)
    if was is not None:
        net.eval()
    T.trace = w = Written(x)
    try:
        with T.switch(False):
            y = net(x)
    finally:
        T.trace = None
        if was:
            net.train()
    if not isinstance(y, Tensor) or y.ndim != 2 or y.shape[0] != ROWS:
        raise ValueError(f"The network must answer with [rows, numbers]. For {ROWS} rows it gave {list(y.shape) if isinstance(y, Tensor) else type(y).__name__}")
    w.node("Identity", [w.name(y)], "action")
    side = lambda name, n: field(1, name) + field(2, field(1, field(1, 1) + field(2, field(1, field(2, "rows")) + field(1, field(1, n)))))
    fixed = [packed(name, np.frombuffer(data, kind).reshape(shape)) for (kind, shape, data), name in w.fixed.items()]
    graph = b"".join(field(1, n) for n in w.nodes) + field(2, "net") + b"".join(field(5, t) for t in fixed) + field(11, side("obs", wide)) + field(12, side("action", y.shape[1]))
    return field(1, 8) + field(2, "flock-lab") + field(7, graph) + field(8, field(1, "") + field(2, 17))


def export(model, args, f, **_):
    data = write(model, (args[0] if isinstance(args, (tuple, list)) else args).shape[-1])
    if hasattr(f, "write"):
        f.write(data)
    else:
        with open(f, "wb") as out:
            out.write(data)
