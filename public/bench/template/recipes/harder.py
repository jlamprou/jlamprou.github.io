def recipe(t, minute, rates):
    """Easy ones first, then harder ones. A new one joins every tenth of the way, and nobody leaves."""
    ladder = {"prey": ["Straight", "Boids", "Runaway"], "predator": ["skilled", "expert", "Chaser", "Ambusher"]}[OTHER]
    ladder += [name for name in official(OTHER) if name not in ladder]
    return dict(
        against={name: 1 for name in ladder[:1 + int(t * 10)]},
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
