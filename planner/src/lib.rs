//! The bot's strategy. See `README.md`.

pub mod api;
pub mod board;
pub mod check;
pub mod dice;
pub mod evaluate;
pub mod options;
pub mod plan;
pub mod read;
pub mod search;
pub mod state;
#[cfg(target_family = "wasm")]
pub mod web;
