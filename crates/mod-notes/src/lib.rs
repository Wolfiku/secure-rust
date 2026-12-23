//! Notes keeps everything in the encrypted `meta` of plain objects and needs no endpoints.

use sr_core::Module;

pub const MODULE: Module = Module {
    id: "notes",
    routes: None,
    tick: None,
};
