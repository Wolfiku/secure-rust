// Builds crates/kdf-wasm into packages/crypto/wasm. The output is generated and not committed.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const root = join(import.meta.dirname, '..');
const local = join(root, '.tools', 'cargo', 'bin');
const env = { ...process.env };
if (existsSync(local)) env.PATH = local + delimiter + (env.PATH ?? env.Path);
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
]);
run('wasm-bindgen', [
  '--target',
  'web',
  '--out-dir',
  join(root, 'packages', 'crypto', 'wasm'),
  join(root, 'target', 'wasm32-unknown-unknown', 'wasm', 'kdf_wasm.wasm'),
]);
