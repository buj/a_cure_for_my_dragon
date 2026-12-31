# Phase 0 spike: findings

Par pinned at `buj/par-lang` (fork of `par-team/par-lang` `78f58f8` with a compile-memory fix) rev `9af961736d6090ae3ca9ebe6635d459aecd86125` (Dec 2026).
The `par` CLI used for `par compile` and the `host/` crate MUST come from this same rev.

## What was built
- `par/src/Spike.par`: a toy game session with the shapes the real game needs:
  `iterative@turn` game loop, a turn-level `choice`, `Pick`/`Walk` (choose an element of a runtime
  list by deciding on each element), `Reveal` (Golden-Die-style keep/reroll), and plain-data views.
- `host/`: a generic Rust host (no game knowledge).
  - `program.rs` decodes and links `compiled.pvm` and starts a definition.
  - `data_value.rs` converts plain Par data (`Data`) to and from JS values, generically and losslessly
    (unit → `null`, pair → `[a, b]`, either → `{tag, value}`, ints → `number`/`bigint`, strings, bytes).
    Only plain-data payloads use it; protocol steps are `ParHandle` operations. No JSON is involved.
  - `web.rs` exposes `ParProgram` / `ParHandle` to JS via wasm-bindgen.
  - `stubs.rs` provides wasm stubs for the OS/HTTP/SQL/WebSocket externals.
- `host/tests/spike.rs` drives the session natively. `host/spike-page/index.html` drives it in the browser.

## Results
| Question | Answer |
|---|---|
| `self@turn` as a type argument (`Pick<Pos, Reveal<Nat, self@turn>, self@turn>`) | Works, **but** every `self` must be guarded by a `choice`. A `Walk`'s `.end` branch wasn't, so the turn itself is now a `choice` (`.act`, `.quit*`). That is also where `.undo` will go. |
| Building the `Walk` inline from a list, with `loop@turn` inside `.take` | Works. Labelled `begin@turn`/`loop@turn` mixes fine with the list's `.begin`/`.loop`. |
| Driving a session from a host via `readback::Handle` | Works: `case`, `signal`, `receive_data`, `continue_`. |
| `receive_data` on tuples and lists | Works; the mapping is faithful (`List` = nested `{tag:"item", value:[x, rest]}`, which the TS mirror flattens). |
| JS → Par plain data (`send` + `provideData`) | Works: `Spike.Swap` on `(7, 2^53+1)!` returns `[2^53+1 as bigint, [7, null]]`. |
| Same results native vs browser | Yes. The deterministic PRNG gave rolls `[3,2,5]` in both. |
| Wasm linking | Needed `stubs.rs`. `par compile` emits every builtin, and the linker resolves all externals eagerly, including the ones par-builtin leaves out of wasm. |
| Linear misuse from JS (reusing a consumed handle, overlapping async ops) | Caught by `ParHandle`, which throws a clear JS error. |
| Unknown choice label (`signal("bogus")`) | **The Par reducer panics** (runtime.rs), which would kill the wasm instance. The TS side must never send a label the type doesn't have, so a **generated** typed mirror is a requirement. |
| Size | `compiled.pvm` is 1.35 MB (mostly the core library); host wasm is 2.6 MB after wasm-bindgen (it pulls in par-core through par-builtin). Both are candidates for wasm-opt, gzip, or a slimmer builtin set later. |
| Speed | About 41 ms in headless Chromium for fetch + decode + link + 3 turns. |

## Reproduce
```bash
cargo install --git https://github.com/buj/par-lang --rev 9af961736d6090ae3ca9ebe6635d459aecd86125 par-lang --no-default-features
```
```bash
cd par && par check && par compile
```
```bash
cd host && cargo test --test spike
```
```bash
cd host && cargo build --target wasm32-unknown-unknown --release && wasm-bindgen --target web --out-dir pkg target/wasm32-unknown-unknown/release/dragon_host.wasm
```
Then serve the repo root over HTTP and open `/host/spike-page/index.html`.
