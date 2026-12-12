#!/usr/bin/env bash
# Regenerates the protocol code from the Par types: par/src/dragon/Relay.par and
# src/engine/protocol.gen.ts. Run it after changing a protocol type in par/src/dragon/Game.par.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$here/.." && pwd)"
(cd "$repo/tools/protogen" && cargo build --release --quiet)
"$repo/tools/protogen/target/release/protogen" "$repo/par-app" \
  --relay "$repo/par/src/dragon/Relay.par" --ts "$here/src/engine/protocol.gen.ts"
