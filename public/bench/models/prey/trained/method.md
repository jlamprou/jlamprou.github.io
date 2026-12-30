# Trained

## Method

Proximal policy optimization (PPO) with parameter sharing: one network flies every bird, and each bird only sees what is around it. The network has 6,658 weights. The six neighbours are read by one shared layer and mixed with attention, so their order does not matter. One hidden layer of 64 follows. The only reward is for surviving: being caught costs 30, and there is no reward for flocking.

## Training

9 minutes on an Intel Arc B580, 44 million decisions, against hand-written falcons with varied habits.

## Code

The training code is in [`baselines/`](../../../baselines). It was written for an earlier version of the sky with the same rules, so it does not use `python/flock.py`. The command was:

```
python league.py --iters 100000 --minutes 9 --cost 30 --nudge 0 --learned 0 --out runs/A_attention
```
