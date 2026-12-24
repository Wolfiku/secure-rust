// Builds crates/kdf-wasm into packages/crypto/wasm. The output is generated and not committed.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root, rustEnv } from './rust-env.mjs';

const env = rustEnv();
const run = (command, args) => execFileSync(command, args, { cwd: root, env, stdio: 'inherit' });

run('cargo', [
  'build',
  '--quiet',
  '--profile',
  'wasm',
  '--locked',
  '-p',
  'kdf-wasm',
  '--target',
  'wasm32-unknown-unknown',
  // Also when CARGO_TARGET_DIR points somewhere else, the next step looks here.
  '--target-dir',
  join(root, 'target'),
]);
run('wasm-bindgen', [
  '--target',
  'web',
  '--out-dir',
  join(root, 'packages', 'crypto', 'wasm'),
  join(root, 'target', 'wasm32-unknown-unknown', 'wasm', 'kdf_wasm.wasm'),
]);
