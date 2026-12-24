import { count, t } from '@sr/text';
import { Icon } from '@sr/ui';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Gallery } from './gallery';
import { layout } from './layout';
import { byMonth, type Photo, type PreviewRef } from './model';
import type { Shown } from './previews';
import { finalSize } from './render';

/** Loads a preview while the component is on the screen. */
export function usePreview(gallery: Gallery, ref: PreviewRef | null): Shown | 'none' {
  const [shown, setShown] = useState<{ id: string; value: Shown } | null>(null);
  const id = ref?.id;
  useEffect(() => {
    if (!ref) return;
    const store = gallery.previews.acquire(ref);
    const update = () => setShown({ id: ref.id, value: store.value });
    const stop = store.subscribe(update);
    update();
    return () => {
      stop();
      gallery.previews.release(ref.id);
    };
  }, [gallery, id]);
  if (!ref) return 'none';
  return shown && shown.id === id ? shown.value : 'loading';
}

/** Fills its box. Says in words when there is nothing to see. */
export function Thumb({ gallery, photo }: { gallery: Gallery; photo: Photo }) {
  const shown = usePreview(gallery, photo.small);
  if (typeof shown === 'object') return <img src={shown.url} alt="" draggable={false} />;
  if (shown === 'loading') return null;
  return (
    <span class="thumb-text">
      {shown === 'none' ? t('Keine Vorschau') : t('Vorschau beschädigt')}
    </span>
  );
}

const ratio = (photo: Photo): number => {
  if (photo.width === 0) return 1;
  const { width, height } = finalSize(photo, photo.edit);
  return width / height;
};

/** About five to six pictures side by side, on a phone fewer. */
const rowHeight = (width: number): number => Math.min(320, Math.max(128, Math.round(width * 0.17)));
/** Drawn beyond the visible part, so that scrolling and tabbing find something. */
const MARGIN = 900;
const STEP = 200;

export function Grid({
  gallery,
  photos,
  place,
  selected,
  onOpen,
  onToggle,
}: {
  gallery: Gallery;
  photos: Photo[];
  /** Under this name the position is remembered. */
  place: string;
  /** Null while nothing is being selected. */
  selected: ReadonlySet<string> | null;
  onOpen(photo: Photo): void;
  onToggle(photo: Photo, range: boolean): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState({ top: 0, bottom: 2000 });
  const sections = useMemo(() => byMonth(photos), [photos]);
  const plan = useMemo(
    () => layout(sections, ratio, width || 1, rowHeight(width)),
    [sections, width],
  );

  useLayoutEffect(() => {
    const element = box.current;
    const scroller = element?.closest('.main');
    if (!element || !scroller) return;
    const look = () => {
      const top = scroller.getBoundingClientRect().top - element.getBoundingClientRect().top;
      const from = Math.floor((top - MARGIN) / STEP) * STEP;
      const to = Math.ceil((top + scroller.clientHeight + MARGIN) / STEP) * STEP;
      setView((old) => (old.top === from && old.bottom === to ? old : { top: from, bottom: to }));
    };
    const onScroll = () => {
      gallery.scroll.set(place, scroller.scrollTop);
      look();
    };
    const measure = () => {
      setWidth(element.clientWidth);
      look();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(scroller);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [gallery, place]);

  const restored = useRef(false);
  useLayoutEffect(() => {
    if (restored.current || width === 0) return;
    restored.current = true;
    const scroller = box.current?.closest('.main');
    if (scroller) scroller.scrollTop = gallery.scroll.get(place) ?? 0;
  }, [width]);

  return (
    <div class="grid" ref={box} style={{ height: `${plan.height}px` }}>
      {width > 0 &&
        plan.groups
          .filter(({ y, height: size }) => y + size > view.top && y < view.bottom)
          .map((group) => (
            <section
              key={`${group.title}`}
              class="grid-month"
              aria-label={group.title}
              style={{ top: `${group.y}px`, height: `${group.height}px` }}
            >
              <h2 class="h2">
                {group.title}
                <span>{count(group.items.length, '{0} Bild', '{0} Bilder')}</span>
              </h2>
              {group.rows
                .filter((row) => {
                  const y = group.y + row.y;
                  return y + row.height > view.top && y < view.bottom;
                })
                .flatMap((row) =>
                  row.tiles.map(({ item: photo, x, width: across }) => {
                    const on = selected?.has(photo.id) ?? false;
                    return (
                      <button
                        key={photo.id}
                        type="button"
                        class={on ? 'tile on' : 'tile'}
                        aria-label={
                          selected
                            ? t('Auswählen: {0}', photo.title)
                            : t('Öffnen: {0}', photo.title)
                        }
                        aria-pressed={selected ? on : undefined}
                        style={{
                          top: `${row.y}px`,
                          left: `${x}px`,
                          width: `${across}px`,
                          height: `${row.height}px`,
                        }}
                        onClick={(event) =>
                          selected ? onToggle(photo, event.shiftKey) : onOpen(photo)
                        }
                      >
                        <Thumb gallery={gallery} photo={photo} />
                        {selected && (
                          <span class="tile-check">{on && <Icon name="check" size={18} />}</span>
                        )}
                        {photo.favorite && (
                          <span class="tile-heart">
                            <Icon name="heart" size={16} label={t('Favorit')} filled />
                          </span>
                        )}
                      </button>
                    );
                  }),
                )}
            </section>
          ))}
    </div>
  );
}
