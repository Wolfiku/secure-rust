// Draws the PNG icons for home screens from assets/logos. Only needed again when a logo changes.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const browser = await chromium.launch();
for (const app of ['notes', 'gallery', 'share', 'files', 'tools']) {
  const svg = readFileSync(join(root, 'assets', 'logos', `${app}.svg`), 'utf8');
  const folder = join(root, 'packages', 'ui', 'icons', app);
  mkdirSync(folder, { recursive: true });
  for (const size of [180, 192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    // Systems cut icons into circles, the logo stays inside the safe zone.
    const logo = Math.round(size * 0.56);
    await page.setContent(
      `<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#EDF0F1}
       svg{width:${logo}px;height:${logo}px}</style>${svg}`,
    );
    await page.screenshot({ path: join(folder, `${size}.png`) });
    await page.close();
  }
}
await browser.close();
