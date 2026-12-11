# protogen

Generates the code that only restates the game's protocol types, from the Par types themselves:

- **`par/src/dragon/Relay.par`**: one relay per sub-protocol of `Game.par` (`Pick`, `Menu`, `Reveal`,
  `Market`, `Cave`, …). A relay `[X<k1>, dual X<k2>] (k1) dual k2` passes a sub-protocol through
  unchanged while what comes after it changes. The session transformers use them to forward what they
  don't touch. Par has no deriving or higher-kinded types, so each relay is a walk over its type's
  structure, and writing them by hand would just restate the types.
- **`web/src/engine/protocol.gen.ts`**: the TypeScript mirror of the protocol the browser plays
  (`Main.NewGame`, `Main.Load`, `Main.Sandbox`, and every type reachable from them). One class per
  session type: a `choice` is one method per branch, an `either` is `await next()` returning a union
  tagged by `kind`, a data pair is `await receive()`, and a `box choice` record is `read()`. Plain data
  goes through the decoders and encoders in `web/src/engine/data.ts`; `REGISTRY` in `src/ts.rs` maps
  each Par data type to its TS type and decoder.

It loads the Par workspace with `par-core` (the same rev as `host/`), reads the lowered type
definitions, and writes both files.

```bash
cargo run --release -- ../../par --relay ../../par/src/dragon/Relay.par --ts ../../web/src/engine/protocol.gen.ts
```
`--check` writes nothing, and fails if either file is out of date: `web/scripts/build-engine.sh` runs
it before compiling. After changing a protocol type, run `npm run protogen` in `web/`.
