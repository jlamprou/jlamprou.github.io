#!/bin/sh
# Copies the benchmark (its own repo, next to this one) into the site: the engine, the scores and our models.
# Run it from the root of the site: sh scripts/bench-sync.sh
B="${1:-../flock-benchmark}"
rm -rf public/bench/models && mkdir -p src/bench public/bench/models && cp "$B"/engine/*.ts src/bench/ && cp "$B/results/leaderboard.json" public/bench/ && cp -r "$B"/models/. public/bench/models/
node scripts/moments.mjs
