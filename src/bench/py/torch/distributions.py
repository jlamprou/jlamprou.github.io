import math

import numpy as np

from ._tensor import API, F32, Size, Tensor, chance, raw, switch

HALF = 0.5 * math.log(2 * math.pi)


def _t(x): return x if isinstance(x, Tensor) else Tensor(np.asarray(x, F32))


class Distribution:
    has_rsample, event_shape = False, Size()

    def __init__(self, *_, **__): pass
    def sample(self, sample_shape=()):
        with switch(False):
            return self._draw(tuple(sample_shape))
    def rsample(self, sample_shape=()): return self._draw(tuple(sample_shape))
    def sample_n(self, n): return self.sample((n,))
    stddev = property(lambda s: s.variance.sqrt())


class Normal(Distribution):
    has_rsample = True

    def __init__(self, loc, scale, validate_args=None):
        self.loc, self.scale = _t(loc), _t(scale)
        self.batch_shape = Size(np.broadcast_shapes(self.loc.shape, self.scale.shape))

    mean = mode = property(lambda s: s.loc.expand(*s.batch_shape))
    variance = property(lambda s: s.scale.expand(*s.batch_shape) ** 2)
    def _draw(self, n): return self.loc + self.scale * Tensor(chance.dice.standard_normal((*n, *self.batch_shape), F32))
    def log_prob(self, x): return -((x - self.loc) / self.scale) ** 2 * 0.5 - self.scale.log() - HALF
    def entropy(self): return (0.5 + HALF + self.scale.log()).expand(*self.batch_shape)
    def cdf(self, x): return 0.5 * (1 + ((x - self.loc) / (self.scale * math.sqrt(2))).erf())


class Uniform(Distribution):
    has_rsample = True

    def __init__(self, low, high, validate_args=None):
        self.low, self.high = _t(low), _t(high)
        self.batch_shape = Size(np.broadcast_shapes(self.low.shape, self.high.shape))

    mean = property(lambda s: (s.low + s.high) / 2)
    def _draw(self, n): return self.low + (self.high - self.low) * Tensor(chance.dice.random((*n, *self.batch_shape), F32))
    def log_prob(self, x): return API["where"]((x >= self.low) & (x < self.high), -(self.high - self.low).log(), -math.inf)
    def entropy(self): return (self.high - self.low).log()


class Bernoulli(Distribution):
    def __init__(self, probs=None, logits=None, validate_args=None):
        self.logits = _t(logits) if logits is not None else API["log"](_t(probs)) - API["log1p"](-_t(probs))
        self.batch_shape = self.logits.shape

    probs = mean = property(lambda s: s.logits.sigmoid())
    variance = property(lambda s: s.probs * (1 - s.probs))
    def _draw(self, n): return Tensor((chance.dice.random((*n, *self.batch_shape), F32) < self.probs.data).astype(F32))
    def log_prob(self, x): return x * self.logits - API["softplus"](self.logits)
    def entropy(self): return API["softplus"](self.logits) - self.logits * self.probs


class Categorical(Distribution):
    def __init__(self, probs=None, logits=None, validate_args=None):
        self.logits = API["log_softmax"](_t(logits), -1) if logits is not None else (_t(probs) / _t(probs).sum(-1, keepdim=True)).clamp(min=1e-12).log()
        self.batch_shape = Size(self.logits.shape[:-1])

    probs = property(lambda s: s.logits.exp())
    def _draw(self, n): return Tensor(np.argmax(self.logits.data + chance.dice.gumbel(size=(*n, *self.logits.shape)), -1))
    def log_prob(self, x): return self.logits.expand(*np.broadcast_shapes(x.shape, self.batch_shape), self.logits.shape[-1]).gather(-1, x.long().unsqueeze(-1)).squeeze(-1)
    def entropy(self): return -(self.logits * self.probs).sum(-1)


class Independent(Distribution):
    def __init__(self, base_distribution, reinterpreted_batch_ndims, validate_args=None):
        self.base_dist, self.n = base_distribution, reinterpreted_batch_ndims
        s = base_distribution.batch_shape
        self.batch_shape, self.event_shape = Size(s[:len(s) - self.n]), Size(s[len(s) - self.n:])

    mean = property(lambda s: s.base_dist.mean)
    def _draw(self, n): return self.base_dist._draw(n)
    def log_prob(self, x): return self.base_dist.log_prob(x).sum(tuple(range(-self.n, 0)))
    def entropy(self): return self.base_dist.entropy().sum(tuple(range(-self.n, 0)))


def kl_divergence(p, q):
    if isinstance(p, Normal) and isinstance(q, Normal):
        return (q.scale / p.scale).log() + (p.scale ** 2 + (p.loc - q.loc) ** 2) / (2 * q.scale ** 2) - 0.5
    if isinstance(p, Categorical) and isinstance(q, Categorical):
        return (p.probs * (p.logits - q.logits)).sum(-1)
    if isinstance(p, Bernoulli) and isinstance(q, Bernoulli):
        return p.probs * (p.logits - q.logits) + API["softplus"](q.logits) - API["softplus"](p.logits)
    if isinstance(p, Independent) and isinstance(q, Independent):
        return kl_divergence(p.base_dist, q.base_dist).sum(tuple(range(-p.n, 0)))
    raise NotImplementedError(f"kl_divergence of {type(p).__name__} and {type(q).__name__} is not in the browser's small PyTorch")
