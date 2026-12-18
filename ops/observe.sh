#!/usr/bin/env bash
# Runner-only helper. Keep the GitHub job token outside the local model process.
set -euo pipefail
[[ "$1" == start || "$1" == resume ]]
[[ "$WATCH_MODE" == observe ]]
[[ "$GITHUB_REPOSITORY" == Rohan-Bhandari162/repo-nightwatch ]]
work="$(mktemp -d)"
modelpid=""
cleanup(){
 if [[ -n "$modelpid" ]]; then kill "$modelpid" 2>/dev/null || true; fi
}
trap cleanup EXIT
prepare_model(){
 curl --proto '=https' --proto-redir '=https' --retry 2 -fsSL --max-time 600 'https://github.com/ggml-org/llama.cpp/releases/download/b13418/llama-b13418-bin-ubuntu-x64.tar.gz' -o "$work/server.tgz" || return 1
 echo "acc02513631850b59f377104d043a054681a10d73a111e5933c52745c90a0f39  $work/server.tgz" | sha256sum -c - || return 1
 mkdir "$work/llama" || return 1
 tar -xzf "$work/server.tgz" --strip-components=1 -C "$work/llama" || return 1
 curl --proto '=https' --proto-redir '=https' --retry 2 -fsSL --max-time 600 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/bc640142c66e1fdd12af0bd68f40445458f3869b/Qwen3-4B-Q4_K_M.gguf' -o "$work/qwen.gguf" || return 1
 echo "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5  $work/qwen.gguf" | sha256sum -c - || return 1
 env -i PATH="$PATH" LD_LIBRARY_PATH="$work/llama" "$work/llama/llama-server" \
  --host 127.0.0.1 --port 9931 -m "$work/qwen.gguf" -a qwen3-4b -t 3 -tb 3 --poll 0 -ngl 0 -c 4096 -np 1 \
  --no-webui --reasoning off --jinja --temp 0.1 >"$work/inference.log" 2>&1 &
 modelpid=$!
 for _ in {1..90}; do
  kill -0 "$modelpid" 2>/dev/null || return 1
  if curl -qfs --max-time 3 http://127.0.0.1:9931/health >/dev/null; then return 0; fi
  sleep 2
 done
 return 1
}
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
