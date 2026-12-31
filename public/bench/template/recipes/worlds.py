def recipe(t, minute, rates):
    """Another world in every second round, so that it does not learn this one by heart."""
    vary = lambda usual: usual * random.uniform(0.7, 1.3)
    odd = dict(sight=vary(0.5), alarm=vary(1.0), agility=vary(7.0), predatorSpeed=vary(1.12), diveSpeed=vary(1.9), shelter=vary(0.35))
    return dict(
        against={name: 1 for name in official(OTHER)},
        world=random.choice(["Official", odd]) if t < 0.8 else "Official",  # in the end it counts there
        learning_rate=1e-3 * (1 - 0.8 * t),
    )
