#!/usr/bin/env bash
# Runner-only helper. Keep the GitHub job token outside the local model process.
set -euo pipefail
[[ "$1" == start || "$1" == resume ]]
[[ "$WATCH_MODE" == observe ]]
[[ "$GITHUB_REPOSITORY" == Rohan-Bhandari162/repo-nightwatch ]]
source ops/model.sh
if [[ "$1" == start ]]; then
 if prepare_model; then export WATCH_ADVISORY=1; else
  echo 'Local model unavailable. Record a read-only Omega workflow without model calls.'
  export WATCH_ADVISORY=0
 fi
else
 export WATCH_ADVISORY="$(node -p 'Number(require("./runs/checkpoints/state.json").cfg.advisory)')"
 if [[ "$WATCH_ADVISORY" == 1 ]]; then
  prepare_model || { echo "Cannot resume the same agent configuration"; exit 1; }
 fi
fi
node src/cli.ts "$1"
node ops/verify-shift.mjs "$1"
