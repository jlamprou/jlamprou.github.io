# Champion

## Method

Proximal policy optimization (PPO). The network has 47,591 weights: one small network reads each of the 24 birds, four attention heads choose which of them matter, and two layers decide. The reward is for catching birds. It first copied an older falcon for two minutes, then practised by itself.

## Training

30 minutes on an Intel Arc B580, 64 games at once with 400 birds each, against two finished flocks: Trained and Solitary.

## Code

The training code is in [`baselines/`](../../../baselines). It was written for an earlier version of the sky with the same rules, so it does not use `python/flock.py`. The command was:

```
python hawk.py --copy runs/hawk/falcon.pt --copying 2 --minutes 30 --games 64 --birds 400 --out runs/H_sky
```
