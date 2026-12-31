def recipe(t, minute, rates):
    """The leaderboard's opponents, each as often as the others."""
    return dict(
        against={name: 1 for name in official(OTHER)},
        reward=dict(catch=1, near=0.1),
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
