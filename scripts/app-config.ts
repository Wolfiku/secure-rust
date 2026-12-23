import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin, type UserConfig } from 'vite';

const root = join(import.meta.dirname, '..');
const read = (...path: string[]): Buffer => readFileSync(join(root, ...path));

interface AppInfo {
  id: string;
  name: string;
  dir: string;
}

/** Licence texts of everything that ends up in the browser. MIT and OFL require them. */
function licences(modules: Iterable<string>): string {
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
    const file = readdirSync(folder).find((entry) => /^licen[sc]e/i.test(entry));
    if (!file) throw new Error(`no licence text for ${name}`);
    return `${name} ${version} (${license})\n\n${readFileSync(join(folder, file), 'utf8').trim()}`;
  });
  for (const [title, file] of [
    ['Schibsted Grotesk', 'schibsted-grotesk-LICENSE.txt'],
    ['JetBrains Mono', 'jetbrains-mono-LICENSE.txt'],
  ] as const) {
    parts.push(`${title}\n\n${read('designs', 'fonts', file).toString('utf8').trim()}`);
  }
  return parts.join(`\n\n${'-'.repeat(72)}\n\n`) + '\n';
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
        emit('licenses.txt', licences(modules));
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
          .filter((name) => name.startsWith('assets/'))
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
