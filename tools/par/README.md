# The `par` CLI

The game is compiled with the `par` CLI from [buj/par-lang](https://github.com/buj/par-lang), branch
`buj/compile-memory`, at the revision pinned in `../../host/Cargo.toml` (Par is pre-1.0: the compiler and
the runtime in the host must match). The branch is upstream
[par-team/par-lang](https://github.com/par-team/par-lang) at `78f58f8` plus one commit: upstream's compiler
gives each compiled package (every definition, closure and branch) a copy of all packages compiled before
it, and keeps it, so memory grows with the square of the program's size (the game took 8.7 GB to compile,
its tests 11.8 GB). The fork drops the copy once the package is compiled: the game then compiles in about
0.3 GB, with the same results. Once this is fixed upstream, the pin can go back to par-team/par-lang.

To move the pin, change the `rev` in `host/Cargo.toml` and `tools/protogen/Cargo.toml` (and refresh both
`Cargo.lock` files).

```bash
bash build.sh
```
```bash
export PAR="$PWD/par-lang/target/release/par"
```
