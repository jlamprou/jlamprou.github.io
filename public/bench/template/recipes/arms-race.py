def recipe(t, minute, rates):
    """A rival for the other side learns at the same time, and both get better against each other."""
    share = 0.5 / len(official(OTHER))
    return dict(
        against={**{name: share for name in official(OTHER)}, "rival": 0.35, "rival, earlier": 0.15},
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
