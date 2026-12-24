// Builds two versions of all programs for the installer tests, signed with a throwaway key.
// Nothing here ends up in a release. See README.md in this folder.
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { root, rustEnv } from '../../scripts/rust-env.mjs';

const out = join(root, '.dev', 'installer');
const target = 'x86_64-unknown-linux-musl';
const shorts = ['srn', 'srg', 'srs', 'srf', 'srt'];
const keys = join(out, 'keys');

if (!existsSync(join(keys, 'release.key'))) {
  mkdirSync(keys, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  writeFileSync(join(keys, 'release.key'), privateKey.export({ type: 'pkcs8', format: 'pem' }));
  writeFileSync(join(keys, 'release.pub'), publicKey.export({ type: 'spki', format: 'pem' }));
  writeFileSync(join(keys, 'repository'), 'test/test\n');
}

function run(program, args, cwd, env = {}) {
  const { status } = spawnSync(program, args, {
    cwd,
    stdio: 'inherit',
    env: { ...rustEnv(), SR_RELEASE_DIR: keys, ...env },
  });
  if (status !== 0) process.exit(1);
}

const manifest = readFileSync(join(root, 'Cargo.toml'), 'utf8');
const now = /^version = "(.+)"$/m.exec(manifest)[1];
const next = now.replace(/\d+$/, (patch) => String(Number(patch) + 1));

const copy = join(out, 'next');
rmSync(copy, { recursive: true, force: true });
for (const part of [
  'crates',
  'apps',
  'assets',
  'installer',
  'release',
  'Cargo.toml',
  'Cargo.lock',
]) {
  if (!existsSync(join(root, part))) continue;
  cpSync(join(root, part), join(copy, part), {
    recursive: true,
    filter: (path) => !/[\\/]node_modules([\\/]|$)/.test(path),
  });
}
writeFileSync(
  join(copy, 'Cargo.toml'),
  manifest.replace(`version = "${now}"`, `version = "${next}"`),
);

const packages = shorts.flatMap((short) => ['-p', short]);
for (const [version, folder, extra] of [
  [now, root, ['--locked']],
  [next, copy, ['--offline']],
]) {
  const targetDir = join(root, 'target', 'linux');
  run('cargo', ['zigbuild', '--release', '--target', target, ...extra, ...packages], folder, {
    CARGO_TARGET_DIR: targetDir,
  });
  mkdirSync(join(out, 'programs'), { recursive: true });
  for (const short of shorts) {
    copyFileSync(
      join(targetDir, target, 'release', short),
      join(out, 'programs', `${short}-${version}-x86_64`),
    );
  }
}
run('cargo', ['run', '--quiet', '-p', 'sr-installer-gen', '--', join(out, 'website')], root);
writeFileSync(join(out, 'versions'), `${now} ${next}\n`);
console.log(`Versionen ${now} und ${next} liegen in ${out}`);
