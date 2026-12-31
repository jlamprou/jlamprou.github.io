def recipe(t, minute, rates):
    """More games against whoever it does worst against. adapt() is in practice.py, and you can write your own."""
    everybody = {name: 1 for name in official(OTHER)}
    return dict(
        against=adapt(everybody, rates, ME),
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
