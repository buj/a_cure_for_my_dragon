//! How plain Par data crosses the wasm boundary.
//!
//! Protocol steps (either / choice / pair / function) never pass through here; they are `ParHandle`
//! operations. Only values of `data`-constrained types (a `View`, a `Pos`, a die roll) do, and Rust's
//! `Data` enum can't be handed to JS as is. This module converts it mechanically, the same way for
//! every type, without knowing any game types:
//!
//! - unit `!`         ↔ `null`
//! - pair `(a) b`     ↔ `[a, b]`               (so `(a, b)!` is `[a, [b, null]]`)
//! - either `.tag p`  ↔ `{ tag: "...", value: p }`
//! - integer          ↔ `number` when it fits in ±2^53, else `bigint`
//! - float            ↔ `{ float: x }`          (a bare JS number always means an integer)
//! - string           ↔ `string`
//! - bytes            ↔ `Uint8Array`
//!
//! Turning these raw shapes into typed values (lists, tuples, records) is the job of the TS mirror,
//! which knows the types.

use arcstr::ArcStr;
use js_sys::{Array, BigInt as JsBigInt, Object, Reflect, Uint8Array};
use num_bigint::BigInt;
use num_traits::ToPrimitive;
use par_runtime::data::Data;
use par_runtime::primitive::{ByteSequence, Number, ParString, Primitive};
use wasm_bindgen::{JsCast, JsValue};

const MAX_SAFE: i64 = (1 << 53) - 1;

pub fn to_js(data: &Data) -> JsValue {
    match data {
        Data::Unit => JsValue::NULL,
        Data::Pair(a, b) => Array::of2(&to_js(a), &to_js(b)).into(),
        Data::Either(tag, payload) => object(&[("tag", tag.as_str().into()), ("value", to_js(payload))]),
        Data::Primitive(Primitive::Number(n)) => number_to_js(n),
        Data::Primitive(Primitive::Sequence(seq)) => match seq.as_str() {
            Some(s) => JsValue::from_str(s),
            None => Uint8Array::from(seq.as_bytes()).into(),
        },
    }
}

fn number_to_js(n: &Number) -> JsValue {
    match n {
        Number::Zero => JsValue::from_f64(0.0),
        Number::Int(i) => match i.to_i64() {
            Some(v) if (-MAX_SAFE..=MAX_SAFE).contains(&v) => JsValue::from_f64(v as f64),
            _ => JsBigInt::new(&JsValue::from_str(&i.to_string()))
                .map(JsValue::from)
                .unwrap_or(JsValue::NULL),
        },
        Number::Float(f) => object(&[("float", JsValue::from_f64(*f))]),
    }
}

fn object(fields: &[(&str, JsValue)]) -> JsValue {
    let obj = Object::new();
    for (key, value) in fields {
        Reflect::set(&obj, &JsValue::from_str(key), value).expect("setting a field on a fresh object");
    }
    obj.into()
}

pub fn from_js(value: &JsValue) -> Result<Data, String> {
    if value.is_null() || value.is_undefined() {
        return Ok(Data::Unit);
    }
    if let Some(s) = value.as_string() {
        return Ok(Data::Primitive(Primitive::Sequence(ByteSequence::string(ParString::from(s)))));
    }
    if let Some(f) = value.as_f64() {
        if f.fract() != 0.0 || f.abs() > MAX_SAFE as f64 {
            return Err(format!("{f} is not a safe integer; floats are written {{ float: x }}"));
        }
        return Ok(int(BigInt::from(f as i64)));
    }
    if value.is_bigint() {
        let digits: String = JsBigInt::unchecked_from_js_ref(value).to_string(10).map_err(|_| "bad bigint")?.into();
        return Ok(int(digits.parse().map_err(|e| format!("bad bigint {digits}: {e}"))?));
    }
    if let Some(bytes) = value.dyn_ref::<Uint8Array>() {
        return Ok(Data::Primitive(Primitive::Sequence(ByteSequence::bytes(bytes.to_vec().into()))));
    }
    if Array::is_array(value) {
        let items = Array::unchecked_from_js_ref(value);
        if items.length() != 2 {
            return Err(format!("a pair must be a 2-element array, got {} elements", items.length()));
        }
        return Ok(Data::Pair(Box::new(from_js(&items.get(0))?), Box::new(from_js(&items.get(1))?)));
    }
    if value.is_object() {
        let field = |name: &str| Reflect::get(value, &JsValue::from_str(name)).unwrap_or(JsValue::UNDEFINED);
        let keys = Object::keys(value.unchecked_ref::<Object>()).length();
        if let (Some(tag), 2) = (field("tag").as_string(), keys) {
            return Ok(Data::Either(ArcStr::from(tag), Box::new(from_js(&field("value"))?)));
        }
        if let (Some(f), 1) = (field("float").as_f64(), keys) {
            return Ok(Data::Primitive(Primitive::Number(Number::Float(f))));
        }
    }
    Err("value has no Par data counterpart (booleans are .true!/.false!)".into())
}

fn int(i: BigInt) -> Data {
    let n = if i == BigInt::ZERO { Number::Zero } else { Number::Int(i) };
    Data::Primitive(Primitive::Number(n))
}
