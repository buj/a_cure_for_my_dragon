#!/usr/bin/env bash
# Builds the `par` CLI at the revision pinned in ../../host/Cargo.toml, with compile-memory.patch
# applied, into ./par-lang/target/release/par. Then: export PAR="$PWD/par-lang/target/release/par".
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
rev="$(grep -o 'rev = "[0-9a-f]*"' "$here/../../host/Cargo.toml" | head -1 | cut -d'"' -f2)"
if [ ! -d "$here/par-lang" ]; then
  git clone https://github.com/par-team/par-lang "$here/par-lang"
fi
cd "$here/par-lang"
git fetch --quiet origin
git checkout --quiet --force "$rev"
git apply "$here/compile-memory.patch"
cargo build --release --bin par
echo "built $here/par-lang/target/release/par (par-lang $rev, patched)"
