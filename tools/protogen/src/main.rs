//! Generates the session-protocol boilerplate from the Par game's own type definitions:
//!
//! - `--relay <file>`: Par relays (`par/src/dragon/Relay.par`), one per protocol type of the `Game`
//!   module. A relay forwards its protocol, step by step, from an inner game to an outer player while
//!   what comes after it (its continuation parameters) changes. Session transformers use them.
//! - `--ts <file>`: the TypeScript mirror of those protocol types (`web/src/engine/protocol.gen.ts`).
//!
//! Both are fully determined by the types, which is why they are generated rather than written.
//!
//! Usage: protogen <par package dir> [--relay <out.par>] [--ts <out.ts>] [--check]
//! With `--check`, nothing is written; it fails if a generated file is out of date.

mod relay;
mod ts;
mod types;

use par_builtin::inject_builtin_packages;
use par_core::workspace::{PackageGraph, assemble_workspace};
use std::path::PathBuf;

fn main() {
    let mut args = std::env::args().skip(1);
    let package = args.next().expect("usage: protogen <par package dir> [--relay <file>] [--ts <file>] [--check]");
    let (mut relay_out, mut ts_out, mut check) = (None::<PathBuf>, None::<PathBuf>, false);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--relay" => relay_out = Some(args.next().expect("--relay <file>").into()),
            "--ts" => ts_out = Some(args.next().expect("--ts <file>").into()),
            "--check" => check = true,
            other => panic!("unknown argument {other}"),
        }
    }

    let graph = PackageGraph::discover_from_path(&package).expect("cannot find the Par package");
    let mut packages = graph.into_workspace_packages(None).expect("cannot load the Par package");
    inject_builtin_packages(&mut packages).expect("cannot add the builtin packages");
    let workspace = assemble_workspace(packages).expect("cannot assemble the Par workspace");
    let module = workspace.lowered_module();
    let protocols = types::Protocols::from_module(&module.type_defs, "Game");

    let mut stale = false;
    let mut emit = |path: Option<PathBuf>, content: String| {
        let Some(path) = path else { return };
        if check {
            if std::fs::read_to_string(&path).ok().as_deref() != Some(content.as_str()) {
                eprintln!("out of date: {} (run protogen)", path.display());
                stale = true;
            }
        } else {
            std::fs::write(&path, content).unwrap_or_else(|e| panic!("cannot write {}: {e}", path.display()));
            eprintln!("wrote {}", path.display());
        }
    };
    emit(relay_out, relay::generate(&protocols));
    emit(ts_out, ts::generate(&module.type_defs, &module.declarations, "Main"));
    if stale {
        std::process::exit(1);
    }
}
