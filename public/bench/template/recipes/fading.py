def recipe(t, minute, rates):
    """Help that fades. At first it also learns from being close, in the end only what counts is left."""
    return dict(
        against={name: 1 for name in official(OTHER)},
        reward=dict(catch=1, near=0.3 * max(0, 1 - 2 * t)),
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
