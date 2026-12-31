//! The planner's API for JavaScript: the questions in `api.rs`, with JSON in and out.

use crate::{api, check};
use crate::plan::Effort;
use crate::read::Result;
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
fn init() {
    console_error_panic_hook::set_once();
}

fn json<T: Serialize>(answer: Result<T>) -> std::result::Result<String, JsError> {
    let answer = answer.map_err(|e| JsError::new(&e))?;
    serde_json::to_string(&answer).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub fn decide(view: &str) -> std::result::Result<String, JsError> {
    json(api::decide(view, Effort::default()))
}

#[wasm_bindgen(js_name = rollAgain)]
pub fn roll_again(view: &str, roll: &str) -> std::result::Result<bool, JsError> {
    api::roll_again(view, roll, Effort::default()).map_err(|e| JsError::new(&e))
}

#[wasm_bindgen(js_name = toTheChest)]
pub fn to_the_chest(view: &str, cave: &str) -> std::result::Result<bool, JsError> {
    api::to_the_chest(view, cave, Effort::default()).map_err(|e| JsError::new(&e))
}

#[wasm_bindgen]
pub fn exit(view: &str, cave: &str, exits: &str) -> std::result::Result<String, JsError> {
    json(api::exit(view, cave, exits, Effort::default()))
}

// For checking the planner's copy of the rules, and these messages (`check.rs`).

#[wasm_bindgen(js_name = anyPlan)]
pub fn any_plan(view: &str, seed: u32) -> std::result::Result<String, JsError> {
    json(check::any_plan(view, seed as u64))
}

#[wasm_bindgen(js_name = checkOffers)]
pub fn check_offers(view: &str, actions: &str, ending: Option<String>) -> std::result::Result<Option<String>, JsError> {
    check::offers(view, actions, ending.as_deref()).map_err(|e| JsError::new(&e))
}

#[wasm_bindgen(js_name = checkResult)]
pub fn check_result(
    before: &str,
    step: &str,
    to: &str,
    after: &str,
    over: bool,
) -> std::result::Result<Option<String>, JsError> {
    check::result(before, step, to, after, over).map_err(|e| JsError::new(&e))
}

#[wasm_bindgen]
pub fn echo(message: &str, json: &str) -> std::result::Result<String, JsError> {
    check::echo(message, json).map_err(|e| JsError::new(&e))
}

#[wasm_bindgen]
pub fn names() -> std::result::Result<String, JsError> {
    json(Ok(check::names()))
}
