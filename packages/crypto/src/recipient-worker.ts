import init, { argon2id } from '../wasm/kdf_wasm.js';
import wasmUrl from '../wasm/kdf_wasm_bg.wasm?url';
import { createRecipient } from './recipient';
import { serve } from './serve';

serve(createRecipient({ argon2id }), () => {}, init({ module_or_path: wasmUrl }));
