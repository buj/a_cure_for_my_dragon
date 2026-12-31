#!/usr/bin/env bash
# Builds what the web app needs from the Par game and the Rust host:
#   src/engine/dragon.pvm   the compiled game and bot (par compile in ../par-app); the app imports
#                           it, so the build gives it a content-hashed name like the other assets
#   src/engine/host/        the wasm host and its JS bindings (wasm-bindgen --target web)
#   src/engine/planner/     the planner the bot decides with (../planner), and its bindings
# and checks that the generated protocol code (par/src/dragon/Relay.par, src/engine/protocol.gen.ts)
# is up to date with the Par types (tools/protogen --check).
# Needs the `par` CLI and `wasm-bindgen` on PATH (or PAR / WASM_BINDGEN set), both from the versions
# pinned in ../host/Cargo.toml.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$here/.." && pwd)"
PAR="${PAR:-par}"
WASM_BINDGEN="${WASM_BINDGEN:-wasm-bindgen}"

(cd "$repo/tools/protogen" && cargo build --release --quiet)
"$repo/tools/protogen/target/release/protogen" "$repo/par-app" \
  --relay "$repo/par/src/dragon/Relay.par" --ts "$here/src/engine/protocol.gen.ts" --check

(cd "$repo/par-app" && "$PAR" compile --max_interactions 0)
cp "$repo/par-app/compiled.pvm" "$here/src/engine/dragon.pvm"

(cd "$repo/host" && cargo build --release --target wasm32-unknown-unknown)
"$WASM_BINDGEN" --target web --out-dir "$here/src/engine/host" \
  "$repo/host/target/wasm32-unknown-unknown/release/dragon_host.wasm"

(cd "$repo/planner" && cargo build --release --lib --target wasm32-unknown-unknown)
"$WASM_BINDGEN" --target web --out-dir "$here/src/engine/planner" \
  "$repo/planner/target/wasm32-unknown-unknown/release/dragon_planner.wasm"
echo "engine built"
