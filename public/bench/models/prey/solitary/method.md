# Solitary

## Method

Proximal policy optimization (PPO) with parameter sharing: one network flies every bird, and each bird only sees what is around it. The network has 6,658 weights. The six neighbours are read by one shared layer and mixed with attention, so their order does not matter. One hidden layer of 64 follows. The birds and a falcon learn at the same time, and past versions of the falcon stay in the mix. The only reward is for surviving.

## Training

25 minutes on an Intel Arc B580, 36 million decisions, 96 games at once with 110 birds each. The falcon was a trained one from the start and kept learning.

## Code

The training code is in [`baselines/`](../../../baselines). It was written for an earlier version of the sky with the same rules, so it does not use `python/flock.py`. The command was:

```
python league.py --iters 100000 --minutes 25 --games 96 --birds 110 --cost 30 --nudge 0 --net attention --learned 0.8 --hawk runs/hawk/falcon.pt --seed 11 --out runs/U_new
```
