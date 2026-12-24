// Builds and signs everything for a release. Publishes nothing. See docs/VEROEFFENTLICHEN.md.
import { spawnSync } from 'node:child_process';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { root, rustEnv } from './rust-env.mjs';

const out = join(root, 'dist');
const TARGETS = { x86_64: 'x86_64-unknown-linux-musl', aarch64: 'aarch64-unknown-linux-musl' };
const APPS = { notes: 'srn', gallery: 'srg', share: 'srs', files: 'srf', tools: 'srt' };

const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const { values } = parseArgs({
  options: {
    key: { type: 'string' },
    'new-key': { type: 'string' },
    debug: { type: 'boolean', default: false },
  },
});

function outside(path) {
  const full = resolve(path);
  if (!relative(root, full).startsWith('..') && !/^[a-z]:/i.test(relative(root, full))) {
    stop('Der private Schlüssel gehört nicht ins Repository. Wähle einen Ordner außerhalb.');
  }
  return full;
}

const releaseDir = process.env.SR_RELEASE_DIR ?? join(root, 'release');
const publicFile = join(releaseDir, 'release.pub');

if (values['new-key']) {
  const file = outside(values['new-key']);
  if (existsSync(file)) stop(`${file} gibt es schon. Es wurde nichts geändert.`);
  if (existsSync(publicFile)) {
    stop(
      `${publicFile} gibt es schon. Mit einem neuen Schlüssel nehmen vorhandene Installationen keine Updates mehr an.`,
    );
  }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
    flag: 'wx',
  });
  mkdirSync(releaseDir, { recursive: true });
  writeFileSync(publicFile, publicKey.export({ type: 'spki', format: 'pem' }));
  console.log(`Privater Schlüssel: ${file}`);
  console.log(`Öffentlicher Schlüssel: ${publicFile}`);
  console.log(
    'Sichere den privaten Schlüssel an einem zweiten Ort. Ohne ihn gibt es keine Updates mehr.',
  );
  process.exit(0);
}

if (!values.key) {
  stop(`Aufruf: scripts/release.sh --key /pfad/ausserhalb/release.key

Den Schlüssel legst du einmal an mit:
  scripts/release.sh --new-key /pfad/ausserhalb/release.key`);
}
const keyFile = outside(values.key);
if (!existsSync(keyFile)) stop(`${keyFile} gibt es nicht.`);
if (!existsSync(publicFile)) stop(`${publicFile} fehlt.`);
const privateKey = createPrivateKey(readFileSync(keyFile));
const spki = (key) => key.export({ type: 'spki', format: 'der' });
if (!spki(createPublicKey(privateKey)).equals(spki(createPublicKey(readFileSync(publicFile))))) {
  stop('Der private Schlüssel passt nicht zu release.pub.');
}

function run(program, args, env = {}) {
  const { status, error } = spawnSync(program, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (error || status !== 0) stop(`${program} ${args[0]} ist fehlgeschlagen.`);
}
const node = (file, ...args) => run(process.execPath, [join(root, file), ...args]);

node('scripts/build-wasm.mjs');
for (const app of Object.keys(APPS)) node('node_modules/vite/bin/vite.js', 'build', `apps/${app}`);

const packages = Object.values(APPS).flatMap((short) => ['-p', short]);
const profile = values.debug ? 'debug' : 'release';
const targetDir = join(root, 'target', 'linux');
const targets = Object.values(TARGETS).flatMap((target) => ['--target', target]);
run(
  'cargo',
  ['zigbuild', '--locked', ...targets, ...packages, ...(values.debug ? [] : ['--release'])],
  { ...rustEnv(), CARGO_TARGET_DIR: targetDir },
);
const version = /^version = "(.+)"$/m.exec(readFileSync(join(root, 'Cargo.toml'), 'utf8'))[1];
const folder = join(out, 'release');
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
for (const short of Object.values(APPS)) {
  for (const [arch, target] of Object.entries(TARGETS)) {
    copyFileSync(
      join(targetDir, target, profile, short),
      join(folder, `${short}-${version}-${arch}`),
    );
  }
}
for (const name of readdirSync(folder)) {
  const text = readFileSync(join(folder, name)).toString('latin1');
  if (!values.debug && (text.includes(homedir()) || text.includes(root))) {
    stop(`${name} enthält Pfade dieses Rechners.`);
  }
}
const sums = readdirSync(folder)
  .sort()
  .map((name) => {
    const hash = createHash('sha256')
      .update(readFileSync(join(folder, name)))
      .digest('hex');
    return `${hash}  ${name}\n`;
  })
  .join('');
writeFileSync(join(folder, 'SHA256SUMS'), sums);
writeFileSync(join(folder, 'SHA256SUMS.sig'), sign(null, Buffer.from(sums), privateKey));
run('cargo', ['run', '--quiet', '-p', 'sr-installer-gen', '--', join(out, 'website')]);
console.log(`\nVersion ${version} liegt in ${folder}. Es wurde nichts hochgeladen.`);
