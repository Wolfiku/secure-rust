import { bytes, messageFor } from '@sr/client';
import { Markdown } from '@sr/markdown';
import { useAction } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Problem } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Files } from './files';
import { TEXT_LIMIT, kindOf, readText, type Kind } from './kinds';
import type { FileNode, Version } from './model';
import type { PDFDocumentProxy } from './pdf';

interface Props {
  files: Files;
  file: FileNode;
  version: Version;
}

export function Preview(props: Props) {
  const kind = kindOf(props.file.name, props.version.size);
  switch (kind.name) {
    case 'image':
    case 'audio':
    case 'video':
      return <Media {...props} kind={kind} />;
    case 'pdf':
      return <Pdf {...props} />;
    case 'none':
      return <Nothing {...props} reason={kind.reason} />;
    default:
      return <Text {...props} kind={kind.name} />;
  }
}

type Loaded<T> =
  { state: 'loading' } | { state: 'failed'; text: string } | { state: 'done'; value: T };

/** Reads something once and gives up when the page is left. */
function useContent<T>(id: string, read: (signal: AbortSignal) => Promise<T>): Loaded<T> {
  const [result, setResult] = useState<Loaded<T>>({ state: 'loading' });
  useEffect(() => {
    const abort = new AbortController();
    setResult({ state: 'loading' });
    read(abort.signal).then(
      (value) => {
        if (!abort.signal.aborted) setResult({ state: 'done', value });
      },
      (error: unknown) => {
        if (!abort.signal.aborted) setResult({ state: 'failed', text: messageFor(error) });
      },
    );
    return () => abort.abort();
  }, [id]);
  return result;
}

function Status({ result, size }: { result: Loaded<unknown>; size: number }) {
  if (result.state === 'failed') {
    return (
      <p class="stage-text" role="alert">
        {result.text}
      </p>
    );
  }
  return (
    <p class="stage-text" role="status">
      {size > 5_000_000
        ? t('Wird geladen und entschlüsselt, {0}', bytes(size))
        : t('Wird entschlüsselt')}
    </p>
  );
}

function Nothing({ files, file, version, reason }: Props & { reason: 'type' | 'size' | string }) {
  const { busy, error, run } = useAction();
  const text =
    reason === 'type'
      ? t('Lade sie herunter, um sie mit einem Programm auf deinem Gerät zu öffnen.')
      : reason === 'size'
        ? t('Sie ist zu groß, um sie hier zu zeigen. Lade sie herunter, um sie zu öffnen.')
        : reason;
  return (
    <div class="stage-text">
      <p class="no-preview">{t('Keine Vorschau für diese Datei')}</p>
      <p>{text}</p>
      <Button busy={busy} onClick={() => void run(() => files.download(file, version))}>
        {busy ? t('Wird geladen') : t('Herunterladen')}
      </Button>
      <Problem>{error}</Problem>
    </div>
  );
}

function Media({ kind, ...props }: Props & { kind: Extract<Kind, { type: string }> }) {
  const { files, file, version } = props;
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const result = useContent(version.id, (signal) => files.content(version, kind.type, signal));
  const blob = result.state === 'done' ? result.value : null;
  useEffect(() => {
    if (!blob) return;
    const address = URL.createObjectURL(blob);
    setUrl(address);
    return () => {
      URL.revokeObjectURL(address);
      setUrl(null);
    };
  }, [blob]);
  if (broken) {
    return (
      <Nothing
        {...props}
        reason={t(
          'Dieser Browser kann das Format nicht anzeigen. Lade sie herunter, um sie zu öffnen.',
        )}
      />
    );
  }
  if (!url) return <Status result={result} size={version.size} />;
  const fail = () => setBroken(true);
  if (kind.name === 'image') return <img src={url} alt={file.name} onError={fail} />;
  if (kind.name === 'audio') {
    return (
      <div class="stage-text">
        <audio src={url} controls aria-label={file.name} onError={fail} />
      </div>
    );
  }
  return <video src={url} controls playsInline aria-label={file.name} onError={fail} />;
}

const Sheet = ({ children, plain }: { children: ComponentChildren; plain?: boolean }) => (
  <div class="sheets" tabIndex={0} role="group" aria-label={t('Inhalt der Datei')}>
    <div class={plain ? 'sheet plain-sheet' : 'sheet'}>{children}</div>
  </div>
);

