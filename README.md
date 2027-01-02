# jlamprou.github.io

The personal website of [Ioannis Lamprou](https://jlamprou.github.io/), AI researcher in Barcelona: publications, projects, and a flock of birds that learned to escape.

- **[Flock](https://jlamprou.github.io/play/)** is a small game. You are the falcon; every bird is steered by a small neural network trained with multi-agent reinforcement learning. The same birds fly behind every page.
- **[Flock Lab](https://jlamprou.github.io/play/lab/)** lets any two models meet, shows what goes on inside them, and keeps the leaderboard of the [Flock benchmark](https://github.com/jlamprou/flock-benchmark). You can train birds or a falcon there, with buttons or with your own code, and nothing leaves your browser.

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
| `public/js/theme.js` | where the sun and the moon stand right now, and the colours of the sky and the page that follow from it |
| `src/scripts/sky.ts`, `sky-paint.ts` | the landscape, drawn with WebGL |
| `src/scripts/hours.ts` | the strip that moves the time of day and the moon |
| `src/scripts/hunt.ts`, `hunt-sim.ts` | the game and its birds |
| `src/scripts/lab*.ts` | Flock Lab: matches (`lab.ts`), the leaderboard (`lab-board.ts`), training (`lab-train.ts`), the code editor (`lab-code.ts`), flying the falcon yourself (`lab-fly.ts`), the match in the sky (`lab-sky.ts`, `lab-paper.ts`, `lab-feathers.ts`), clips (`lab-clip.ts`, `mp4.ts`) |
| `src/scripts/lab-program.ts`, `py-worker.ts` | training in the browser: the buttons write a `train.py`, and Python runs it, on several cores or on the graphics card |
| `src/bench/py`, `simd.ts`, `gpu.ts` | what that Python needs: a small version of PyTorch, and the sky |
| `src/bench/engine.ts`, `onnx.ts`, `play.ts`, `public/bench` | copies from the benchmark; `sh scripts/bench-sync.sh` renews them |

## Credits

Built with [Astro](https://astro.build/), starting from the [Astro Sphere](https://github.com/markhorn-dev/astro-sphere) theme by Mark Horn. MIT, see `LICENSE`.
