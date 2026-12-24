import { messageFor, useStore } from '@sr/client';
import { Link, Main, useAction, useTitle, useNavigate } from '@sr/shell';
import { Button, Checkbox, Icon, Input, Problem, Range, Segment, Select } from '@sr/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { UnreadableError, type Gallery } from './gallery';
import type { Photo } from './model';
import { Waiting } from './photos';
import { NO_EDIT, cutOut, decode, draw, isPlain, turned, type Edit, type Ratio } from './render';

export function EditorPage({ gallery, id, back }: { gallery: Gallery; id: string; back: string }) {
  const navigate = useNavigate();
  const { byId } = useStore(gallery.library);
  const loaded = useStore(gallery.collection.loaded);
  const offline = useStore(gallery.fresh.problem);
  const photo = byId.get(id);
  // What is being edited must not change when another device writes something.
  const first = useRef<Photo | undefined>(undefined);
  first.current ??= photo;
  if (photo && first.current) {
    return <Editor gallery={gallery} photo={first.current} back={back} />;
  }
  if (!loaded) return <Waiting problem={offline} />;
  return (
    <Main class="page">
      <h1 class="h1">Dieses Bild gibt es nicht mehr</h1>
      <p class="muted">Es wurde gelöscht, vielleicht auf einem anderen Gerät.</p>
      <div>
        <Button onClick={() => navigate('/')}>Zu den Bildern</Button>
      </div>
    </Main>
  );
}

const signed = (value: number): string =>
  value > 0 ? `+${value}` : value < 0 ? `−${Math.abs(value)}` : '0';

function Editor({ gallery, photo, back }: { gallery: Gallery; photo: Photo; back: string }) {
  const navigate = useNavigate();
  const { albums, albumsOf } = useStore(gallery.library);
  const [edit, setEdit] = useState<Edit>(photo.edit ?? NO_EDIT);
  const [title, setTitle] = useState(photo.title);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set((albumsOf.get(photo.id) ?? []).map(({ id }) => id)),
  );
  const [several] = useState(chosen.size > 1);
  const [source, setSource] = useState<ImageBitmap | 'unreadable' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();
  useTitle('Bild bearbeiten');

  useEffect(() => {
    const abort = new AbortController();
    let bitmap: ImageBitmap | null = null;
    gallery.original(photo, abort.signal).then(
      async (blob) => {
        const image = await decode(blob);
        if (abort.signal.aborted) return image?.close();
        bitmap = image;
        setSource(image ?? 'unreadable');
      },
      (reason: unknown) => {
        if (!abort.signal.aborted) setProblem(messageFor(reason));
      },
    );
    return () => {
      abort.abort();
      bitmap?.close();
    };
  }, [gallery, photo]);

  const change = (part: Partial<Edit>) => setEdit({ ...edit, ...part });
  const image = source instanceof ImageBitmap ? source : null;
  const save = () =>
    run(async () => {
      const name = title.trim() || photo.title;
      try {
        if (image) await gallery.saveEdit(photo, image, edit, name);
        else await gallery.rename(photo.id, name);
      } catch (reason) {
        if (!(reason instanceof UnreadableError)) throw reason;
        setError('Dieser Browser konnte das bearbeitete Bild nicht erzeugen.');
        return;
      }
      await gallery.setAlbums(photo.id, chosen);
      navigate(back, { replace: true });
    });

  return (
    <div class="editor-page">
      <header class="edit-bar">
        <Link to={back} class="button text back-link">
          <Icon name="back" />
          Zurück
        </Link>
        <Button
          kind="text"
          class="edit-reset"
          disabled={!image || isPlain(edit)}
          onClick={() => setEdit(NO_EDIT)}
        >
          Zurücksetzen
        </Button>
        <Button
          kind="primary"
          busy={busy || (!image && source !== 'unreadable')}
          onClick={() => void save()}
        >
          {busy ? 'Wird gespeichert' : 'Speichern'}
        </Button>
      </header>
      <Problem>{error}</Problem>
      <Main class="edit-main">
        <div class="edit-stage">
          {image ? (
            <Crop
              image={image}
              edit={edit}
              title={photo.title}
              onMove={(x, y) => change({ x, y })}
            />
          ) : (
            <p class="stage-text" role="status">
              {problem ??
                (source === 'unreadable'
                  ? 'Dieser Browser kann das Bild nicht anzeigen. Titel und Album lassen sich trotzdem ändern.'
                  : 'Original wird geladen und entschlüsselt')}
            </p>
          )}
        </div>
        <aside class="edit-panel" aria-label="Werkzeuge">
          <h1>Bild bearbeiten</h1>
          {image && (
            <>
              <div class="edit-group">
                <span class="edit-label" id="crop-label">
                  Zuschneiden
                </span>
                <Segment<Ratio>
                  label="Zuschneiden"
                  value={edit.ratio}
                  options={[
                    ['original', 'Original'],
                    ['1:1', '1:1'],
                    ['4:5', '4:5'],
                    ['16:9', '16:9'],
                  ]}
                  onValue={(ratio) => change({ ratio, x: 0.5, y: 0.5 })}
                />
                {edit.ratio !== 'original' && (
                  <p class="small">
                    Den Ausschnitt kannst du mit der Maus, dem Finger oder den Pfeiltasten
                    verschieben.
                  </p>
                )}
              </div>
              <Button
                onClick={() =>
                  change({ turn: ((edit.turn + 1) % 4) as Edit['turn'], x: 0.5, y: 0.5 })
                }
              >
                <Icon name="rotate" />
                Um 90 Grad drehen
              </Button>
              <Range
                label="Helligkeit"
                text={signed(edit.brightness)}
                value={edit.brightness}
                min={-50}
                max={50}
                onValue={(brightness) => change({ brightness })}
              />
              <Range
                label="Kontrast"
                text={signed(edit.contrast)}
                value={edit.contrast}
                min={-50}
                max={50}
                onValue={(contrast) => change({ contrast })}
              />
              <hr />
            </>
          )}
          <Input label="Titel" value={title} onValue={setTitle} maxLength={200} />
          {several ? (
            <fieldset class="edit-albums">
              <legend>Alben</legend>
              {albums.map(({ id, name }) => (
                <Checkbox
                  key={id}
                  label={name}
                  checked={chosen.has(id)}
                  onValue={(on) => {
                    const next = new Set(chosen);
                    if (on) next.add(id);
                    else next.delete(id);
                    setChosen(next);
                  }}
                />
              ))}
            </fieldset>
          ) : (
            <Select
              label="Album"
              value={[...chosen][0] ?? ''}
              options={[
                ['', 'Kein Album'],
                ...albums.map(({ id, name }): [string, string] => [id, name]),
              ]}
              onValue={(id) => setChosen(new Set(id ? [id] : []))}
            />
          )}
          <p class="muted">
            Das Original bleibt erhalten. Mit „Zurücksetzen“ kommst du jederzeit dorthin zurück.
          </p>
        </aside>
      </Main>
    </div>
  );
}

