//! Files keeps folders as encrypted objects like everything else and needs no endpoints. The server
//! must not even learn that there are folders, versions or a trash.

use sr_core::Module;

pub const MODULE: Module = Module {
    id: "files",
    routes: None,
    tick: None,
};
