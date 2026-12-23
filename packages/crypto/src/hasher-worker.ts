import init, { FileHash } from '../wasm/kdf_wasm.js';
import wasmUrl from '../wasm/kdf_wasm_bg.wasm?url';
import { createHasher } from './hasher';
import { serve } from './serve';

serve(createHasher({ FileHash }), () => {}, init({ module_or_path: wasmUrl }));
