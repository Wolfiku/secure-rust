/** Drawing: previews and edits. Edits are kept as values, the original never changes. */

export const RATIOS = { original: 0, '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9 } as const;
export type Ratio = keyof typeof RATIOS;

export interface Edit {
  ratio: Ratio;
  /** Centre of the cut-out within the turned picture, from 0 to 1. */
  x: number;
  y: number;
  /** Quarter turns clockwise. */
  turn: 0 | 1 | 2 | 3;
  /** From -50 to 50. */
  brightness: number;
  contrast: number;
}

export const NO_EDIT: Edit = {
  ratio: 'original',
  x: 0.5,
  y: 0.5,
  turn: 0,
  brightness: 0,
  contrast: 0,
};

export const isPlain = ({ ratio, turn, brightness, contrast }: Edit): boolean =>
  ratio === 'original' && turn === 0 && brightness === 0 && contrast === 0;

export interface Size {
  width: number;
  height: number;
}

export const turned = ({ width, height }: Size, turn: number): Size =>
  turn % 2 === 1 ? { width: height, height: width } : { width, height };

export interface Box extends Size {
  x: number;
  y: number;
}

/** The largest cut-out with this ratio, pushed back inside where it would stick out. */
export function cutOut(size: Size, edit: Pick<Edit, 'ratio' | 'x' | 'y'>): Box {
  const ratio = RATIOS[edit.ratio];
  if (ratio === 0) return { x: 0, y: 0, ...size };
  const width = Math.min(size.width, size.height * ratio);
  const height = width / ratio;
  const place = (centre: number, part: number, whole: number) =>
    Math.min(Math.max(centre * whole - part / 2, 0), whole - part);
  return {
    x: place(edit.x, width, size.width),
    y: place(edit.y, height, size.height),
    width,
    height,
  };
}

export function finalSize(size: Size, edit: Edit | null): Size {
  if (!edit) return size;
  const { width, height } = cutOut(turned(size, edit.turn), edit);
  return { width: Math.round(width), height: Math.round(height) };
}

/** Same result as the filters of CSS, which Safari does not offer for drawing. */
export function toneTable(brightness: number, contrast: number): Uint8ClampedArray {
  return Uint8ClampedArray.from({ length: 256 }, (_, value) => {
    const bright = Math.min(255, value * (1 + brightness / 100));
    return (bright - 127.5) * (1 + contrast / 100) + 127.5;
  });
}

export interface Drawn extends Size {
  canvas: HTMLCanvasElement;
}

/** Draws at most `limit` pixels along the longer side and never enlarges. */
export function draw(source: ImageBitmap, edit: Edit | null, limit: number): Drawn {
  const change = edit ?? NO_EDIT;
  const whole = turned(source, change.turn);
  const box = cutOut(whole, change);
  const scale = Math.min(1, limit / Math.max(box.width, box.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(box.width * scale));
  canvas.height = Math.max(1, Math.round(box.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: change.brightness !== 0 });
  if (!context) throw new Error('no canvas');
  // Previews are JPEG, which has no transparency and would show black instead.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.scale(canvas.width / box.width, canvas.height / box.height);
  context.translate(-box.x, -box.y);
  context.translate(whole.width / 2, whole.height / 2);
  context.rotate((change.turn * Math.PI) / 2);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  if (change.brightness !== 0 || change.contrast !== 0) {
    const table = toneTable(change.brightness, change.contrast);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = image;
    for (let n = 0; n < data.length; n += 4) {
      data[n] = table[data[n]!]!;
      data[n + 1] = table[data[n + 1]!]!;
      data[n + 2] = table[data[n + 2]!]!;
    }
    context.putImageData(image, 0, 0);
  }
  return { canvas, width: canvas.width, height: canvas.height };
}

export function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** Null when this browser cannot read the picture. Turns it upright. */
export async function decode(source: Blob): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
}

/** Rows are at most 300 pixels high, on sharp screens twice that. */
const SMALL = 640;
const MEDIUM = 2048;

export async function previews(
  source: ImageBitmap,
  edit: Edit | null,
): Promise<{ small: Blob; medium: Blob } | null> {
  const medium = await toJpeg(draw(source, edit, MEDIUM).canvas, 0.84);
  const small = await toJpeg(draw(source, edit, SMALL).canvas, 0.78);
  return medium && small ? { small, medium } : null;
}

/** The edited picture as large as the browser can draw it. Phones refuse very large ones. */
export async function fullSize(source: ImageBitmap, edit: Edit): Promise<Blob | null> {
  for (const limit of [16_384, 8192, 4096]) {
    try {
      const { canvas, width, height } = draw(source, edit, limit);
      if (width * height > 268_000_000) continue;
      const blob = await toJpeg(canvas, 0.93);
      if (blob) return blob;
    } catch {
      // Too large, try smaller.
    }
  }
  return null;
}
