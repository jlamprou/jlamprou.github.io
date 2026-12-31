import math

import numpy as np

from .._tensor import API, F32, Tensor, chance, make, raw

tanh, sigmoid, relu, softplus, elu, leaky_relu, softmax, log_softmax, linear = (API[n] for n in ("tanh", "sigmoid", "relu", "softplus", "elu", "leaky_relu", "softmax", "log_softmax", "linear"))
def silu(x, inplace=False): return x * sigmoid(x)
def relu6(x, inplace=False): return x.clamp(0, 6)
def hardtanh(x, min_val=-1.0, max_val=1.0, inplace=False): return x.clamp(min_val, max_val)
def hardswish(x, inplace=False): return x * (x + 3).clamp(0, 6) / 6
def softsign(x): return x / (1 + x.abs())
def mish(x, inplace=False): return x * tanh(softplus(x))
def logsigmoid(x): return -softplus(-x)
def gelu(x, approximate="none"): return x * 0.5 * (1 + (x / math.sqrt(2)).erf()) if approximate == "none" else x * 0.5 * (1 + tanh(math.sqrt(2 / math.pi) * (x + 0.044715 * x * x * x)))
def normalize(x, p=2.0, dim=1, eps=1e-12): return x / x.norm(p, dim, keepdim=True).clamp(min=eps)


def layer_norm(x, normalized_shape, weight=None, bias=None, eps=1e-5):
    axes = tuple(range(-len(normalized_shape), 0))
    x = x - x.mean(axes, keepdim=True)
    x = x / ((x * x).mean(axes, keepdim=True) + eps).sqrt()
    x = x if weight is None else x * weight
    return x if bias is None else x + bias


def dropout(x, p=0.5, training=True, inplace=False):
    return x * Tensor((chance.dice.random(x.shape, F32) >= p) / F32.type(1 - p)) if training and p else x


def one_hot(i, num_classes=-1):
    n = int(raw(i).max()) + 1 if num_classes < 0 else num_classes
    return make(np.eye(n, dtype=np.int64)[raw(i)])


def scaled_dot_product_attention(q, k, v, attn_mask=None, dropout_p=0.0, is_causal=False, scale=None):
    w = q @ k.transpose(-1, -2) * (scale or 1 / math.sqrt(q.shape[-1]))
    if is_causal:
        attn_mask = Tensor(np.tril(np.ones((q.shape[-2], k.shape[-2]), bool)))
    if attn_mask is not None:
        w = w.masked_fill(~attn_mask, -1e9) if attn_mask.dtype == np.bool_ else w + attn_mask
    return w.softmax(-1) @ v


def _end(x, reduction): return x.mean() if reduction == "mean" else x.sum() if reduction == "sum" else x
def mse_loss(x, y, reduction="mean"): return _end((x - y).square(), reduction)
def l1_loss(x, y, reduction="mean"): return _end((x - y).abs(), reduction)


def smooth_l1_loss(x, y, reduction="mean", beta=1.0):
    d = (x - y).abs()
    return _end(API["where"](d < beta, 0.5 * d * d / beta, d - 0.5 * beta), reduction)


def huber_loss(x, y, reduction="mean", delta=1.0): return smooth_l1_loss(x, y, reduction, delta) * delta


def nll_loss(x, y, reduction="mean"): return _end(-x.gather(-1, y.unsqueeze(-1)).squeeze(-1), reduction)


def cross_entropy(x, y, reduction="mean", label_smoothing=0.0):
    p = log_softmax(x, -1)
    if y.dtype.kind == "f":
        return _end(-(p * y).sum(-1), reduction)
    out = -p.gather(-1, y.unsqueeze(-1)).squeeze(-1)
    return _end(out * (1 - label_smoothing) - p.mean(-1) * label_smoothing if label_smoothing else out, reduction)


def binary_cross_entropy_with_logits(x, y, weight=None, reduction="mean", pos_weight=None):
    out = softplus(-x) * y * (1 if pos_weight is None else pos_weight) + softplus(x) * (1 - y)
    return _end(out if weight is None else out * weight, reduction)


def binary_cross_entropy(x, y, reduction="mean"): return _end(-(y * x.clamp(min=1e-12).log() + (1 - y) * (1 - x).clamp(min=1e-12).log()), reduction)
def kl_div(x, y, reduction="mean", log_target=False): return _end(y.exp() * (y - x) if log_target else y * (y.clamp(min=1e-12).log() - x), "mean" if reduction == "mean" else reduction) if reduction != "batchmean" else kl_div(x, y, "sum", log_target) / x.shape[0]
