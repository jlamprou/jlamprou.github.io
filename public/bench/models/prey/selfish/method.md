# Selfish

## Method

Proximal policy optimization (PPO) with parameter sharing: one network flies every bird, and each bird only sees what is around it. The network has 6,658 weights. The six neighbours are read by one shared layer and mixed with attention, so their order does not matter. One hidden layer of 64 follows. An arms race: half of the games are against the newest falcon, the others against its first version, past versions and hand-written ones. A bird only minds being caught itself.

## Training

17 minutes on an Intel Arc B580, starting from Solitary and Champion. 48 games at once with 360 birds each. The run was stopped early.

## Code

The training code is in [`baselines/`](../../../baselines). It was written for an earlier version of the sky with the same rules, so it does not use `python/flock.py`. The command was:

```
python arms.py --iters 100000 --games 48 --birds 360 --nudge 0 --cost 30 --minutes 40 --seed 41 --start runs/U_new --out runs/N_more
```
