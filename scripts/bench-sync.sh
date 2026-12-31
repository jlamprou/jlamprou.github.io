#!/bin/sh
# Copies the benchmark (its own repo, next to this one) into the site: the engine, the scores, our models and the training template.
# Run it from the root of the site: sh scripts/bench-sync.sh
B="${1:-../flock-benchmark}"
rm -rf public/bench/models && mkdir -p src/bench public/bench/models && cp "$B"/engine/*.ts src/bench/ && cp "$B"/python/physics.py "$B"/python/practice.py src/bench/py/lab/ && cp "$B/results/leaderboard.json" public/bench/ && cp -r "$B"/models/. public/bench/models/ && rm -rf public/bench/template && cp -r "$B/template" public/bench/ && find public/bench/template -name __pycache__ -prune -exec rm -rf {} +
node scripts/moments.mjs
