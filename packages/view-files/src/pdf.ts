import {
  GlobalWorkerOptions,
  PasswordException,
  getDocument,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';

export type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

const address = (folder: string): string => new URL(`/pdf/${folder}/`, location.origin).href;

/** Draws documents itself instead of handing them to the viewer of the browser, which would run
 *  what is inside them under our address. Scripts in documents are never executed. */
export async function openPdf(data: Uint8Array<ArrayBuffer>): Promise<{
  document: PDFDocumentProxy;
  close(): void;
}> {
  const worker = new Worker(new URL('./pdf-worker.ts', import.meta.url), { type: 'module' });
  GlobalWorkerOptions.workerPort = worker;
  const task = getDocument({
    data,
    cMapUrl: address('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: address('standard_fonts'),
    wasmUrl: address('wasm'),
    iccUrl: address('iccs'),
    useSystemFonts: false,
    maxImageSize: 100_000_000,
  });
  const close = () => {
    void task.destroy().finally(() => worker.terminate());
  };
  try {
    return { document: await task.promise, close };
  } catch (error) {
    close();
    throw new Error(error instanceof PasswordException ? 'password' : 'unreadable');
  }
}
