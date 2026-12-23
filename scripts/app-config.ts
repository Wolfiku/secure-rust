import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin, type UserConfig } from 'vite';

const root = join(import.meta.dirname, '..');
const read = (...path: string[]): Buffer => readFileSync(join(root, ...path));

interface AppInfo {
  id: string;
  name: string;
  dir: string;
}

interface Metadata {
  packages: {
    id: string;
    name: string;
    version: string;
    license: string | null;
    manifest_path: string;
    source: string | null;
    repository: string | null;
  }[];
  resolve: {
    nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[];
  };
}

/** Everything linked into the server and into the WASM module, without build tools. */
function rustLicences(app: string): string[] {
  const users = new Map<string, string[]>();
  const answer = execFileSync(
    'cargo',
    ['metadata', '--format-version=1', '--locked', '--filter-platform=x86_64-unknown-linux-musl'],
    { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  const { packages, resolve } = JSON.parse(answer) as Metadata;
  const nodes = new Map(resolve.nodes.map((node) => [node.id, node]));
  const starts = [join('apps', app, 'Cargo.toml'), join('crates', 'kdf-wasm', 'Cargo.toml')];
  const queue = packages
    .filter(({ manifest_path }) => starts.some((file) => manifest_path.endsWith(file)))
    .map(({ id }) => id);
  const used = new Set(queue);
  for (const id of queue) {
    for (const { pkg, dep_kinds } of nodes.get(id)?.deps ?? []) {
      if (used.has(pkg) || !dep_kinds.some(({ kind }) => kind === null)) continue;
      used.add(pkg);
      queue.push(pkg);
    }
  }
  for (const { id, source, name, version, license, manifest_path, repository } of packages) {
    if (!used.has(id) || source === null) continue;
    const folder = join(manifest_path, '..');
    const all = readdirSync(folder)
      .filter((entry) => /^(licen[sc]e|copying|notice|unlicense)/i.test(entry))
      .filter((entry) => statSync(join(folder, entry)).isFile());
    // Most offer a choice, MIT is the one used here.
    const mit = all.filter((entry) => /mit/i.test(entry));
    const text = (mit.length > 0 ? mit : all)
      .map((entry) => readFileSync(join(folder, entry), 'utf8').replaceAll('\r', '').trim())
      .join('\n\n');
    // A few crates name their licence only in the manifest.
    const key = text || (repository ?? '');
    users.set(key, [...(users.get(key) ?? []), `${name} ${version} (${license ?? 'unknown'})`]);
  }
  return [...users].map(([text, names]) => `${names.join('\n')}\n\n${text}`);
}

/** Licence texts of everything that ends up in the browser. MIT and OFL require them. */
function licences(app: string, modules: Iterable<string>): string {
  const names = new Set<string>();
  for (const id of modules) {
    const match = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll('\\', '/'));
    if (match) names.add(match[1]!);
  }
  const parts = [...names].sort().map((name) => {
    const folder = join(root, 'node_modules', name);
    const { version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as {
      version: string;
      license: string;
    };
    const own = readdirSync(folder).find((entry) => /^licen[sc]e/i.test(entry));
    // Packages that name their licence only in the source have the text in the repository.
    const file = own ? join(folder, own) : join(root, 'scripts', 'licences', `${name}.txt`);
    if (!existsSync(file)) throw new Error(`no licence text for ${name}`);
    return `${name} ${version} (${license})\n\n${readFileSync(file, 'utf8').trim()}`;
  });
  for (const [title, file] of [
    ['Schibsted Grotesk', 'schibsted-grotesk-LICENSE.txt'],
    ['JetBrains Mono', 'jetbrains-mono-LICENSE.txt'],
  ] as const) {
    parts.push(`${title}\n\n${read('designs', 'fonts', file).toString('utf8').trim()}`);
  }
  if (names.has('pdfjs-dist')) parts.push(...pdfLicences());
  parts.push(...rustLicences(app));
  return parts.join(`\n\n${'-'.repeat(72)}\n\n`) + '\n';
}

/** Fonts, character tables and decoders that pdf.js fetches only for documents that need them. */
const PDF_FOLDERS = ['cmaps', 'iccs', 'standard_fonts', 'wasm'];

function pdfFiles(): [string, Uint8Array][] {
  return PDF_FOLDERS.flatMap((folder) => {
    const from = join(root, 'node_modules', 'pdfjs-dist', folder);
    return readdirSync(from)
      .filter((file) => !/^quickjs|_nowasm_|^LICENSE/.test(file))
      .map((file): [string, Uint8Array] => [
        `pdf/${folder}/${file}`,
        readFileSync(join(from, file)),
      ]);
  });
}

function pdfLicences(): string[] {
  return PDF_FOLDERS.flatMap((folder) => {
    const from = join(root, 'node_modules', 'pdfjs-dist', folder);
    return readdirSync(from)
      .filter((file) => file.startsWith('LICENSE') && !file.includes('QUICKJS'))
      .map((file) => {
        const text = readFileSync(join(from, file), 'utf8').replaceAll('\r', '').trim();
        return `pdf.js: ${folder}, ${file}\n\n${text}`;
      });
  });
}

function programFiles(app: AppInfo): Plugin {
  const icons = join(root, 'packages', 'ui', 'icons', app.id);
  return {
    name: 'secure-rust-program-files',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { name: 'theme-color', content: '#172024' }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' }, injectTo: 'head' },
      {
        tag: 'link',
        attrs: { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
        injectTo: 'head',
      },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/icon-180.png' }, injectTo: 'head' },
    ],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const emit = (fileName: string, source: string | Uint8Array) =>
          this.emitFile({ type: 'asset', fileName, source });
        const modules = new Set<string>(this.getModuleIds());
        if (Array.from(modules).some((id) => id.includes('pdfjs-dist'))) {
          for (const [fileName, source] of pdfFiles()) emit(fileName, source);
        }
        emit('licenses.txt', licences(app.id, modules));
        emit('icon.svg', read('assets', 'logos', `${app.id}.svg`));
        for (const size of [180, 192, 512]) {
          const file = join(icons, `${size}.png`);
          if (!existsSync(file)) throw new Error(`run scripts/render-icons.mjs, missing ${file}`);
          emit(`icon-${size}.png`, readFileSync(file));
        }
        emit(
          'manifest.webmanifest',
          JSON.stringify({
            name: `Secure Rust ${app.name}`,
            short_name: app.name,
            lang: 'de',
            start_url: '/',
            scope: '/',
            display: 'standalone',
            background_color: '#EDF0F1',
            theme_color: '#172024',
            icons: [
              { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
              { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
              { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            ],
          }),
        );
        const files = Object.keys(bundle)
          // The PDF preview is large and loaded only when somebody opens one.
          .filter((name) => name.startsWith('assets/') && !name.startsWith('assets/pdf'))
          .map((name) => `/${name}`)
          .sort();
        const version = createHash('sha256').update(files.join()).digest('hex').slice(0, 12);
        emit(
          'sw.js',
          read('packages', 'shell', 'src', 'sw.js')
            .toString('utf8')
            .replace("'__VERSION__'", JSON.stringify(version))
            .replace("['__FILES__']", JSON.stringify(files)),
        );
      },
    },
  };
}

export const appConfig = (app: AppInfo): UserConfig =>
  defineConfig({
    root: app.dir,
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    plugins: [programFiles(app)],
    worker: { format: 'es' },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2022',
      // The policy allows no data: addresses, so every file stays a file.
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
    },
  }) as UserConfig;
