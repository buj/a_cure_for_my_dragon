//! A generic host for compiled Par programs.
//!
//! It knows nothing about any particular game: it loads a `compiled.pvm`, starts one definition,
//! and exposes the resulting session `Handle`, plus plain-data values as JS values. The protocol knowledge
//! lives in Par types on one side and in a typed TypeScript mirror on the other.

pub mod program;

#[cfg(target_family = "wasm")]
mod data_value;

#[cfg(target_family = "wasm")]
mod web;

#[cfg(target_family = "wasm")]
mod stubs;
