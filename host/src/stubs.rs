//! On wasm, `par-builtin` leaves out its OS, HTTP, SQL and WebSocket externals, but `par compile`
//! still emits every builtin definition and the linker resolves all externals eagerly. These stubs
//! satisfy the linker. A browser program never calls them; if one does, it fails loudly.

use par_runtime::external_def;
use par_runtime::readback::Handle;

async fn unavailable(_handle: Handle) {
    panic!("this @basic builtin (OS/HTTP/SQL/WebSocket) is not available in the browser host");
}

external_def! {
    @basic/Os.{
        Path => unavailable,
        Exists => unavailable,
        IsFile => unavailable,
        IsDir => unavailable,
        Stdin => unavailable,
        Stdout => unavailable,
        Stderr => unavailable,
        OpenFile => unavailable,
        CreateOrReplaceFile => unavailable,
        CreateNewFile => unavailable,
        AppendToFile => unavailable,
        CreateOrAppendToFile => unavailable,
        CreateDir => unavailable,
        RemoveFile => unavailable,
        RemoveDir => unavailable,
        RemoveDirAll => unavailable,
        CopyFile => unavailable,
        MoveFile => unavailable,
        MoveDir => unavailable,
        ListDir => unavailable,
        TraverseDir => unavailable,
        Env => unavailable,
    }
}

external_def! {
    @basic/Http.{
        Fetch => unavailable,
        Listen => unavailable,
    }
}

external_def! {
    @basic/Sql.Open => unavailable
}

external_def! {
    @basic/WebSocket.Connect => unavailable
}