function Text({ kind, ...props }: Props & { kind: 'markdown' | 'text' | 'probe' }) {
  const { files, version } = props;
  const result = useContent(version.id, async (signal) => {
    const blocks = files.read(version, signal);
    const { value } = await blocks.next();
    // One block is far more than is shown.
    await blocks.return(undefined);
    const data = (value ?? new Uint8Array()) as Uint8Array;
    return { text: readText(data, data.length === version.size) };
  });
  if (result.state !== 'done') return <Status result={result} size={0} />;
  const { text } = result.value;
  if (text === null) return <Nothing {...props} reason="type" />;
  return (
    <Sheet plain={kind !== 'markdown'}>
      {version.size === 0 && <p class="muted">{t('Diese Datei ist leer.')}</p>}
      {kind === 'markdown' ? <Markdown text={text} /> : <pre>{text}</pre>}
      {version.size > TEXT_LIMIT && (
        <p class="notice plain">
          {t('Hier endet die Vorschau. Lade die Datei herunter, um alles zu lesen.')}
        </p>
      )}
    </Sheet>
  );
}

function Pdf(props: Props) {
  const { files, version } = props;
  const [failed, setFailed] = useState<string | null>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const result = useContent(version.id, async (signal) => {
    const blob = await files.content(version, 'application/pdf', signal);
    return new Uint8Array(await blob.arrayBuffer());
  });
  const data = result.state === 'done' ? result.value : null;
  useEffect(() => {
    if (!data) return;
    let ended = false;
    let close = () => {};
    // Large, and only needed for this kind of file.
    void import('./pdf')
      .then(({ openPdf }) => openPdf(data))
      .then(
        (opened) => {
          if (ended) return opened.close();
          close = opened.close;
          setDocument(opened.document);
        },
        (error: unknown) => {
          if (ended) return;
          const locked = error instanceof Error && error.message === 'password';
          setFailed(
            locked
              ? t(
                  'Das PDF ist mit einem eigenen Passwort geschützt. Lade es herunter, um es zu öffnen.',
                )
              : t('Das PDF ließ sich nicht darstellen. Lade es herunter, um es zu öffnen.'),
          );
        },
      );
    return () => {
      ended = true;
      setDocument(null);
      close();
    };
  }, [data]);
  if (failed) return <Nothing {...props} reason={failed} />;
  if (!document) return <Status result={result} size={version.size} />;
  return (
    <div class="sheets" tabIndex={0} role="group" aria-label={t('Inhalt der Datei')}>
      {Array.from({ length: document.numPages }, (_, index) => (
        <PdfPage key={index} document={document} number={index + 1} />
      ))}
    </div>
  );
}

/** Phones refuse larger canvases. */
const PIXELS = 12_000_000;

/** Drawn only while it is near the visible part, a document can have thousands of pages. */
function PdfPage({ document, number }: { document: PDFDocumentProxy; number: number }) {
  const place = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState(Math.SQRT2);
  const [text, setText] = useState('');
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry?.isIntersecting ?? false),
      { root: place.current?.parentElement ?? null, rootMargin: '800px 0px' },
    );
    if (place.current) observer.observe(place.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let ended = false;
    let stop = () => {};
    const draw = async () => {
      const page = await document.getPage(number);
      if (ended || !canvas.current || !place.current) return;
      const natural = page.getViewport({ scale: 1 });
      setRatio(natural.height / natural.width);
      const wanted = (place.current.clientWidth / natural.width) * Math.max(1, devicePixelRatio);
      const largest = Math.sqrt(PIXELS / (natural.width * natural.height));
      const viewport = page.getViewport({ scale: Math.min(wanted, largest) });
      canvas.current.width = Math.floor(viewport.width);
      canvas.current.height = Math.floor(viewport.height);
      const task = page.render({ canvas: canvas.current, viewport });
      stop = () => task.cancel();
      const [content] = await Promise.all([page.getTextContent(), task.promise]);
      if (ended) return;
      setText(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
    };
    draw().catch(() => {
      if (!ended) setBroken(true);
    });
    return () => {
      ended = true;
      stop();
      // Gives the memory back at once.
      if (canvas.current) canvas.current.width = canvas.current.height = 0;
    };
  }, [near, document, number]);
  return (
    <div
      class="pdf-page"
      ref={place}
      style={{ aspectRatio: String(1 / ratio) }}
      role="group"
      aria-label={t('Seite {0} von {1}', number, document.numPages)}
    >
      <canvas ref={canvas} aria-hidden="true" />
      {broken && <p class="muted">{t('Diese Seite ließ sich nicht darstellen.')}</p>}
      <p class="sr-only">{text}</p>
    </div>
  );
}
