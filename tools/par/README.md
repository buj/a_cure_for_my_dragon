# The `par` CLI

The game is compiled with the `par` CLI from [par-lang](https://github.com/par-team/par-lang), at the
revision pinned in `../../host/Cargo.toml` (Par is pre-1.0: the compiler and the runtime in the host
must match), with one small patch:

- **`compile-memory.patch`**: at this revision, the compiler gives each compiled package (every
  definition, closure and branch) a copy of all packages compiled before it, and keeps it. Memory then
  grows with the square of the program's size: compiling the game took 8.7 GB, its tests 11.8 GB, and
  the game with the bot didn't fit in 15 GB. The copy is only needed while the package itself is
  compiled, so the patch drops it afterwards: the game then compiles in about 0.3 GB, with the same
  results (all tests pass the same way).

```bash
bash build.sh
```
```bash
export PAR="$PWD/par-lang/target/release/par"
```
This is worth reporting upstream; once fixed there, the patch can go when the pin moves past the fix.
