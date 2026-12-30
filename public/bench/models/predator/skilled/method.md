# Skilled

## Method

An earlier falcon of the game, trained with proximal policy optimization (PPO). A plain network with two hidden layers of 64 and 7,875 weights. It only looks at the 8 easiest birds, and its view is worked out from the benchmark's inside the file.

## Training

It learned by hunting trained flocks on an Intel Arc B580. The exact settings of this run were not kept, so it cannot be repeated exactly.

## Code

The training code is `league.py` in [`baselines/`](../../../baselines).
