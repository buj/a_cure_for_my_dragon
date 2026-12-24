use futures::task::Spawn;
use par_runtime::linker::{Artifact, ArtifactGlobal, Linked, Unlinked};
use par_runtime::readback::Handle;
use std::sync::Arc;

/// A linked, ready-to-run Par program.
pub struct Program {
    artifact: Artifact<Linked>,
}

impl Program {
    /// Decodes and links the bytes of a `compiled.pvm` produced by `par compile`.
    pub fn load(bytes: &[u8]) -> Result<Self, String> {
        // Builtin `external` definitions register themselves via `inventory`; make sure the
        // crate providing them is linked into the final binary.
        std::hint::black_box(par_builtin::get_builtin_source as fn(&str) -> Option<&'static str>);

        let (artifact, _): (Artifact<Unlinked>, usize) =
            bincode::serde::decode_from_slice(bytes, bincode::config::legacy())
                .map_err(|e| format!("cannot decode compiled program: {e}"))?;
        let artifact = artifact.link().map_err(|e| e.to_string())?;
        Ok(Self { artifact })
    }

    /// Names of all definitions in the program, as `path/Module.Name`.
    pub fn definitions(&self) -> Vec<String> {
        let mut names: Vec<String> = self.artifact.definition_to_package.keys().cloned().collect();
        names.sort();
        names
    }

    /// Starts the definition `name` (exact key, e.g. `Spike.Main`) and returns the handle to its value.
    /// The reducer runs on `spawner` for as long as the program does.
    pub fn start(
        &self,
        spawner: Arc<dyn Spawn + Send + Sync + 'static>,
        name: &str,
    ) -> Result<Handle, String> {
        let package = match self.artifact.definition_to_package.get(name) {
            Some(ArtifactGlobal::Package(package)) => package.clone(),
            Some(ArtifactGlobal::Unimplemented) => {
                return Err(format!("definition {name} is incomplete (contains a todo)"));
            }
            None => return Err(format!("definition {name} not found")),
        };
        let (handle, reducer) =
            par_runtime::start_and_instantiate(spawner, self.artifact.arena.clone(), package);
        // Dropping a RemoteHandle cancels its future; the reducer must keep running.
        reducer.forget();
        Ok(handle)
    }
}
