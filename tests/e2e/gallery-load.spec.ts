// Many pictures at once. Takes minutes, so it only runs when asked: $env:SR_PHOTOS=5000
import { crc32, deflateSync } from 'node:zlib';
import { expect, galleryTest as test, go, setup, unlock } from './fixtures';

const amount = Number(process.env.SR_PHOTOS ?? 0);

/** The smallest kind of picture, different for every number. */
function png(n: number): Buffer {
  const [width, height] = n % 3 === 0 ? [20, 30] : [30, 20];
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++)
    line.writeUIntBE((n * 2654435761 + x * 1031) % 0xffffff, 1 + x * 3, 3);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => line)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('many pictures stay quick', async ({ page, server }) => {
  test.skip(amount === 0, 'only with SR_PHOTOS');
  test.setTimeout(900_000);
  await setup(page, server);
  // Nobody touches the page for longer than the five minutes until it locks.
  await go(page, '/konto');
  await page.getByLabel('Sperren nach').selectOption('60');
  await expect(page.getByText('Gespeichert')).toBeVisible();
  await go(page, '/hochladen');
  const started = Date.now();
  const input = page.locator('input[type=file]');
  await input.evaluate((element: HTMLInputElement) => {
    // The protocol of the test takes only 50 MB at once and loses the dates.
    Object.assign(window, { chosen: new DataTransfer(), field: element });
  });
  for (let from = 0; from < amount; from += 500) {
    const part = Array.from({ length: Math.min(500, amount - from) }, (_, n) =>
      png(from + n).toString('base64'),
    );
    await page.evaluate(
      ([files, first]) => {
        const { chosen } = window as unknown as { chosen: DataTransfer };
        files.forEach((text, n) => {
          const data = Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
          const lastModified = Date.UTC(2026, 11, 20) - (first + n) * 6 * 3_600_000;
          chosen.items.add(
            new File([data], `Bild ${first + n}.png`, { type: 'image/png', lastModified }),
          );
        });
      },
      [part, from] as const,
    );
  }
  await page.evaluate(() => {
    const { chosen, field } = window as unknown as {
      chosen: DataTransfer;
      field: HTMLInputElement;
    };
    field.files = chosen.files;
    field.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByText(`${amount} von ${amount} gespeichert`)).toBeVisible({
    timeout: 840_000,
  });
  const upload = Date.now() - started;

  await go(page, '/');
  await page.reload();
  const begin = Date.now();
  await unlock(page);
  await expect(page.getByRole('button', { name: 'Öffnen: Bild 0', exact: true })).toBeVisible({
    timeout: 60_000,
  });
  const open = Date.now() - begin;
  await expect(page.getByText(/^\d+ Bilder$/).first()).toBeVisible();

  // Runs through the whole list and watches how long single steps block the page.
  const scrolling = await page.evaluate(async () => {
    const main = document.querySelector('.main')!;
    let slowest = 0;
    let tiles = 0;
    let steps = 0;
    for (let top = 0; top < main.scrollHeight; top += main.clientHeight * 3) {
      const before = performance.now();
      main.scrollTop = top;
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
      slowest = Math.max(slowest, performance.now() - before);
      tiles = Math.max(tiles, document.querySelectorAll('.tile').length);
      steps++;
    }
    return { slowest: Math.round(slowest), tiles, steps };
  });
  const typed = Date.now();
  await page.getByLabel('Bilder durchsuchen').fill(`Bild ${amount - 1}`);
  await expect(page.locator('.tile')).toHaveCount(1);
  const search = Date.now() - typed;
  const memory = await page.evaluate(() => {
    const { memory: heap } = performance as unknown as { memory?: { usedJSHeapSize: number } };
    return heap && Math.round(heap.usedJSHeapSize / 1e6);
  });
  console.log(JSON.stringify({ amount, upload, open, scrolling, search, memory }));
  expect(open).toBeLessThan(15_000);
  expect(scrolling.tiles).toBeLessThan(300);
  expect(scrolling.slowest).toBeLessThan(500);
});
