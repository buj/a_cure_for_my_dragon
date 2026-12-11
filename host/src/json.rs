//! A generic, lossless mapping between Par plain data (`Data`) and JSON.
//!
//! - unit `!`            ↔ `null`
//! - pair `(a) b`        ↔ `[a, b]`               (so `(a, b)!` is `[a, [b, null]]`)
//! - either `.tag p`     ↔ `{"tag": "...", "value": p}`
//! - integer             ↔ JSON number when it fits in ±2^53, else `{"int": "digits"}`
//! - float               ↔ `{"float": x}`
//! - string              ↔ JSON string
//! - bytes               ↔ `{"bytes": [..]}`
//!
//! Turning these into idiomatic shapes (tuples, lists, records) is the job of the typed mirror,
//! which knows the types; this layer only needs to be faithful.

use arcstr::ArcStr;
use num_bigint::BigInt;
use num_traits::ToPrimitive;
use par_runtime::data::Data;
use par_runtime::primitive::{ByteSequence, Number, ParString, Primitive};
use serde_json::{Map, Value, json};

const MAX_SAFE: i64 = (1 << 53) - 1;

pub fn to_json(data: &Data) -> Value {
    match data {
        Data::Unit => Value::Null,
        Data::Pair(a, b) => Value::Array(vec![to_json(a), to_json(b)]),
        Data::Either(tag, payload) => json!({ "tag": tag.as_str(), "value": to_json(payload) }),
        Data::Primitive(Primitive::Number(n)) => number_to_json(n),
        Data::Primitive(Primitive::Sequence(seq)) => match seq.as_str() {
            Some(s) => Value::String(s.to_owned()),
            None => json!({ "bytes": seq.as_bytes() }),
        },
    }
}

fn number_to_json(n: &Number) -> Value {
    match n {
        Number::Zero => json!(0),
        Number::Int(i) => match i.to_i64() {
            Some(v) if (-MAX_SAFE..=MAX_SAFE).contains(&v) => json!(v),
            _ => json!({ "int": i.to_string() }),
        },
        Number::Float(f) => json!({ "float": f }),
    }
}

pub fn from_json(value: &Value) -> Result<Data, String> {
    Ok(match value {
        Value::Null => Data::Unit,
        Value::Array(items) => match items.as_slice() {
            [a, b] => Data::Pair(Box::new(from_json(a)?), Box::new(from_json(b)?)),
            _ => return Err(format!("a pair must be a 2-element array, got {value}")),
        },
        Value::Object(obj) => from_object(obj)?,
        Value::Number(n) => match n.as_i64() {
            Some(0) => Data::Primitive(Primitive::Number(Number::Zero)),
            Some(i) => Data::Primitive(Primitive::Number(Number::Int(BigInt::from(i)))),
            None => return Err(format!("non-integer number {n}; floats are written {{\"float\": x}}")),
        },
        Value::String(s) => {
            Data::Primitive(Primitive::Sequence(ByteSequence::string(ParString::from(s.clone()))))
        }
        Value::Bool(_) => return Err("JSON booleans have no Par counterpart; use .true!/.false!".into()),
    })
}

fn from_object(obj: &Map<String, Value>) -> Result<Data, String> {
    if let (Some(Value::String(tag)), Some(payload), 2) = (obj.get("tag"), obj.get("value"), obj.len()) {
        return Ok(Data::Either(ArcStr::from(tag.as_str()), Box::new(from_json(payload)?)));
    }
    if let (Some(Value::String(digits)), 1) = (obj.get("int"), obj.len()) {
        let i: BigInt = digits.parse().map_err(|e| format!("bad int {digits}: {e}"))?;
        return Ok(Data::Primitive(Primitive::Number(Number::Int(i))));
    }
    if let (Some(f), 1) = (obj.get("float").and_then(Value::as_f64), obj.len()) {
        return Ok(Data::Primitive(Primitive::Number(Number::Float(f))));
    }
    if let (Some(Value::Array(bytes)), 1) = (obj.get("bytes"), obj.len()) {
        let bytes: Result<Vec<u8>, String> = bytes
            .iter()
            .map(|b| b.as_u64().and_then(|b| u8::try_from(b).ok()).ok_or("bad byte".to_string()))
            .collect();
        return Ok(Data::Primitive(Primitive::Sequence(ByteSequence::bytes(bytes?.into()))));
    }
    Err(format!("unrecognised JSON object {}", Value::Object(obj.clone())))
}
