#!/usr/bin/env bash
# Heavy jobs (final renders, source separation) run on another Mac over ssh (MINI_HOST: its ssh host).
# The project is mirrored there read-only; code is only edited here.
#
#   tools/mini.sh sync             mirror this checkout (code + gitignored assets) to ~/<checkout dir name> there (MINI_DIR to change)
#   tools/mini.sh run '<cmd>'      sync, then run <cmd> in the mirror (Homebrew + .venv on PATH, HF offline)
#   tools/mini.sh pull <path>...   copy outputs (e.g. out/yongmei/stills) back from the mirror
#
# The mirror keeps its own node_modules/, .venv/ and out/ (never synced, never deleted by sync).
set -euo pipefail
HOST=${MINI_HOST:?set MINI_HOST to the ssh host of the render machine}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# one mirror per checkout: sync deletes what this checkout does not have
DIR=${MINI_DIR:-$(basename "$ROOT")}

case "${1:-}" in
  sync)
    rsync -a --delete --exclude .git --exclude node_modules --exclude out --exclude .venv \
      --exclude __pycache__ "$ROOT/" "$HOST:$DIR/"
    ;;
  run)
    shift
    "$0" sync
    ssh "$HOST" "cd $DIR && export PATH=\$PWD/.venv/bin:/opt/homebrew/bin:\$PATH HF_HUB_OFFLINE=1 && $*"
    ;;
  pull)
    shift
    for p in "$@"; do
      mkdir -p "$ROOT/$(dirname "$p")"
      rsync -a "$HOST:$DIR/$p" "$ROOT/$(dirname "$p")/"
    done
    ;;
  *)
    sed -n 2,8p "$0"
    exit 1
    ;;
esac
