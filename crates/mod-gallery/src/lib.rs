//! Gallery keeps pictures in the blocks of plain objects and needs no endpoints.

use sr_core::Module;

pub const MODULE: Module = Module {
    id: "gallery",
    routes: None,
    tick: None,
};