const DRAWN = 1600;
const percent = (part: number, whole: number): string => `${(part / whole) * 100}%`;

/** The whole picture darkened, with the part that stays on top of it. */
function Crop({
  image,
  edit,
  title,
  onMove,
}: {
  image: ImageBitmap;
  edit: Edit;
  title: string;
  onMove(x: number, y: number): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null);
  const whole = turned(image, edit.turn);
  const cut = cutOut(whole, edit);
  const cropped = edit.ratio !== 'original';

  useEffect(() => {
    const { canvas } = draw(image, { ...NO_EDIT, turn: edit.turn }, DRAWN);
    for (const target of [under.current, over.current]) {
      if (!target) continue;
      target.width = canvas.width;
      target.height = canvas.height;
      target.getContext('2d')?.drawImage(canvas, 0, 0);
    }
  }, [image, edit.turn]);

  const centre = {
    x: (cut.x + cut.width / 2) / whole.width,
    y: (cut.y + cut.height / 2) / whole.height,
  };
  const move = (x: number, y: number) => {
    // Kept inside right away, so that the way back does not start with a dead stretch.
    const halfX = cut.width / whole.width / 2;
    const halfY = cut.height / whole.height / 2;
    const between = (value: number, half: number) => Math.min(Math.max(value, half), 1 - half);
    onMove(between(x, halfX), between(y, halfY));
  };
  const filter = `brightness(${1 + edit.brightness / 100}) contrast(${1 + edit.contrast / 100})`;
  const inset = [
    percent(cut.y, whole.height),
    percent(whole.width - cut.x - cut.width, whole.width),
    percent(whole.height - cut.y - cut.height, whole.height),
    percent(cut.x, whole.width),
  ].join(' ');
  return (
    <div
      class="crop"
      ref={box}
      style={{
        aspectRatio: `${whole.width} / ${whole.height}`,
        '--ratio': String(whole.width / whole.height),
      }}
    >
      <canvas
        ref={under}
        class={cropped ? 'crop-under' : undefined}
        style={{ filter }}
        role="img"
        aria-label={title}
      />
      <canvas ref={over} aria-hidden="true" style={{ filter, clipPath: `inset(${inset})` }} />
      {cropped && (
        <div
          class="crop-frame"
          role="group"
          tabIndex={0}
          aria-label="Ausschnitt, mit den Pfeiltasten verschieben"
          style={{
            left: percent(cut.x, whole.width),
            top: percent(cut.y, whole.height),
            width: percent(cut.width, whole.width),
            height: percent(cut.height, whole.height),
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, from: centre };
          }}
          onPointerMove={(event) => {
            const rect = box.current?.getBoundingClientRect();
            if (!drag.current || !rect) return;
            const { x, y, from } = drag.current;
            move(
              from.x + (event.clientX - x) / rect.width,
              from.y + (event.clientY - y) / rect.height,
            );
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(event) => {
            const steps: Record<string, [number, number]> = {
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
              ArrowUp: [0, -1],
              ArrowDown: [0, 1],
            };
            const step = steps[event.key];
            if (!step) return;
            event.preventDefault();
            const wide = event.shiftKey ? 0.1 : 0.02;
            move(centre.x + step[0] * wide, centre.y + step[1] * wide);
          }}
        >
          <span class="third v1" />
          <span class="third v2" />
          <span class="third h1" />
          <span class="third h2" />
        </div>
      )}
    </div>
  );
}
