import { count, when } from '@sr/client';
import { t } from '@sr/text';
import { ROOT, searchFiles, type Files } from '@sr/view-files';
import { dayOf, monthSpan, type Gallery } from '@sr/view-gallery';
import type { Notes } from '@sr/view-notes';
import { standing, type Link, type Shares } from '@sr/view-share';
import type { Opened } from './recent';
import type { AppId } from './workspace';

export interface Hit {
  app: AppId;
  id: string;
  title: string;
  detail: string;
  path: string;
}

export interface Sources {
  notes: Notes;
  gallery: Gallery;
  shares: Shares;
  files: Files;
}

const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

const linkName = ({ meta }: Link): string => meta?.name || t('Ohne Namen');

/** Finds things in all apps by their titles, only among what is decrypted at the moment. */
export class Catalog {
  constructor(private sources: Sources) {}

  private noteHit(id: string, title: string, at: number): Hit {
    return {
      app: 'notes',
      id,
      title: title || t('Ohne Titel'),
      detail: when(at),
      path: `/notiz/${id}`,
    };
  }

  search(app: AppId, query: string): Hit[] {
    const words = wordsOf(query);
    if (words.length === 0) return [];
    const matches = (title: string): boolean => {
      const text = title.toLowerCase();
      return words.every((word) => text.includes(word));
    };
    switch (app) {
      case 'notes':
        return [...this.sources.notes.collection.items.value.values()]
          .filter(({ value }) => value && matches(value.title))
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map(({ id, value, updatedAt }) => this.noteHit(id, value!.title, updatedAt));
      case 'gallery': {
        const { albums, photos } = this.sources.gallery.library.value;
        return [
          ...albums.filter(({ name }) => matches(name)).map((album) => this.resolve(app, album.id)),
          ...photos.filter(({ title }) => matches(title)).map(({ id }) => this.resolve(app, id)),
        ].filter((hit) => hit !== null);
      }
      case 'share':
        return (this.sources.shares.links.value ?? [])
          .filter(({ meta }) => meta && matches(meta.name))
          .flatMap((link) => this.linkHit(link) ?? []);
      case 'files': {
        const { tree } = this.sources.files;
        return searchFiles(tree.value, query).flatMap(({ id }) => this.resolve(app, id) ?? []);
      }
    }
  }

  private linkHit(link: Link): Hit | null {
    if (!link.entry) return null;
    return {
      app: 'share',
      id: link.entry,
      title: linkName(link),
      detail: standing(link),
      // One that has ended has no page of its own any more.
      path: link.ending ? '/links' : `/link/${link.entry}`,
    };
  }

  /** What is behind an id now, null if it is gone. */
  resolve(app: AppId, id: string): Hit | null {
    switch (app) {
      case 'notes': {
        const item = this.sources.notes.collection.items.value.get(id);
        return item?.value ? this.noteHit(id, item.value.title, item.updatedAt) : null;
      }
      case 'gallery': {
        const { byId, albums } = this.sources.gallery.library.value;
        const photo = byId.get(id);
        if (photo) {
          return { app, id, title: photo.title, detail: dayOf(photo), path: `/bild/${id}` };
        }
        const album = albums.find((one) => one.id === id);
        if (!album) return null;
        const { name, photos } = album;
        const detail = [count(photos.length, '{0} Bild', '{0} Bilder'), monthSpan(photos)]
          .filter(Boolean)
          .join(', ');
        return { app, id, title: t('Album: {0}', name), detail, path: `/album/${id}` };
      }
      case 'share': {
        const link = this.sources.shares.links.value?.find(({ entry }) => entry === id);
        return link && !link.ending ? this.linkHit(link) : null;
      }
      case 'files': {
        const { files, folders } = this.sources.files.tree.value;
        const file = files.get(id);
        if (file?.current) {
          const detail = when(file.current.at);
          return { app, id, title: file.name, detail, path: `/datei/${id}` };
        }
        const folder = id === ROOT ? undefined : folders.get(id);
        if (!folder) return null;
        return { app, id, title: folder.name, detail: t('Ordner'), path: `/ordner/${id}` };
      }
    }
  }

  /** Things that were changed or added lately, whether or not they were opened here. */
  changed(limit: number): Opened[] {
    const { notes, shares, files } = this.sources;
    const newest = (app: AppId, items: { id: string; at: number }[]): Opened[] =>
      items
        .sort((a, b) => b.at - a.at)
        .slice(0, limit)
        .map(({ id, at }) => ({ app, id, at }));
    return [
      ...newest(
        'notes',
        [...notes.collection.items.value.values()].map(({ id, updatedAt: at }) => ({ id, at })),
      ),
      ...newest(
        'share',
        (shares.links.value ?? []).flatMap(({ entry, createdAt: at }) =>
          entry ? [{ id: entry, at }] : [],
        ),
      ),
      ...newest(
        'files',
        [...files.tree.value.files.values()].flatMap(({ id, current }) =>
          current ? [{ id, at: current.at }] : [],
        ),
      ),
    ];
  }
}
