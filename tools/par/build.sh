#!/usr/bin/env bash
# Builds the `par` CLI at the par-lang revision pinned in ../../host/Cargo.toml (the buj/compile-memory
# fork branch) into ./par-lang/target/release/par. Then: export PAR="$PWD/par-lang/target/release/par".
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
rev="$(grep -o 'rev = "[0-9a-f]*"' "$here/../../host/Cargo.toml" | head -1 | cut -d'"' -f2)"
if [ ! -d "$here/par-lang" ]; then
  git clone https://github.com/buj/par-lang "$here/par-lang"
fi
cd "$here/par-lang"
git fetch --quiet origin
git checkout --quiet --force "$rev"
cargo build --release --bin par
echo "built $here/par-lang/target/release/par (par-lang $rev)"
