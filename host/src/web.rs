//! wasm-bindgen surface: `ParProgram` loads a compiled program, `ParHandle` is one end of a session.
//!
//! Every operation mirrors `par_runtime::readback::Handle`. A handle is linear: operations that
//! consume it (`data`, `provideData`, `close`, `end`) leave it unusable, and using it while an
//! async operation is still pending is an error. Either mistake throws, rather than corrupting the net.

use crate::json::{from_json, to_json};
use crate::program::Program;
use futures::task::Spawn;
use par_runtime::readback::Handle;
use std::cell::RefCell;
use std::future::Future;
use std::rc::Rc;
use std::sync::Arc;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::future_to_promise;

struct WasmSpawn;

impl Spawn for WasmSpawn {
    fn spawn_obj(
        &self,
        future: futures::task::FutureObj<'static, ()>,
    ) -> Result<(), futures::task::SpawnError> {
        wasm_bindgen_futures::spawn_local(future);
        Ok(())
    }
}

#[wasm_bindgen(start)]
fn init() {
    console_error_panic_hook::set_once();
}

#[wasm_bindgen]
pub struct ParProgram {
    program: Program,
}

#[wasm_bindgen]
impl ParProgram {
    #[wasm_bindgen(constructor)]
    pub fn new(bytes: &[u8]) -> Result<ParProgram, JsError> {
        Ok(ParProgram { program: Program::load(bytes).map_err(|e| JsError::new(&e))? })
    }

    pub fn definitions(&self) -> Vec<String> {
        self.program.definitions()
    }

    pub fn start(&self, name: &str) -> Result<ParHandle, JsError> {
        let handle = self.program.start(Arc::new(WasmSpawn), name).map_err(|e| JsError::new(&e))?;
        Ok(ParHandle::new(handle))
    }
}

#[wasm_bindgen]
pub struct ParHandle {
    slot: Rc<RefCell<State>>,
}

enum State {
    Ready(Handle),
    Busy,
    Consumed,
}

fn misuse(state: &State, op: &str) -> JsError {
    JsError::new(match state {
        State::Busy => "handle is busy: await the previous operation first",
        State::Consumed => "handle was already consumed (Par handles are linear)",
        State::Ready(_) => "unreachable",
    })
    .with_op(op)
}

trait WithOp {
    fn with_op(self, op: &str) -> Self;
}
impl WithOp for JsError {
    fn with_op(self, op: &str) -> Self {
        let msg: JsValue = self.into();
        let text = js_sys::Reflect::get(&msg, &"message".into())
            .ok()
            .and_then(|m| m.as_string())
            .unwrap_or_default();
        JsError::new(&format!("{op}: {text}"))
    }
}

fn json_value(value: serde_json::Value) -> JsValue {
    js_sys::JSON::parse(&value.to_string()).unwrap_or(JsValue::NULL)
}

impl ParHandle {
    fn new(handle: Handle) -> Self {
        ParHandle { slot: Rc::new(RefCell::new(State::Ready(handle))) }
    }

    /// Takes the handle out for an operation, leaving `leave` in its place.
    fn take(&self, op: &str, leave: State) -> Result<Handle, JsError> {
        let mut slot = self.slot.borrow_mut();
        match std::mem::replace(&mut *slot, leave) {
            State::Ready(handle) => Ok(handle),
            other => {
                let err = misuse(&other, op);
                *slot = other;
                Err(err)
            }
        }
    }

    /// Runs an async operation that keeps the handle (`&mut`), restoring it when done.
    fn keep_async<F, Fut>(&self, op: &str, f: F) -> Result<js_sys::Promise, JsError>
    where
        F: FnOnce(Handle) -> Fut + 'static,
        Fut: Future<Output = (Handle, JsValue)> + 'static,
    {
        let handle = self.take(op, State::Busy)?;
        let slot = self.slot.clone();
        Ok(future_to_promise(async move {
            let (handle, result) = f(handle).await;
            *slot.borrow_mut() = State::Ready(handle);
            Ok(result)
        }))
    }

    fn with_mut<T>(&self, op: &str, f: impl FnOnce(&mut Handle) -> T) -> Result<T, JsError> {
        let mut slot = self.slot.borrow_mut();
        match &mut *slot {
            State::Ready(handle) => Ok(f(handle)),
            other => Err(misuse(other, op)),
        }
    }
}

#[wasm_bindgen]
impl ParHandle {
    /// Either: waits for the provider to pick a branch; resolves to its label.
    /// The handle then continues as that branch's payload.
    pub fn case(&self) -> Result<js_sys::Promise, JsError> {
        self.keep_async("case", |mut h| async move {
            let label = h.case().await;
            (h, JsValue::from_str(label.as_str()))
        })
    }

    /// Choice: selects a branch. The handle continues as that branch's result.
    pub fn signal(&self, label: &str) -> Result<(), JsError> {
        self.with_mut("signal", |h| h.signal(label.into()))
    }

    /// Pair `(a) b`: splits off `a` as a new handle; this handle continues as `b`.
    pub fn receive(&self) -> Result<ParHandle, JsError> {
        self.with_mut("receive", |h| ParHandle::new(h.receive()))
    }

    /// Function `[a] b`: returns a handle to provide the argument `a`; this handle continues as `b`.
    pub fn send(&self) -> Result<ParHandle, JsError> {
        self.with_mut("send", |h| ParHandle::new(h.send()))
    }

    /// Pair `(a) b` with plain-data `a`: reads `a` as JSON; this handle continues as `b`.
    #[wasm_bindgen(js_name = receiveData)]
    pub fn receive_data(&self) -> Result<js_sys::Promise, JsError> {
        self.keep_async("receiveData", |mut h| async move {
            let data = h.receive_data().await;
            (h, json_value(to_json(&data)))
        })
    }

    /// Function `[a] b` with plain-data `a`: sends `a` from JSON; this handle continues as `b`.
    #[wasm_bindgen(js_name = sendData)]
    pub fn send_data(&self, value: JsValue) -> Result<(), JsError> {
        let data = from_js(value)?;
        self.with_mut("sendData", |h| h.send_data(&data))
    }

    /// Reads the whole (plain-data) value as JSON. Consumes the handle.
    pub fn data(&self) -> Result<js_sys::Promise, JsError> {
        let handle = self.take("data", State::Consumed)?;
        Ok(future_to_promise(async move { Ok(json_value(to_json(&handle.data().await))) }))
    }

    /// Provides a plain-data value from JSON. Consumes the handle.
    #[wasm_bindgen(js_name = provideData)]
    pub fn provide_data(&self, value: JsValue) -> Result<(), JsError> {
        let data = from_js(value)?;
        self.take("provideData", State::Consumed)?.provide_data(&data);
        Ok(())
    }

    /// Unit `!` received at the end of a protocol. Consumes the handle.
    pub fn end(&self) -> Result<(), JsError> {
        self.take("end", State::Consumed)?.continue_();
        Ok(())
    }

    /// Disposes of a droppable value, running its cleanup branches. Consumes the handle.
    pub fn close(&self) -> Result<(), JsError> {
        self.take("close", State::Consumed)?.close();
        Ok(())
    }
}

fn from_js(value: JsValue) -> Result<par_runtime::data::Data, JsError> {
    let text = js_sys::JSON::stringify(&value)
        .map_err(|_| JsError::new("value is not JSON-serialisable"))?
        .as_string()
        .unwrap_or_default();
    let json: serde_json::Value = serde_json::from_str(&text).map_err(|e| JsError::new(&e.to_string()))?;
    from_json(&json).map_err(|e| JsError::new(&e))
}
