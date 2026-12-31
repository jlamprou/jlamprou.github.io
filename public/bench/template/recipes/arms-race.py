def recipe(t, minute, rates):
    """A rival for the other side learns at the same time, and both get better against each other."""
    mix = lambda side: {**{name: 0.5 / len(official(side)) for name in official(side)}, "rival": 0.35, "rival, earlier": 0.15}
    return dict(
        against=mix(OTHER),
        rival=dict(against=mix(ME)),
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
