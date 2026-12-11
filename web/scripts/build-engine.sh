#!/usr/bin/env bash
# Builds what the web app needs from the Par game and the Rust host:
#   public/dragon.pvm       the compiled game (par compile)
#   src/engine/host/        the wasm host and its JS bindings (wasm-bindgen --target web)
# Needs the `par` CLI and `wasm-bindgen` on PATH (or PAR / WASM_BINDGEN set), both from the versions
# pinned in ../host/Cargo.toml.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(cd "$here/.." && pwd)"
PAR="${PAR:-par}"
WASM_BINDGEN="${WASM_BINDGEN:-wasm-bindgen}"

(cd "$repo/par" && "$PAR" compile --max_interactions 0)
cp "$repo/par/compiled.pvm" "$here/public/dragon.pvm"

(cd "$repo/host" && cargo build --release --target wasm32-unknown-unknown)
"$WASM_BINDGEN" --target web --out-dir "$here/src/engine/host" \
  "$repo/host/target/wasm32-unknown-unknown/release/dragon_host.wasm"
echo "engine built"
