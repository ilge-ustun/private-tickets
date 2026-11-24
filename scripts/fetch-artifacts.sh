#!/usr/bin/env bash
# Fetch Semaphore V4 artifacts (version 4.13.0, tree depth 10) and verify their SHA-256.
# Usage: scripts/fetch-artifacts.sh [dest-dir ...]   (default: fixtures/artifacts web/public/artifacts)
set -euo pipefail
BASE="https://snark-artifacts.pse.dev/semaphore/4.13.0"
declare -A SHA=(
  [semaphore-10.wasm]=1e9e1e3ad9917164bc96c751e32fae724400b92063f5a2cfd22ca64674bf4f96
  [semaphore-10.zkey]=f644af6753be9d48454d8f9bb74bf2e9a416dd7d1a704c3cf1d50e535969a19a
  [semaphore-10.json]=ca34afcbb281cd180a4ee553023d3f020440d519f5d093ebde97e26c09c0842d
)
DESTS=("$@"); [ ${#DESTS[@]} -eq 0 ] && DESTS=(fixtures/artifacts web/public/artifacts)
for d in "${DESTS[@]}"; do
  mkdir -p "$d"
  for f in "${!SHA[@]}"; do
    if ! echo "${SHA[$f]}  $d/$f" | sha256sum -c --status - 2>/dev/null; then
      curl -sSfL -o "$d/$f" "$BASE/$f"
      echo "${SHA[$f]}  $d/$f" | sha256sum -c -
    fi
  done
done
