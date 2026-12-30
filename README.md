# jlamprou.github.io

The personal website of [Ioannis Lamprou](https://jlamprou.github.io/), AI researcher in Barcelona: publications, projects, and a flock of birds that learned to escape.

- **[Flock](https://jlamprou.github.io/play/)** is a small game. You are the falcon; every bird is steered by a small neural network trained with multi-agent reinforcement learning. The same birds fly behind every page.
- **[Flock Lab](https://jlamprou.github.io/play/lab/)** lets any two models meet, shows what goes on inside them, and keeps the leaderboard of the [Flock benchmark](https://github.com/jlamprou/flock-benchmark). You can try your own model there without uploading it.

## Run it

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # checks the types and builds into dist/
```

Every push to `main` is published by GitHub Actions. Once a day the same workflow refreshes the publications (OpenAlex) and the projects (GitHub).

## Where things are

| Place | What it is |
|---|---|
| `src/content`, `src/data` | the text of the pages, publications, projects and the game's records |
| `src/scripts/sky.ts` | the landscape, drawn with WebGL: its colours follow the time of day |
| `src/scripts/hunt.ts`, `hunt-sim.ts` | the game and its birds |
| `src/scripts/lab*.ts` | Flock Lab |
| `src/bench`, `public/bench` | copies from the benchmark; `sh scripts/bench-sync.sh` renews them |

## Credits

Built with [Astro](https://astro.build/), starting from the [Astro Sphere](https://github.com/markhorn-dev/astro-sphere) theme by Mark Horn. MIT, see `LICENSE`.
