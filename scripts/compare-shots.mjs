// Puts design and result next to each other: node scripts/compare-shots.mjs notes
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const app = process.argv[2] ?? 'notes';
const root = join(import.meta.dirname, '..');
const designs = join(root, 'screenshots', app);
const shots = join(root, '.dev', 'shots', app);
const pairs = {
  notes: [
    ['Main', 'Login-Mobil', 'Login'],
    ['Einrichtung', 'Einrichtung-Mobil', 'Einrichtung'],
    ['Schluessel', 'Schluessel-Mobil', 'Schluessel'],
    ['Wiederherstellen', 'Wiederherstellen-Mobil', 'Wiederherstellen'],
    ['Notizen', 'Notizen-Mobil', 'Notizen'],
    ['Notizen', 'Notiz-Mobil', 'Notiz'],
    ['Bearbeiten', 'Bearbeiten-Mobil', 'Bearbeiten'],
    ['Gesperrt', 'Gesperrt-Mobil', 'Gesperrt'],
    ['Konto', 'Konto-Mobil', 'Konto'],
    ['Benutzer', 'Benutzer-Mobil', 'Benutzer-Einladung'],
    ['Server', 'Server-Mobil', 'Server'],
  ],
}[app];

const image = (file) =>
  existsSync(file)
    ? `<img src="data:image/png;base64,${readFileSync(file).toString('base64')}">`
    : `<p>missing ${file}</p>`;
const browser = await chromium.launch();
await Promise.all(
  pairs.map(async ([wide, narrow, name]) => {
    const page = await browser.newPage({ viewport: { width: 1800, height: 700 } });
    await page.setContent(
      `<style>body{margin:0;display:flex;gap:10px;align-items:flex-start;background:#c0f}
       img{display:block}.w{width:640px}.n{width:240px}</style>` +
        [
          [join(designs, `${wide}.png`), 'w'],
          [join(shots, `${name}-1280.png`), 'w'],
          [join(designs, `${narrow}.png`), 'n'],
          [join(shots, `${name}-390.png`), 'n'],
        ]
          .map(([file, size]) => image(file).replace('<img', `<img class="${size}"`))
          .join(''),
    );
    await page.screenshot({ path: join(shots, `vergleich-${name}.png`), fullPage: true });
  }),
);
await browser.close();
