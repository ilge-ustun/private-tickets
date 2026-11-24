# Source this file: `source scripts/env.sh`. Puts the pinned Solana (Agave 4.4.1)
# and Anchor (1.2.2) binaries on PATH for this shell only. No shell-profile edits.
export PATH="$HOME/.local/share/solana/active_release/bin:$HOME/.local/bin:$PATH"
export CARGO_BUILD_JOBS=3
